import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  MoreHorizontal,
  Pause,
  Play,
  Plus,
  Search,
  Sun,
  Trash2,
  X
} from 'lucide-react';
import { db, uid } from '../db/database';
import type {
  ActiveWorkoutState,
  AppSettings,
  Exercise,
  ExerciseMode,
  SessionEntry,
  WorkoutSession
} from '../types';
import { MODE_LABELS } from '../types';
import { calculatePace, formatHMS, formatMS } from '../utils/export';
import { playCompleteBeep, playTickBeep, primeAudio, requestWakeLock } from '../utils/audio';
import {
  buildEntryFromExercise,
  detectSkeletonDiff,
  entriesToRoutineItems
} from '../utils/workoutBuilder';
import { HoldTimerModal } from './HoldTimerModal';
import { RestTimerBar } from './RestTimerBar';
import { ExerciseModal } from './ExerciseModal';
import { useBackHandler } from '../utils/backStack';
import { selectAllOnFocus } from '../utils/input';

interface WorkoutViewProps {
  workout: ActiveWorkoutState;
  exercises: Exercise[];
  settings: AppSettings;
  onChange: (next: ActiveWorkoutState) => void;
  onFinish: (session: WorkoutSession) => void;
  onDiscard: () => void;
}

const REST_OPTIONS = [0, 60, 90, 120, 150, 180, 240];

export const WorkoutView: React.FC<WorkoutViewProps> = ({
  workout,
  exercises,
  settings,
  onChange,
  onFinish,
  onDiscard
}) => {
  const [elapsedSec, setElapsedSec] = useState<number>(() =>
    Math.max(0, Math.floor((Date.now() - workout.startedAt) / 1000))
  );
  const [memoOpen, setMemoOpen] = useState(false);
  const [openCues, setOpenCues] = useState<Record<string, boolean>>({});
  const [wakeActive, setWakeActive] = useState(false);
  const wakeRef = useRef<WakeLockSentinel | null>(null);

  // Rest timer state (timestamp-based for zero drift)
  const [restState, setRestState] = useState<{
    label: string;
    targetEndMs: number;
    totalSec: number;
  } | null>(null);

  // Active time_block timers (entryId -> { running, startedAtMs, baseElapsedSec })
  const [blockTimers, setBlockTimers] = useState<
    Record<string, { running: boolean; startedAtMs: number; baseElapsedSec: number }>
  >({});
  const [tickNow, setTickNow] = useState<number>(() => Date.now());
  const blockBeepedRef = useRef<Record<string, boolean>>({});
  const blockLastTickRef = useRef<Record<string, number>>({});

  // Cardio stopwatch state (entryId -> { running, startedAtMs, baseSec })
  const [cardioTimers, setCardioTimers] = useState<
    Record<string, { running: boolean; startedAtMs: number; baseSec: number }>
  >({});

  // Modals
  const [holdModal, setHoldModal] = useState<{ entryIdx: number; setIdx: number } | null>(null);
  const [holdConfigIdx, setHoldConfigIdx] = useState<number | null>(null);
  const [holdConfigPrepInput, setHoldConfigPrepInput] = useState('');
  const [restPickerIdx, setRestPickerIdx] = useState<number | null>(null);
  const [customRestInput, setCustomRestInput] = useState('');
  const [menuIdx, setMenuIdx] = useState<number | null>(null);
  const [pickerModal, setPickerModal] = useState<{ replaceIdx?: number } | null>(null);
  const [pickerQuery, setPickerQuery] = useState('');
  const [createExModal, setCreateExModal] = useState<{
    initialName?: string;
    forceComplex?: boolean;
    replaceIdx?: number;
  } | null>(null);
  const [finishModalOpen, setFinishModalOpen] = useState(false);
  const [sessionNotes, setSessionNotes] = useState('');
  const [syncRoutine, setSyncRoutine] = useState(false);
  const [saveAsRoutine, setSaveAsRoutine] = useState(false);
  const [newRoutineName, setNewRoutineName] = useState(workout.routineName);

  // Elapsed workout clock + live tick for running block/cardio timers
  useEffect(() => {
    const id = window.setInterval(() => {
      const now = Date.now();
      setTickNow(now);
      setElapsedSec(Math.max(0, Math.floor((now - workout.startedAt) / 1000)));
    }, 500);
    return () => window.clearInterval(id);
  }, [workout.startedAt]);

  // Wake Lock management
  const enableWakeLock = useCallback(async () => {
    const lock = await requestWakeLock();
    if (lock) {
      wakeRef.current = lock;
      setWakeActive(true);
      lock.addEventListener('release', () => setWakeActive(false));
    }
  }, []);

  useEffect(() => {
    if (settings.keepAwake) {
      enableWakeLock();
    }
    const handleVisibility = () => {
      if (document.visibilityState === 'visible' && settings.keepAwake && !wakeRef.current) {
        enableWakeLock();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      wakeRef.current?.release().catch(() => {});
      wakeRef.current = null;
    };
  }, [settings.keepAwake, enableWakeLock]);

  // Check countdown completion for running time_block cards
  useEffect(() => {
    Object.entries(blockTimers).forEach(([entryId, t]) => {
      if (!t.running) return;
      const entry = workout.entries.find((e) => e.id === entryId);
      if (!entry?.timeBlock || !entry.timeBlock.isCountdown) return;
      const totalElapsed = t.baseElapsedSec + Math.floor((tickNow - t.startedAtMs) / 1000);
      const rem = entry.timeBlock.targetSec - totalElapsed;
      if (rem > 0 && rem <= 3 && blockLastTickRef.current[entryId] !== rem) {
        blockLastTickRef.current[entryId] = rem;
        playTickBeep(settings.soundEnabled);
      }
      if (rem <= 0 && !blockBeepedRef.current[entryId]) {
        blockBeepedRef.current[entryId] = true;
        playCompleteBeep(settings.soundEnabled, settings.vibrateEnabled);
        setBlockTimers((prev) => ({
          ...prev,
          [entryId]: { running: false, startedAtMs: 0, baseElapsedSec: entry.timeBlock!.targetSec }
        }));
        const nextEntries = workout.entries.map((e) =>
          e.id === entryId && e.timeBlock
            ? { ...e, timeBlock: { ...e.timeBlock, elapsedSec: e.timeBlock.targetSec } }
            : e
        );
        onChange({ ...workout, entries: nextEntries });
      }
    });
  }, [tickNow, blockTimers, workout, onChange, settings.soundEnabled, settings.vibrateEnabled]);

  const triggerRest = (restSec: number, label: string) => {
    if (restSec <= 0) return;
    primeAudio();
    setRestState({
      label,
      totalSec: restSec,
      targetEndMs: Date.now() + restSec * 1000
    });
  };

  const updateEntry = (idx: number, updater: (e: SessionEntry) => SessionEntry) => {
    const next = workout.entries.map((e, i) => (i === idx ? updater(e) : e));
    onChange({ ...workout, entries: next });
  };

  const handleToggleSetDone = (entryIdx: number, setIdx: number) => {
    const entry = workout.entries[entryIdx];
    if (!entry.sets) return;
    const willBeDone = !entry.sets[setIdx].done;
    updateEntry(entryIdx, (e) => ({
      ...e,
      sets: e.sets!.map((s, i) => (i === setIdx ? { ...s, done: willBeDone } : s))
    }));
    if (willBeDone) triggerRest(entry.restSec, entry.exerciseName);
  };

  const handleToggleRoundDone = (entryIdx: number, rIdx: number) => {
    const entry = workout.entries[entryIdx];
    if (!entry.rounds) return;
    const willBeDone = !entry.rounds[rIdx].done;
    updateEntry(entryIdx, (e) => ({
      ...e,
      rounds: e.rounds!.map((r, i) => (i === rIdx ? { ...r, done: willBeDone } : r))
    }));
    if (willBeDone) triggerRest(entry.restSec, entry.exerciseName);
  };

  const handleAddSet = (entryIdx: number) => {
    updateEntry(entryIdx, (e) => {
      if (e.mode === 'complex' && e.rounds) {
        const ref =
          [...e.rounds].reverse().find((r) => r.load.trim() || r.summary.trim()) ??
          e.rounds[e.rounds.length - 1];
        return {
          ...e,
          rounds: [
            ...e.rounds,
            {
              id: uid('rnd'),
              load: ref?.load ?? '',
              summary: ref?.summary ?? '',
              done: false,
              prevText: '复用上轮'
            }
          ]
        };
      }
      if (e.sets) {
        const refVal = [...e.sets].reverse().find((s) => s.value.trim());
        const refLoad = [...e.sets].reverse().find((s) => s.load.trim());
        return {
          ...e,
          sets: [
            ...e.sets,
            {
              id: uid('set'),
              load: refLoad?.load ?? '',
              value: refVal?.value ?? '',
              done: false,
              prevText: '复用上组'
            }
          ]
        };
      }
      return e;
    });
  };

  const handleRemoveLastSet = (entryIdx: number) => {
    const entry = workout.entries[entryIdx];
    if (entry.mode === 'complex' && entry.rounds && entry.rounds.length > 1) {
      const last = entry.rounds[entry.rounds.length - 1];
      if (!last.done || window.confirm('最后一轮已勾选完成，确认删除？')) {
        handleDeleteSet(entryIdx, entry.rounds.length - 1);
      }
    } else if (entry.sets && entry.sets.length > 1) {
      const last = entry.sets[entry.sets.length - 1];
      if (!last.done || window.confirm('最后一组已勾选完成，确认删除？')) {
        handleDeleteSet(entryIdx, entry.sets.length - 1);
      }
    }
  };

  const handleDeleteSet = (entryIdx: number, setIdx: number) => {
    updateEntry(entryIdx, (e) => {
      if (e.mode === 'complex' && e.rounds && e.rounds.length > 1) {
        return { ...e, rounds: e.rounds.filter((_, i) => i !== setIdx) };
      }
      if (e.sets && e.sets.length > 1) {
        return { ...e, sets: e.sets.filter((_, i) => i !== setIdx) };
      }
      return e;
    });
  };

  const handleChangeRestSec = async (entryIdx: number, sec: number) => {
    const entry = workout.entries[entryIdx];
    updateEntry(entryIdx, (e) => ({ ...e, restSec: sec }));
    // Rest time is globally bound to the exercise itself
    await db.exercises.update(entry.exerciseId, { defaultRestSec: sec });
    setRestPickerIdx(null);
    setCustomRestInput('');
  };

  const handleSwitchEntryMode = async (entryIdx: number, nextMode: ExerciseMode) => {
    const entry = workout.entries[entryIdx];
    const ex = exercises.find((x) => x.id === entry.exerciseId) ?? {
      id: entry.exerciseId,
      name: entry.exerciseName,
      defaultMode: nextMode,
      trackLoad: entry.trackLoad,
      defaultRestSec: entry.restSec || settings.defaultRestSec,
      createdAt: Date.now(),
      lastUsedAt: Date.now()
    };
    const rebuilt = await buildEntryFromExercise(ex, {
      mode: nextMode,
      trackLoad: nextMode === 'time_block' || nextMode === 'cardio' ? false : entry.trackLoad,
      restSec:
        nextMode === 'time_block' || nextMode === 'cardio'
          ? 0
          : entry.restSec || settings.defaultRestSec,
      cue: entry.cue
    });
    updateEntry(entryIdx, () => rebuilt);
    setMenuIdx(null);
  };

  const handlePickExercise = async (ex: Exercise, replaceIdx?: number) => {
    const newEntry = await buildEntryFromExercise(ex);
    await db.exercises.update(ex.id, { lastUsedAt: Date.now() });
    if (replaceIdx !== undefined) {
      const next = workout.entries.map((e, i) => (i === replaceIdx ? newEntry : e));
      onChange({ ...workout, entries: next });
    } else {
      onChange({ ...workout, entries: [...workout.entries, newEntry] });
    }
    setPickerModal(null);
    setPickerQuery('');
  };

  const handleCreateExercise = async (ex: Exercise) => {
    await db.exercises.put(ex);
    await handlePickExercise(ex, createExModal?.replaceIdx);
    setCreateExModal(null);
  };

  const toggleBlockRun = (entry: SessionEntry) => {
    if (!entry.timeBlock) return;
    primeAudio();
    const curr = blockTimers[entry.id] ?? {
      running: false,
      startedAtMs: 0,
      baseElapsedSec: entry.timeBlock.elapsedSec
    };
    if (curr.running) {
      const acc = curr.baseElapsedSec + Math.floor((Date.now() - curr.startedAtMs) / 1000);
      setBlockTimers((prev) => ({
        ...prev,
        [entry.id]: { running: false, startedAtMs: 0, baseElapsedSec: acc }
      }));
      const idx = workout.entries.findIndex((e) => e.id === entry.id);
      if (idx >= 0) {
        updateEntry(idx, (e) => ({
          ...e,
          timeBlock: e.timeBlock ? { ...e.timeBlock, elapsedSec: acc } : undefined
        }));
      }
    } else {
      blockBeepedRef.current[entry.id] = false;
      setBlockTimers((prev) => ({
        ...prev,
        [entry.id]: {
          running: true,
          startedAtMs: Date.now(),
          baseElapsedSec: curr.baseElapsedSec
        }
      }));
    }
  };

  const getBlockLiveElapsed = (entry: SessionEntry): number => {
    const t = blockTimers[entry.id];
    if (!t) return entry.timeBlock?.elapsedSec ?? 0;
    if (!t.running) return t.baseElapsedSec;
    return t.baseElapsedSec + Math.max(0, Math.floor((tickNow - t.startedAtMs) / 1000));
  };

  const toggleCardioTimer = (entry: SessionEntry, entryIdx: number) => {
    primeAudio();
    const curr = cardioTimers[entry.id] ?? { running: false, startedAtMs: 0, baseSec: 0 };
    if (curr.running) {
      const acc = curr.baseSec + Math.floor((Date.now() - curr.startedAtMs) / 1000);
      setCardioTimers((prev) => ({
        ...prev,
        [entry.id]: { running: false, startedAtMs: 0, baseSec: acc }
      }));
      const mins = Math.max(1, Math.round(acc / 60));
      updateEntry(entryIdx, (e) => ({
        ...e,
        cardio: e.cardio ? { ...e.cardio, durationMin: String(mins) } : undefined
      }));
    } else {
      setCardioTimers((prev) => ({
        ...prev,
        [entry.id]: { running: true, startedAtMs: Date.now(), baseSec: curr.baseSec }
      }));
    }
  };

  const openSettlement = () => {
    const diffs = detectSkeletonDiff(workout.originalItemsSnapshot, workout.entries);
    setSyncRoutine(diffs.length > 0);
    setNewRoutineName(workout.routineName);
    setFinishModalOpen(true);
  };

  const handleConfirmFinish = async () => {
    // Freeze any live block timer elapsed values into entries
    const finalizedEntries: SessionEntry[] = workout.entries.map((entry) => {
      if (entry.mode === 'time_block' && entry.timeBlock) {
        const liveSec = getBlockLiveElapsed(entry);
        return {
          ...entry,
          timeBlock: { ...entry.timeBlock, elapsedSec: liveSec }
        };
      }
      return entry;
    });

    const now = Date.now();
    const session: WorkoutSession = {
      id: uid('ses'),
      routineId: workout.routineId,
      routineName: workout.routineName.trim() || '自由训练',
      startedAt: workout.startedAt,
      endedAt: now,
      durationSec: Math.max(60, Math.floor((now - workout.startedAt) / 1000)),
      notes: sessionNotes.trim() || undefined,
      entries: finalizedEntries
    };

    await db.sessions.put(session);

    // Update lastUsedAt for all exercises in this session
    await Promise.all(
      finalizedEntries.map((e) => db.exercises.update(e.exerciseId, { lastUsedAt: now }))
    );

    // Update routine lastCompletedAt & optionally sync skeleton
    if (workout.routineId) {
      if (syncRoutine) {
        await db.routines.update(workout.routineId, {
          items: entriesToRoutineItems(finalizedEntries),
          lastCompletedAt: now
        });
      } else {
        await db.routines.update(workout.routineId, { lastCompletedAt: now });
      }
    } else if (saveAsRoutine && finalizedEntries.length > 0) {
      const count = await db.routines.count();
      await db.routines.put({
        id: uid('rt'),
        name: newRoutineName.trim() || '自定义训练日',
        order: count + 1,
        items: entriesToRoutineItems(finalizedEntries),
        lastCompletedAt: now,
        createdAt: now
      });
    }

    setFinishModalOpen(false);
    onFinish(session);
  };

  const handleDiscardClick = () => {
    const hasProgress = workout.entries.some(
      (e) =>
        e.sets?.some((s) => s.done) ||
        e.rounds?.some((r) => r.done) ||
        e.timeBlock?.done ||
        e.cardio?.done
    );
    if (!hasProgress || window.confirm('放弃本次训练？已勾选的数据不会被保存。')) {
      onDiscard();
    }
  };

  useBackHandler(true, handleDiscardClick, 5);
  useBackHandler(restPickerIdx !== null, () => setRestPickerIdx(null), 30);
  useBackHandler(holdConfigIdx !== null, () => setHoldConfigIdx(null), 30);
  useBackHandler(menuIdx !== null, () => setMenuIdx(null), 30);
  useBackHandler(
    !!pickerModal,
    () => {
      setPickerModal(null);
      setPickerQuery('');
    },
    30
  );
  useBackHandler(finishModalOpen, () => setFinishModalOpen(false), 30);

  const completedSetsCount = workout.entries.reduce((acc, e) => {
    if (e.sets) return acc + e.sets.filter((s) => s.done).length;
    if (e.rounds) return acc + e.rounds.filter((r) => r.done).length;
    if (e.timeBlock?.done) return acc + 1;
    if (e.cardio?.done) return acc + 1;
    return acc;
  }, 0);

  const skeletonDiffs = detectSkeletonDiff(workout.originalItemsSnapshot, workout.entries);

  const sortedPickerExercises = [...exercises]
    .filter((ex) => ex.name.toLowerCase().includes(pickerQuery.trim().toLowerCase()))
    .sort((a, b) => b.lastUsedAt - a.lastUsedAt);

  return (
    <div className="min-h-screen bg-[#09090B] text-[#F4F4F5] pb-44">
      {/* Top Sticky Header */}
      <header className="sticky top-0 z-30 bg-[#09090B]/95 backdrop-blur-md border-b border-[#1E1E24] px-4 pb-3 safe-top">
        <div className="max-w-lg mx-auto flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={handleDiscardClick}
            className="text-xs font-medium text-[#71717A] hover:text-[#E4E4E7] py-1.5 px-1"
          >
            放弃
          </button>

          <div className="text-center min-w-0 flex-1">
            {workout.routineId ? (
              <div className="text-sm font-bold truncate">{workout.routineName}</div>
            ) : (
              <input
                value={workout.routineName}
                onChange={(e) => onChange({ ...workout, routineName: e.target.value })}
                className="w-full text-center bg-transparent text-sm font-bold text-[#F4F4F5] focus:outline-none border-b border-transparent focus:border-[#C8FF00]"
              />
            )}
            <div className="flex items-center justify-center gap-2 text-xs font-mono tabular-nums text-[#A1A1AA] mt-0.5">
              <span>{formatHMS(elapsedSec)}</span>
              <span className="text-[#3F3F46]">·</span>
              <button
                type="button"
                onClick={async () => {
                  if (wakeActive) {
                    await wakeRef.current?.release().catch(() => {});
                    wakeRef.current = null;
                    setWakeActive(false);
                  } else {
                    await enableWakeLock();
                  }
                }}
                className={`inline-flex items-center gap-1 ${wakeActive ? 'text-[#C8FF00]' : 'text-[#71717A]'}`}
              >
                <Sun className="w-3 h-3" />
                {wakeActive ? '防息屏' : '常亮关'}
              </button>
            </div>
          </div>

          <button
            type="button"
            onClick={openSettlement}
            className="px-4 py-2 rounded-xl bg-[#C8FF00] text-[#09090B] text-xs font-bold tracking-wide active:scale-95 transition shrink-0"
          >
            完成
          </button>
        </div>
      </header>

      {/* Main Scrollable Entries */}
      <main className="max-w-lg mx-auto px-3.5 pt-3.5 space-y-3.5">
        {/* Collapsible Routine Memo (Warmup + Wraps) */}
        {workout.memo && (
          <div className="rounded-2xl bg-[#141418] border border-[#27272F] overflow-hidden">
            <button
              type="button"
              onClick={() => setMemoOpen((o) => !o)}
              className="w-full px-4 py-3 flex items-center justify-between text-xs text-left"
            >
              <span className="font-semibold text-[#E4E4E7] flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-[#FF9F0A]" />
                训练日备忘 · 护具与热身步骤
              </span>
              <span className="text-[#71717A] inline-flex items-center gap-1">
                {memoOpen ? (
                  <>
                    收起 <ChevronUp className="w-3.5 h-3.5" />
                  </>
                ) : (
                  <>
                    展开 <ChevronDown className="w-3.5 h-3.5" />
                  </>
                )}
              </span>
            </button>
            {memoOpen && (
              <div className="px-4 pb-4 pt-2.5 text-[13px] text-[#D4D4D8] whitespace-pre-line leading-7 border-t border-[#1E1E24] max-h-[48vh] overflow-y-auto">
                {workout.memo}
              </div>
            )}
          </div>
        )}

        {/* Empty state for blank workout */}
        {workout.entries.length === 0 && (
          <div className="rounded-2xl border border-dashed border-[#2C2C35] bg-[#101014] px-6 py-10 text-center space-y-2">
            <div className="text-base font-bold text-[#F4F4F5]">空白自由开练</div>
            <p className="text-xs text-[#71717A] leading-relaxed">
              点击下方添加跑步、爬坡、自由倒立或任意动作，支持现场秒建冷门动作
            </p>
          </div>
        )}

        {/* Exercise Cards */}
        {workout.entries.map((entry, idx) => {
          const isCueOpen = !!openCues[entry.id];
          const exRecord = exercises.find((x) => x.id === entry.exerciseId);
          const holdTimerMode = exRecord?.holdTimerMode ?? 'countdown';
          const holdPrepSec = exRecord?.holdPrepSec ?? settings.prepCountdownSec;

          return (
            <section
              key={entry.id}
              className="rounded-2xl bg-[#141418] border border-[#22222A] p-3.5 space-y-3"
            >
              {/* Card Header */}
              <div className="space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1 flex items-center gap-2 flex-wrap">
                    <h3 className="text-[15px] font-bold text-[#F4F4F5] leading-snug">
                      {entry.exerciseName}
                    </h3>
                    <span className="px-1.5 py-0.5 rounded bg-[#1E1E26] text-[11px] font-mono text-[#A1A1AA]">
                      {MODE_LABELS[entry.mode]}
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => setMenuIdx(idx)}
                    className="w-8 h-8 rounded-lg bg-[#1A1A21] hover:bg-[#252530] flex items-center justify-center text-[#A1A1AA] shrink-0"
                  >
                    <MoreHorizontal className="w-4 h-4" />
                  </button>
                </div>

                {/* Quick Config Pills Row (Rest + Hold Timer Prefs + Cue Toggle) */}
                <div className="flex items-center flex-wrap gap-1.5">
                  {(entry.mode === 'reps' ||
                    entry.mode === 'hold' ||
                    entry.mode === 'complex') && (
                    <button
                      type="button"
                      onClick={() => {
                        setRestPickerIdx(idx);
                        setCustomRestInput(String(entry.restSec || 90));
                      }}
                      className="px-2.5 py-1 rounded-lg bg-[#1A1A21] hover:bg-[#272732] border border-[#27272F] text-xs font-mono text-[#A1A1AA] hover:text-[#C8FF00] inline-flex items-center gap-1 transition"
                    >
                      <Clock className="w-3 h-3" />
                      {entry.restSec > 0 ? `休 ${entry.restSec}s` : '无休'}
                    </button>
                  )}

                  {entry.mode === 'hold' && (
                    <button
                      type="button"
                      onClick={() => {
                        setHoldConfigIdx(idx);
                        setHoldConfigPrepInput(String(holdPrepSec));
                      }}
                      className="px-2.5 py-1 rounded-lg bg-[#1A1A21] hover:bg-[#272732] border border-[#27272F] text-xs font-mono text-[#FF9F0A] inline-flex items-center gap-1 transition"
                    >
                      <span>{holdTimerMode === 'countdown' ? '倒计时' : '正计时'}</span>
                      <span className="text-[#52525B]">·</span>
                      <span>{holdPrepSec > 0 ? `准备 ${holdPrepSec}s` : '无准备'}</span>
                    </button>
                  )}

                  {entry.cue && (
                    <button
                      type="button"
                      onClick={() =>
                        setOpenCues((prev) => ({ ...prev, [entry.id]: !prev[entry.id] }))
                      }
                      className="px-2 py-1 rounded-lg text-xs text-[#71717A] hover:text-[#A1A1AA]"
                    >
                      {isCueOpen ? '收起要点 ▴' : '动作要点 ▾'}
                    </button>
                  )}
                </div>

                {entry.cue && isCueOpen && (
                  <div className="text-xs text-[#A1A1AA] leading-relaxed px-3 py-2 rounded-xl bg-[#0E0E12] border border-[#1E1E24]">
                    {entry.cue}
                  </div>
                )}
              </div>

              {/* MODE: REPS / HOLD */}
              {(entry.mode === 'reps' || entry.mode === 'hold') && entry.sets && (
                <div>
                  <div
                    className={`grid items-center gap-1.5 text-[11px] text-[#71717A] px-1.5 mb-1.5 ${
                      entry.mode === 'hold'
                        ? entry.trackLoad
                          ? 'grid-cols-[24px_1fr_76px_64px_38px_46px]'
                          : 'grid-cols-[28px_1fr_76px_42px_48px]'
                        : entry.trackLoad
                        ? 'grid-cols-[24px_1fr_84px_70px_48px]'
                        : 'grid-cols-[28px_1fr_84px_48px]'
                    }`}
                  >
                    <span className="text-center">组</span>
                    <span>上次</span>
                    {entry.trackLoad && <span className="text-center">重量(kg)</span>}
                    <span className="text-center">{entry.mode === 'hold' ? '秒数' : '次数'}</span>
                    {entry.mode === 'hold' && <span className="text-center">计秒</span>}
                    <span className="text-center">完成</span>
                  </div>

                  <div className="space-y-1.5">
                    {entry.sets.map((s, sIdx) => (
                      <div
                        key={s.id}
                        className={`grid items-center gap-1.5 px-1.5 py-1.5 rounded-xl border transition ${
                          s.done
                            ? 'bg-[#C8FF00]/10 border-[#C8FF00]/40'
                            : 'bg-[#0E0E12] border-[#1E1E24]'
                        } ${
                          entry.mode === 'hold'
                            ? entry.trackLoad
                              ? 'grid-cols-[24px_1fr_76px_64px_38px_46px]'
                              : 'grid-cols-[28px_1fr_76px_42px_48px]'
                            : entry.trackLoad
                            ? 'grid-cols-[24px_1fr_84px_70px_48px]'
                            : 'grid-cols-[28px_1fr_84px_48px]'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            if (entry.sets!.length > 1 && window.confirm(`删除第 ${sIdx + 1} 组？`)) {
                              handleDeleteSet(idx, sIdx);
                            }
                          }}
                          className={`text-xs font-mono text-center ${
                            s.done ? 'text-[#C8FF00] font-bold' : 'text-[#71717A]'
                          }`}
                          title="点击可删除该组"
                        >
                          {sIdx + 1}
                        </button>

                        <span className="text-xs font-mono text-[#71717A] truncate">
                          {s.prevText || '首次'}
                        </span>

                        {entry.trackLoad && (
                          <input
                            inputMode="decimal"
                            value={s.load}
                            placeholder="kg"
                            onFocus={selectAllOnFocus}
                            onChange={(e) => {
                              const val = e.target.value;
                              updateEntry(idx, (ent) => ({
                                ...ent,
                                sets: ent.sets!.map((item, i) =>
                                  i === sIdx ? { ...item, load: val } : item
                                )
                              }));
                            }}
                            className="w-full py-2 px-1.5 rounded-lg bg-[#141418] border border-[#27272F] text-xs font-mono text-center text-[#F4F4F5] focus:outline-none focus:border-[#C8FF00]"
                          />
                        )}

                        <input
                          inputMode="decimal"
                          value={s.value}
                          placeholder={entry.mode === 'hold' ? '秒' : '次'}
                          onFocus={selectAllOnFocus}
                          onChange={(e) => {
                            const val = e.target.value;
                            updateEntry(idx, (ent) => ({
                              ...ent,
                              sets: ent.sets!.map((item, i) =>
                                i === sIdx ? { ...item, value: val } : item
                              )
                            }));
                          }}
                          className="w-full py-2 px-1.5 rounded-lg bg-[#141418] border border-[#27272F] text-sm font-mono font-bold text-center text-[#F4F4F5] tabular-nums focus:outline-none focus:border-[#C8FF00]"
                        />

                        {entry.mode === 'hold' && (
                          <button
                            type="button"
                            onClick={() => setHoldModal({ entryIdx: idx, setIdx: sIdx })}
                            className="h-10 rounded-xl bg-[#1E1E26] hover:bg-[#2A2A35] text-[#C8FF00] flex items-center justify-center active:scale-90 transition"
                            aria-label="计秒"
                          >
                            <Play className="w-3.5 h-3.5 fill-current" />
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => handleToggleSetDone(idx, sIdx)}
                          className={`h-10 rounded-xl flex items-center justify-center font-bold active:scale-90 transition ${
                            s.done
                              ? 'bg-[#C8FF00] text-[#09090B]'
                              : 'bg-[#1E1E26] text-[#71717A] border border-[#2C2C35]'
                          }`}
                          aria-label="完成该组"
                        >
                          <Check className="w-4 h-4 stroke-[2.8]" />
                        </button>
                      </div>
                    ))}
                  </div>

                  <div className="mt-2.5 flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleAddSet(idx)}
                      className="flex-1 py-2.5 rounded-xl bg-[#1A1A21] hover:bg-[#23232D] text-xs font-semibold text-[#E4E4E7] active:scale-[0.99] transition"
                    >
                      + 加一组
                    </button>
                    {entry.sets.length > 1 && (
                      <button
                        type="button"
                        onClick={() => handleRemoveLastSet(idx)}
                        className="px-4 py-2.5 rounded-xl bg-[#1A1A21] hover:bg-[#FF453A]/15 text-xs font-medium text-[#A1A1AA] hover:text-[#FF453A] active:scale-[0.98] transition"
                      >
                        − 删一组
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* MODE: COMPLEX */}
              {entry.mode === 'complex' && entry.rounds && (
                <div>
                  {entry.recipe && entry.recipe.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5 mb-3 px-3 py-2 rounded-xl bg-[#09090B] border border-[#1E1E24] text-xs font-mono text-[#D4D4D8]">
                      {entry.recipe.map((step, i) => (
                        <React.Fragment key={i}>
                          <span>{step}</span>
                          {i < entry.recipe!.length - 1 && (
                            <span className="text-[#C8FF00]">→</span>
                          )}
                        </React.Fragment>
                      ))}
                    </div>
                  )}

                  <div className="space-y-1.5">
                    {entry.rounds.map((r, rIdx) => (
                      <div
                        key={r.id}
                        className={`grid items-center gap-2 px-2 py-2 rounded-xl border transition ${
                          r.done
                            ? 'bg-[#C8FF00]/10 border-[#C8FF00]/40'
                            : 'bg-[#0E0E12] border-[#1E1E24]'
                        } ${
                          entry.trackLoad
                            ? 'grid-cols-[36px_1fr_82px_48px]'
                            : 'grid-cols-[36px_1fr_48px]'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            if (entry.rounds!.length > 1 && window.confirm(`删除第 ${rIdx + 1} 轮？`)) {
                              handleDeleteSet(idx, rIdx);
                            }
                          }}
                          className={`text-xs font-mono text-center ${
                            r.done ? 'text-[#C8FF00] font-bold' : 'text-[#71717A]'
                          }`}
                        >
                          R{rIdx + 1}
                        </button>

                        <input
                          value={r.summary}
                          onFocus={selectAllOnFocus}
                          onChange={(e) => {
                            const val = e.target.value;
                            updateEntry(idx, (ent) => ({
                              ...ent,
                              rounds: ent.rounds!.map((item, i) =>
                                i === rIdx ? { ...item, summary: val } : item
                              )
                            }));
                          }}
                          className="w-full py-1.5 px-2 rounded-lg bg-[#141418] border border-[#27272F] text-xs font-mono text-[#F4F4F5] focus:outline-none focus:border-[#C8FF00]"
                        />

                        {entry.trackLoad && (
                          <input
                            inputMode="decimal"
                            value={r.load}
                            placeholder="kg"
                            onFocus={selectAllOnFocus}
                            onChange={(e) => {
                              const val = e.target.value;
                              updateEntry(idx, (ent) => ({
                                ...ent,
                                rounds: ent.rounds!.map((item, i) =>
                                  i === rIdx ? { ...item, load: val } : item
                                )
                              }));
                            }}
                            className="w-full py-1.5 px-1.5 rounded-lg bg-[#141418] border border-[#27272F] text-xs font-mono text-center text-[#F4F4F5] focus:outline-none focus:border-[#C8FF00]"
                          />
                        )}

                        <button
                          type="button"
                          onClick={() => handleToggleRoundDone(idx, rIdx)}
                          className={`h-10 rounded-xl flex items-center justify-center active:scale-90 transition ${
                            r.done
                              ? 'bg-[#C8FF00] text-[#09090B]'
                              : 'bg-[#1E1E26] text-[#71717A] border border-[#2C2C35]'
                          }`}
                        >
                          <Check className="w-4 h-4 stroke-[2.8]" />
                        </button>
                      </div>
                    ))}
                  </div>

                  <div className="mt-2.5 flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleAddSet(idx)}
                      className="flex-1 py-2.5 rounded-xl bg-[#1A1A21] hover:bg-[#23232D] text-xs font-semibold text-[#E4E4E7]"
                    >
                      + 加一轮
                    </button>
                    {entry.rounds.length > 1 && (
                      <button
                        type="button"
                        onClick={() => handleRemoveLastSet(idx)}
                        className="px-4 py-2.5 rounded-xl bg-[#1A1A21] hover:bg-[#FF453A]/15 text-xs font-medium text-[#A1A1AA] hover:text-[#FF453A]"
                      >
                        − 删一轮
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* MODE: TIME BLOCK */}
              {entry.mode === 'time_block' && entry.timeBlock && (() => {
                const tb = entry.timeBlock;
                const liveElapsed = getBlockLiveElapsed(entry);
                const isRunning = !!blockTimers[entry.id]?.running;
                const shownSec = tb.isCountdown
                  ? Math.max(0, tb.targetSec - liveElapsed)
                  : liveElapsed;

                return (
                  <div className="rounded-2xl bg-[#09090B] border border-[#1E1E24] p-4 space-y-3.5">
                    {/* Countdown vs Stopwatch switcher + quick target */}
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <div className="inline-flex p-0.5 rounded-lg bg-[#141418] border border-[#22222A]">
                        <button
                          type="button"
                          onClick={() =>
                            updateEntry(idx, (e) => ({
                              ...e,
                              timeBlock: { ...e.timeBlock!, isCountdown: true }
                            }))
                          }
                          className={`px-2.5 py-1 rounded-md font-medium transition ${
                            tb.isCountdown ? 'bg-[#27272F] text-[#F4F4F5]' : 'text-[#71717A]'
                          }`}
                        >
                          倒计时
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            updateEntry(idx, (e) => ({
                              ...e,
                              timeBlock: { ...e.timeBlock!, isCountdown: false }
                            }))
                          }
                          className={`px-2.5 py-1 rounded-md font-medium transition ${
                            !tb.isCountdown ? 'bg-[#27272F] text-[#F4F4F5]' : 'text-[#71717A]'
                          }`}
                        >
                          正计时
                        </button>
                      </div>

                      {tb.isCountdown && (
                        <div className="flex items-center gap-1 font-mono">
                          {[10, 15, 20].map((m) => (
                            <button
                              key={m}
                              type="button"
                              onClick={() => {
                                setBlockTimers((prev) => ({
                                  ...prev,
                                  [entry.id]: { running: false, startedAtMs: 0, baseElapsedSec: 0 }
                                }));
                                updateEntry(idx, (e) => ({
                                  ...e,
                                  timeBlock: { ...e.timeBlock!, targetSec: m * 60, elapsedSec: 0 }
                                }));
                              }}
                              className={`px-2 py-1 rounded-md border ${
                                tb.targetSec === m * 60
                                  ? 'border-[#C8FF00]/50 text-[#C8FF00] bg-[#C8FF00]/10'
                                  : 'border-[#22222A] text-[#71717A]'
                              }`}
                            >
                              {m}m
                            </button>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Big Clock */}
                    <div className="text-center py-1">
                      <div
                        className={`font-mono text-5xl font-bold tabular-nums tracking-tight ${
                          isRunning ? 'text-[#C8FF00]' : 'text-[#F4F4F5]'
                        }`}
                      >
                        {formatMS(shownSec)}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => toggleBlockRun(entry)}
                      className={`w-full py-3 rounded-xl text-sm font-bold flex items-center justify-center gap-2 active:scale-[0.98] transition ${
                        isRunning
                          ? 'bg-[#27272F] text-[#F4F4F5]'
                          : 'bg-[#C8FF00] text-[#09090B]'
                      }`}
                    >
                      {isRunning ? (
                        <>
                          <Pause className="w-4 h-4 fill-current" /> 暂停计时
                        </>
                      ) : (
                        <>
                          <Play className="w-4 h-4 fill-current" />{' '}
                          {liveElapsed > 0 ? '继续计时' : '开始自由计时'}
                        </>
                      )}
                    </button>

                    {/* Optional +1 Counter & Best */}
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          updateEntry(idx, (e) => ({
                            ...e,
                            timeBlock: { ...e.timeBlock!, rounds: e.timeBlock!.rounds + 1 }
                          }))
                        }
                        className="p-3 rounded-xl bg-[#141418] border border-[#27272F] flex items-center justify-between text-left active:scale-95 transition"
                      >
                        <div>
                          <div className="text-[11px] text-[#71717A]">轮数 / 尝试</div>
                          <div className="font-mono text-lg font-bold tabular-nums mt-0.5">
                            {tb.rounds}
                          </div>
                        </div>
                        <span className="px-2.5 py-1.5 rounded-lg bg-[#C8FF00]/15 border border-[#C8FF00]/40 text-[#C8FF00] font-mono text-xs font-bold">
                          +1
                        </span>
                      </button>

                      <div className="p-3 rounded-xl bg-[#141418] border border-[#27272F]">
                        <div className="text-[11px] text-[#71717A]">最佳表现（选填）</div>
                        <input
                          value={tb.best}
                          placeholder="如 14s"
                          onChange={(e) => {
                            const val = e.target.value;
                            updateEntry(idx, (ent) => ({
                              ...ent,
                              timeBlock: { ...ent.timeBlock!, best: val }
                            }));
                          }}
                          className="w-full bg-transparent font-mono text-base font-bold text-[#F4F4F5] mt-0.5 focus:outline-none"
                        />
                      </div>
                    </div>

                    <input
                      value={tb.note}
                      placeholder="体感备注（选填，如：靠墙稳住3次，手指抓地很稳）"
                      onChange={(e) => {
                        const val = e.target.value;
                        updateEntry(idx, (ent) => ({
                          ...ent,
                          timeBlock: { ...ent.timeBlock!, note: val }
                        }));
                      }}
                      className="w-full px-3 py-2.5 rounded-xl bg-[#141418] border border-[#22222A] text-xs text-[#E4E4E7] focus:outline-none focus:border-[#C8FF00]"
                    />

                    <button
                      type="button"
                      onClick={() => {
                        if (isRunning) toggleBlockRun(entry);
                        updateEntry(idx, (e) => ({
                          ...e,
                          timeBlock: {
                            ...e.timeBlock!,
                            elapsedSec: Math.max(liveElapsed, e.timeBlock!.done ? liveElapsed : e.timeBlock!.elapsedSec || e.timeBlock!.targetSec),
                            done: !e.timeBlock!.done
                          }
                        }));
                      }}
                      className={`w-full py-3 rounded-xl text-xs font-bold border transition ${
                        tb.done
                          ? 'bg-[#C8FF00] text-[#09090B] border-transparent'
                          : 'bg-[#18181F] text-[#E4E4E7] border-[#2C2C35]'
                      }`}
                    >
                      {tb.done ? '✓ 已完成本块' : '标记完成本块'}
                    </button>
                  </div>
                );
              })()}

              {/* MODE: CARDIO */}
              {entry.mode === 'cardio' && entry.cardio && (() => {
                const c = entry.cardio;
                const pace = calculatePace(c.durationMin, c.distanceKm);
                const ct = cardioTimers[entry.id];
                const liveCardioSec = ct
                  ? ct.baseSec + (ct.running ? Math.floor((tickNow - ct.startedAtMs) / 1000) : 0)
                  : 0;

                return (
                  <div className="space-y-2.5">
                    <div className="grid grid-cols-2 gap-2">
                      <div className="p-3 rounded-xl bg-[#09090B] border border-[#22222A]">
                        <div className="flex items-center justify-between text-[11px] text-[#71717A]">
                          <span>时长 (分钟)</span>
                          <button
                            type="button"
                            onClick={() => toggleCardioTimer(entry, idx)}
                            className={`font-mono ${ct?.running ? 'text-[#C8FF00]' : 'text-[#A1A1AA]'}`}
                          >
                            {ct?.running ? `⏸ ${formatMS(liveCardioSec)}` : '▶ 计时'}
                          </button>
                        </div>
                        <input
                          inputMode="decimal"
                          value={c.durationMin}
                          placeholder="30"
                          onFocus={selectAllOnFocus}
                          onChange={(e) => {
                            const val = e.target.value;
                            updateEntry(idx, (ent) => ({
                              ...ent,
                              cardio: { ...ent.cardio!, durationMin: val }
                            }));
                          }}
                          className="w-full bg-transparent font-mono text-lg font-bold text-[#F4F4F5] mt-1 focus:outline-none"
                        />
                      </div>

                      <div className="p-3 rounded-xl bg-[#09090B] border border-[#22222A]">
                        <div className="flex items-center justify-between text-[11px] text-[#71717A]">
                          <span>距离 (km)</span>
                          {pace && <span className="font-mono text-[#C8FF00]">{pace}</span>}
                        </div>
                        <input
                          inputMode="decimal"
                          value={c.distanceKm}
                          placeholder="选填"
                          onFocus={selectAllOnFocus}
                          onChange={(e) => {
                            const val = e.target.value;
                            updateEntry(idx, (ent) => ({
                              ...ent,
                              cardio: { ...ent.cardio!, distanceKm: val }
                            }));
                          }}
                          className="w-full bg-transparent font-mono text-lg font-bold text-[#F4F4F5] mt-1 focus:outline-none"
                        />
                      </div>
                    </div>

                    <input
                      value={c.param}
                      placeholder="坡度 / 速度 / 爬升参数（如：坡度 12% · 速度 5.5）"
                      onChange={(e) => {
                        const val = e.target.value;
                        updateEntry(idx, (ent) => ({
                          ...ent,
                          cardio: { ...ent.cardio!, param: val }
                        }));
                      }}
                      className="w-full px-3 py-2.5 rounded-xl bg-[#09090B] border border-[#22222A] text-xs text-[#E4E4E7] focus:outline-none focus:border-[#C8FF00]"
                    />

                    <input
                      value={c.note}
                      placeholder="备注（选填，如：心率 145，全程鼻呼吸）"
                      onChange={(e) => {
                        const val = e.target.value;
                        updateEntry(idx, (ent) => ({
                          ...ent,
                          cardio: { ...ent.cardio!, note: val }
                        }));
                      }}
                      className="w-full px-3 py-2.5 rounded-xl bg-[#09090B] border border-[#22222A] text-xs text-[#E4E4E7] focus:outline-none focus:border-[#C8FF00]"
                    />

                    <button
                      type="button"
                      onClick={() =>
                        updateEntry(idx, (e) => ({
                          ...e,
                          cardio: { ...e.cardio!, done: !e.cardio!.done }
                        }))
                      }
                      className={`w-full py-3 rounded-xl text-xs font-bold transition ${
                        c.done
                          ? 'bg-[#C8FF00] text-[#09090B]'
                          : 'bg-[#1E1E26] text-[#E4E4E7] border border-[#2C2C35]'
                      }`}
                    >
                      {c.done ? '✓ 已记录本次有氧' : '✓ 完成有氧记录'}
                    </button>
                  </div>
                );
              })()}

              {/* Optional Per-Entry Note if set */}
              {entry.note !== undefined && entry.mode !== 'time_block' && entry.mode !== 'cardio' && (
                <input
                  value={entry.note}
                  placeholder="写一句本项备注（如：L6/R7、左腕略酸）"
                  onChange={(e) => {
                    const val = e.target.value;
                    updateEntry(idx, (ent) => ({ ...ent, note: val }));
                  }}
                  className="w-full px-3 py-2 rounded-xl bg-[#09090B] border border-[#22222A] text-xs text-[#E4E4E7] focus:outline-none focus:border-[#C8FF00]"
                />
              )}
            </section>
          );
        })}

        {/* Bottom Add Buttons */}
        <div className="grid grid-cols-2 gap-2.5 pt-1">
          <button
            type="button"
            onClick={() => setPickerModal({})}
            className="py-3.5 rounded-2xl bg-[#141418] border border-[#27272F] hover:border-[#3F3F4B] text-xs font-semibold text-[#F4F4F5] flex items-center justify-center gap-1.5 active:scale-[0.98] transition"
          >
            <Plus className="w-4 h-4 text-[#C8FF00]" /> 添加动作
          </button>
          <button
            type="button"
            onClick={() => setCreateExModal({ forceComplex: true })}
            className="py-3.5 rounded-2xl bg-[#141418] border border-[#27272F] hover:border-[#3F3F4B] text-xs font-semibold text-[#E4E4E7] flex items-center justify-center gap-1.5 active:scale-[0.98] transition"
          >
            <Plus className="w-4 h-4 text-[#A1A1AA]" /> 添加复合组
          </button>
        </div>
      </main>

      {/* Floating Rest Timer Bar */}
      {restState && (
        <RestTimerBar
          label={restState.label}
          targetEndMs={restState.targetEndMs}
          totalSec={restState.totalSec}
          soundEnabled={settings.soundEnabled}
          vibrateEnabled={settings.vibrateEnabled}
          onAdjust={(delta) =>
            setRestState((prev) => {
              if (!prev) return null;
              const nextEnd = Math.max(Date.now() + 5000, prev.targetEndMs + delta * 1000);
              const nextRem = Math.ceil((nextEnd - Date.now()) / 1000);
              return {
                ...prev,
                targetEndMs: nextEnd,
                totalSec: Math.max(prev.totalSec, nextRem)
              };
            })
          }
          onDismiss={() => setRestState(null)}
        />
      )}

      {/* Hold Stopwatch / Countdown Modal */}
      {holdModal && (() => {
        const entry = workout.entries[holdModal.entryIdx];
        const setObj = entry?.sets?.[holdModal.setIdx];
        if (!entry || !setObj) return null;
        const exRecord = exercises.find((x) => x.id === entry.exerciseId);
        const parsedVal = parseInt(setObj.value, 10);
        const initialTargetSec = !isNaN(parsedVal) && parsedVal > 0 ? parsedVal : null;
        const initialTimerMode = exRecord?.holdTimerMode ?? 'countdown';
        const initialPrepSec = exRecord?.holdPrepSec ?? settings.prepCountdownSec;

        return (
          <HoldTimerModal
            exerciseName={entry.exerciseName}
            setIndex={holdModal.setIdx}
            initialTargetSec={initialTargetSec}
            initialTimerMode={initialTimerMode}
            initialPrepSec={initialPrepSec}
            soundEnabled={settings.soundEnabled}
            vibrateEnabled={settings.vibrateEnabled}
            onSaveExerciseTimerPrefs={(prefs) => {
              db.exercises.update(entry.exerciseId, prefs);
            }}
            onComplete={(sec) => {
              updateEntry(holdModal.entryIdx, (e) => ({
                ...e,
                sets: e.sets!.map((s, i) =>
                  i === holdModal.setIdx ? { ...s, value: String(sec), done: true } : s
                )
              }));
              setHoldModal(null);
              triggerRest(entry.restSec, entry.exerciseName);
            }}
            onClose={() => setHoldModal(null)}
          />
        );
      })()}

      {/* Pre-Start Hold Timer Config Sheet (Accessible BEFORE tapping ▶) */}
      {holdConfigIdx !== null && (() => {
        const entry = workout.entries[holdConfigIdx];
        if (!entry) return null;
        const exRecord = exercises.find((x) => x.id === entry.exerciseId);
        const currMode = exRecord?.holdTimerMode ?? 'countdown';
        const parsedPrep = Math.max(0, Math.min(60, parseInt(holdConfigPrepInput, 10) || 0));

        const savePrefs = (nextMode: 'countdown' | 'stopwatch', nextPrepStr: string) => {
          const nextPrep = Math.max(0, Math.min(60, parseInt(nextPrepStr, 10) || 0));
          db.exercises.update(entry.exerciseId, {
            holdTimerMode: nextMode,
            holdPrepSec: nextPrep
          });
        };

        return (
          <div
            onClick={() => setHoldConfigIdx(null)}
            className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-md bg-[#141418] border-t sm:border border-[#2C2C35] rounded-t-3xl sm:rounded-3xl p-5 space-y-4 animate-slide-up safe-bottom"
            >
              <div className="flex items-center justify-between">
                <div>
                  <div className="text-sm font-bold">静态计时设置</div>
                  <div className="text-xs text-[#71717A] mt-0.5">
                    {entry.exerciseName}（独立记住，不影响其他动作）
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setHoldConfigIdx(null)}
                  className="w-8 h-8 rounded-full bg-[#1E1E26] flex items-center justify-center text-[#A1A1AA]"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div>
                <div className="text-xs text-[#A1A1AA] mb-1.5">点 ▶ 时的计时方式</div>
                <div className="grid grid-cols-2 p-1 rounded-xl bg-[#09090B] border border-[#22222A] text-xs font-semibold">
                  <button
                    type="button"
                    onClick={() => savePrefs('countdown', holdConfigPrepInput)}
                    className={`py-2.5 rounded-lg transition ${
                      currMode === 'countdown' ? 'bg-[#C8FF00] text-[#09090B]' : 'text-[#71717A]'
                    }`}
                  >
                    倒计时（自动进休息）
                  </button>
                  <button
                    type="button"
                    onClick={() => savePrefs('stopwatch', holdConfigPrepInput)}
                    className={`py-2.5 rounded-lg transition ${
                      currMode === 'stopwatch' ? 'bg-[#C8FF00] text-[#09090B]' : 'text-[#71717A]'
                    }`}
                  >
                    正计时（测极限）
                  </button>
                </div>
              </div>

              <div>
                <div className="text-xs text-[#A1A1AA] mb-1.5">开始前准备倒数（秒）</div>
                <div className="flex items-center gap-1.5">
                  {[0, 3, 5, 8, 10].map((sec) => (
                    <button
                      key={sec}
                      type="button"
                      onClick={() => {
                        setHoldConfigPrepInput(String(sec));
                        savePrefs(currMode, String(sec));
                      }}
                      className={`flex-1 py-2.5 rounded-xl font-mono text-xs font-bold border transition ${
                        holdConfigPrepInput === String(sec)
                          ? 'bg-[#C8FF00] text-[#09090B] border-transparent'
                          : 'bg-[#0E0E12] text-[#E4E4E7] border-[#27272F]'
                      }`}
                    >
                      {sec === 0 ? '关' : `${sec}s`}
                    </button>
                  ))}
                  <input
                    inputMode="numeric"
                    value={holdConfigPrepInput}
                    placeholder="秒"
                    onFocus={selectAllOnFocus}
                    onChange={(e) => {
                      const raw = e.target.value.replace(/[^\d]/g, '');
                      setHoldConfigPrepInput(raw);
                      if (raw !== '') savePrefs(currMode, raw);
                    }}
                    className="w-16 py-2.5 px-2 rounded-xl bg-[#09090B] border border-[#27272F] text-xs font-mono text-center text-[#F4F4F5] focus:outline-none focus:border-[#C8FF00]"
                  />
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  savePrefs(currMode, String(parsedPrep));
                  setHoldConfigIdx(null);
                }}
                className="w-full py-3 rounded-xl bg-[#C8FF00] text-[#09090B] text-sm font-bold"
              >
                完成
              </button>
            </div>
          </div>
        );
      })()}

      {/* Quick Rest Duration Picker Sheet */}
      {restPickerIdx !== null && (() => {
        const entry = workout.entries[restPickerIdx];
        if (!entry) return null;
        return (
          <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
            <div className="w-full max-w-md bg-[#141418] border-t sm:border border-[#2C2C35] rounded-t-3xl sm:rounded-3xl p-5 space-y-4 animate-slide-up safe-bottom">
              <div className="flex items-center justify-between">
                <div>
                  <div className="text-sm font-bold">设置组间休息时长</div>
                  <div className="text-xs text-[#71717A] mt-0.5">
                    {entry.exerciseName}（全局生效，所有训练日同步）
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setRestPickerIdx(null)}
                  className="w-8 h-8 rounded-full bg-[#1E1E26] flex items-center justify-center text-[#A1A1AA]"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-4 gap-2">
                {REST_OPTIONS.map((sec) => (
                  <button
                    key={sec}
                    type="button"
                    onClick={() => handleChangeRestSec(restPickerIdx, sec)}
                    className={`py-3 rounded-xl font-mono text-xs font-bold border transition ${
                      entry.restSec === sec
                        ? 'bg-[#C8FF00] text-[#09090B] border-transparent'
                        : 'bg-[#0E0E12] text-[#E4E4E7] border-[#27272F]'
                    }`}
                  >
                    {sec === 0 ? '关闭' : `${sec}s`}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2">
                <input
                  inputMode="numeric"
                  value={customRestInput}
                  onFocus={selectAllOnFocus}
                  onChange={(e) => setCustomRestInput(e.target.value.replace(/[^\d]/g, ''))}
                  placeholder="自定义秒数"
                  className="flex-1 px-3.5 py-2.5 rounded-xl bg-[#09090B] border border-[#27272F] text-sm font-mono text-[#F4F4F5] focus:outline-none focus:border-[#C8FF00]"
                />
                <button
                  type="button"
                  onClick={() =>
                    handleChangeRestSec(restPickerIdx, Math.max(0, parseInt(customRestInput, 10) || 0))
                  }
                  className="px-5 py-2.5 rounded-xl bg-[#C8FF00] text-[#09090B] text-xs font-bold"
                >
                  应用
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Card Action Menu Sheet (···) */}
      {menuIdx !== null && (() => {
        const entry = workout.entries[menuIdx];
        if (!entry) return null;
        return (
          <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
            <div className="w-full max-w-md bg-[#141418] border-t sm:border border-[#2C2C35] rounded-t-3xl sm:rounded-3xl p-5 space-y-3 animate-slide-up safe-bottom">
              <div className="flex items-center justify-between pb-1">
                <span className="text-sm font-bold truncate pr-2">{entry.exerciseName}</span>
                <button
                  type="button"
                  onClick={() => setMenuIdx(null)}
                  className="w-8 h-8 rounded-full bg-[#1E1E26] flex items-center justify-center text-[#A1A1AA]"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <button
                type="button"
                onClick={() => {
                  const target = menuIdx;
                  setMenuIdx(null);
                  setPickerModal({ replaceIdx: target });
                }}
                className="w-full text-left px-4 py-3 rounded-xl bg-[#1C1C22] hover:bg-[#24242D] text-sm font-medium"
              >
                替换动作（升阶 / 临时替换）
              </button>

              {(entry.mode === 'reps' || entry.mode === 'hold' || entry.mode === 'complex') && (
                <button
                  type="button"
                  onClick={() => {
                    const nextTrack = !entry.trackLoad;
                    updateEntry(menuIdx, (e) => ({ ...e, trackLoad: nextTrack }));
                    db.exercises.update(entry.exerciseId, { trackLoad: nextTrack });
                    setMenuIdx(null);
                  }}
                  className="w-full text-left px-4 py-3 rounded-xl bg-[#1C1C22] hover:bg-[#24242D] text-sm font-medium"
                >
                  {entry.trackLoad ? '隐藏「重量(kg)」列（纯自重）' : '显示「重量(kg)」列'}
                </button>
              )}

              {entry.mode !== 'time_block' && entry.mode !== 'cardio' && (
                <button
                  type="button"
                  onClick={() => {
                    updateEntry(menuIdx, (e) => ({ ...e, note: e.note ?? '' }));
                    setMenuIdx(null);
                  }}
                  className="w-full text-left px-4 py-3 rounded-xl bg-[#1C1C22] hover:bg-[#24242D] text-sm font-medium"
                >
                  添加本项备注
                </button>
              )}

              {/* Switch mode */}
              <div className="p-3 rounded-xl bg-[#0E0E12] border border-[#22222A]">
                <div className="text-xs text-[#71717A] mb-2">切换当次记录模式</div>
                <div className="grid grid-cols-4 gap-1.5">
                  {(['reps', 'hold', 'time_block', 'cardio'] as ExerciseMode[]).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => handleSwitchEntryMode(menuIdx, m)}
                      className={`py-2 rounded-lg text-xs font-semibold border ${
                        entry.mode === m
                          ? 'bg-[#C8FF00] text-[#09090B] border-transparent'
                          : 'bg-[#18181F] text-[#A1A1AA] border-[#27272F]'
                      }`}
                    >
                      {MODE_LABELS[m]}
                    </button>
                  ))}
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  const next = workout.entries.filter((_, i) => i !== menuIdx);
                  onChange({ ...workout, entries: next });
                  setMenuIdx(null);
                }}
                className="w-full text-left px-4 py-3 rounded-xl bg-[#FF453A]/12 text-[#FF453A] text-sm font-semibold flex items-center gap-2"
              >
                <Trash2 className="w-4 h-4" /> 移除本项
              </button>
            </div>
          </div>
        );
      })()}

      {/* Exercise Picker Modal */}
      {pickerModal && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="w-full max-w-md bg-[#141418] border-t sm:border border-[#2C2C35] rounded-t-3xl sm:rounded-3xl p-5 space-y-3.5 max-h-[85vh] flex flex-col animate-slide-up safe-bottom">
            <div className="flex items-center justify-between shrink-0">
              <span className="text-base font-bold">
                {pickerModal.replaceIdx !== undefined ? '替换动作' : '选择或新建动作'}
              </span>
              <button
                type="button"
                onClick={() => {
                  setPickerModal(null);
                  setPickerQuery('');
                }}
                className="w-8 h-8 rounded-full bg-[#1E1E26] flex items-center justify-center text-[#A1A1AA]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="relative shrink-0">
              <Search className="w-4 h-4 text-[#71717A] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                value={pickerQuery}
                onChange={(e) => setPickerQuery(e.target.value)}
                placeholder="点此搜索动作，或输入冷门新动作名…"
                className="w-full pl-10 pr-3.5 py-2.5 rounded-xl bg-[#09090B] border border-[#27272F] text-sm text-[#F4F4F5] focus:outline-none focus:border-[#C8FF00]"
              />
            </div>

            <button
              type="button"
              onClick={() => {
                const rep = pickerModal.replaceIdx;
                const q = pickerQuery.trim();
                setPickerModal(null);
                setPickerQuery('');
                setCreateExModal({ initialName: q, replaceIdx: rep });
              }}
              className="w-full py-2.5 px-3.5 rounded-xl bg-[#C8FF00]/12 border border-[#C8FF00]/40 text-[#C8FF00] text-xs font-bold flex items-center justify-center gap-1.5 shrink-0"
            >
              <Plus className="w-4 h-4" />
              {pickerQuery.trim() ? `立即创建「${pickerQuery.trim()}」` : '新建自定义动作'}
            </button>

            <div className="flex-1 overflow-y-auto space-y-1.5 min-h-[180px]">
              {sortedPickerExercises.map((ex) => (
                <button
                  key={ex.id}
                  type="button"
                  onClick={() => handlePickExercise(ex, pickerModal.replaceIdx)}
                  className="w-full text-left px-3.5 py-3 rounded-xl bg-[#1A1A21] hover:bg-[#23232E] border border-[#24242D] flex items-center justify-between gap-2"
                >
                  <span className="text-sm font-medium text-[#F4F4F5] truncate">{ex.name}</span>
                  <span className="text-xs font-mono text-[#71717A] shrink-0">
                    {MODE_LABELS[ex.defaultMode]}
                  </span>
                </button>
              ))}
              {sortedPickerExercises.length === 0 && (
                <div className="text-center text-xs text-[#71717A] py-8">
                  动作库暂无匹配，点上方按钮 2 秒新建即可使用
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Create Exercise / Complex Modal */}
      {createExModal && (
        <ExerciseModal
          initialName={createExModal.initialName}
          forceComplex={createExModal.forceComplex}
          onSave={handleCreateExercise}
          onClose={() => setCreateExModal(null)}
        />
      )}

      {/* Finish / Settlement Modal */}
      {finishModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="w-full max-w-md bg-[#141418] border-t sm:border border-[#2C2C35] rounded-t-3xl sm:rounded-3xl p-5 space-y-4 max-h-[90vh] overflow-y-auto animate-slide-up safe-bottom">
            <div>
              <div className="text-xs font-mono text-[#C8FF00] tracking-widest uppercase font-bold">
                SESSION COMPLETE
              </div>
              <h3 className="text-lg font-bold mt-0.5">{workout.routineName}</h3>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div className="rounded-xl bg-[#09090B] border border-[#22222A] p-3">
                <div className="text-xs text-[#71717A]">训练耗时</div>
                <div className="font-mono text-lg font-bold tabular-nums mt-0.5">
                  {formatHMS(elapsedSec)}
                </div>
              </div>
              <div className="rounded-xl bg-[#09090B] border border-[#22222A] p-3">
                <div className="text-xs text-[#71717A]">已完成组 / 块</div>
                <div className="font-mono text-lg font-bold tabular-nums text-[#C8FF00] mt-0.5">
                  {completedSetsCount}
                </div>
              </div>
            </div>

            <div>
              <label className="block text-xs text-[#A1A1AA] mb-1.5">
                今日体感 / 关节状态总备注（选填，导出给 AI 复盘极有用）
              </label>
              <textarea
                rows={3}
                value={sessionNotes}
                onChange={(e) => setSessionNotes(e.target.value)}
                placeholder="例：全程裸腕无不适；肘窝无发紧，俄挺前倾下周可升 4 组"
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#09090B] border border-[#27272F] text-sm text-[#F4F4F5] focus:outline-none focus:border-[#C8FF00]"
              />
            </div>

            {/* Smart Skeleton Sync Option */}
            {workout.routineId ? (
              skeletonDiffs.length > 0 ? (
                <label className="flex items-start gap-3 p-3.5 rounded-xl bg-[#C8FF00]/10 border border-[#C8FF00]/40 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={syncRoutine}
                    onChange={(e) => setSyncRoutine(e.target.checked)}
                    className="w-4 h-4 mt-0.5 accent-[#C8FF00] shrink-0"
                  />
                  <div className="text-xs leading-relaxed">
                    <div className="font-bold text-[#C8FF00]">
                      用本次最新成绩 / 编排更新「{workout.routineName}」
                    </div>
                    <div className="text-[#D4D4D8] mt-1">{skeletonDiffs.join(' · ')}</div>
                  </div>
                </label>
              ) : (
                <div className="px-3.5 py-2.5 rounded-xl bg-[#09090B] border border-[#22222A] text-xs text-[#71717A]">
                  本次成绩与计划一致 · 直接保存至训练历史
                </div>
              )
            ) : (
              workout.entries.length > 0 && (
                <div className="space-y-2 p-3.5 rounded-xl bg-[#0E0E12] border border-[#22222A]">
                  <label className="flex items-center gap-2.5 text-xs font-medium text-[#E4E4E7] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={saveAsRoutine}
                      onChange={(e) => setSaveAsRoutine(e.target.checked)}
                      className="w-4 h-4 accent-[#C8FF00]"
                    />
                    顺便存为首页固定训练日
                  </label>
                  {saveAsRoutine && (
                    <input
                      value={newRoutineName}
                      onChange={(e) => setNewRoutineName(e.target.value)}
                      placeholder="输入训练日名称"
                      className="w-full px-3 py-2 rounded-lg bg-[#09090B] border border-[#27272F] text-xs text-[#F4F4F5] focus:outline-none focus:border-[#C8FF00]"
                    />
                  )}
                </div>
              )
            )}

            <div className="grid grid-cols-2 gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setFinishModalOpen(false)}
                className="py-3.5 rounded-xl bg-[#22222A] text-sm font-medium text-[#E4E4E7]"
              >
                继续训练
              </button>
              <button
                type="button"
                onClick={handleConfirmFinish}
                className="py-3.5 rounded-xl bg-[#C8FF00] text-[#09090B] text-sm font-bold active:scale-95 transition"
              >
                保存训练
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
