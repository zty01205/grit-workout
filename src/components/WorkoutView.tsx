import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Check,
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
  RunningHold,
  SessionEntry,
  WorkoutSession
} from '../types';
import { MODE_LABELS } from '../types';
import { calculatePace, formatHMS, formatMS } from '../utils/export';
import { playCompleteBeep, playTickBeep, primeAudio, requestWakeLock } from '../utils/audio';
import {
  buildEntryFromExercise,
  entriesToRoutineItems
} from '../utils/workoutBuilder';
import { completedCount, validQuantity, planChanges } from '../utils/progress';
import { ExerciseHistory } from './ExerciseHistory';
import { HoldTimerModal } from './HoldTimerModal';
import { RestTimerBar } from './RestTimerBar';
import { ExerciseModal } from './ExerciseModal';
import { useBackHandler } from '../utils/backStack';
import { selectAllOnFocus } from '../utils/input';

interface WorkoutViewProps {
  workout: ActiveWorkoutState;
  exercises: Exercise[];
  settings: AppSettings;
  sessions: WorkoutSession[];
  onChange: React.Dispatch<React.SetStateAction<ActiveWorkoutState | null>>;
  onFinish: (session: WorkoutSession) => void;
  onDiscard: () => void;
}

const REST_OPTIONS = [0, 60, 90, 120, 150, 180, 240];

export const WorkoutView: React.FC<WorkoutViewProps> = ({
  workout,
  sessions,
  exercises,
  settings,
  onChange,
  onFinish,
  onDiscard
}) => {
  const [elapsedSec, setElapsedSec] = useState<number>(() =>
    Math.max(0, Math.floor((Date.now() - workout.startedAt) / 1000))
  );
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [wakeActive, setWakeActive] = useState(false);
  const wakeRef = useRef<WakeLockSentinel | null>(null);

  const [runningHold, setRunningHold] = useState<RunningHold | undefined>(workout.timers?.hold);
  const [restState, setRestState] = useState(() => {
    const saved = workout.timers?.rest;
    return saved && saved.targetEndMs > Date.now() ? saved : null;
  });
  const [blockTimers, setBlockTimers] = useState(() => workout.timers?.blocks ?? {});
  const [cardioTimers, setCardioTimers] = useState(() => workout.timers?.cardio ?? {});
  const [tickNow, setTickNow] = useState(() => Date.now());
  const blockBeepedRef = useRef<Record<string, boolean>>({});
  const blockLastTickRef = useRef<Record<string, number>>({});

  useEffect(() => {
    onChange(current => current && {
      ...current, timers: { hold: runningHold, rest: restState, blocks: blockTimers, cardio: cardioTimers }
    });
  }, [restState, blockTimers, cardioTimers, runningHold, onChange]);

  useEffect(() => {
    if (restState && !workout.entries.some(e =>
      (e.sets ?? e.rounds)?.some(row => row.id === restState.source && row.done)
    )) setRestState(null);
  }, [workout.entries, restState]);

  // Modals
  const [holdModal, setHoldModal] = useState<{ entryIdx: number; setIdx: number } | null>(workout.timers?.hold ?? null);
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
  const [historyEntry, setHistoryEntry] = useState<SessionEntry | null>(null);
  const [selectedChanges, setSelectedChanges] = useState<Set<string>>(new Set());
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [invalidRow, setInvalidRow] = useState('');
  const [reviewAt, setReviewAt] = useState(0);
  const [changes, setChanges] = useState<ReturnType<typeof planChanges>>([]);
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

  const triggerRest = (restSec: number, label: string, source: string, startedAt = Date.now()) => {
    if (startedAt + restSec * 1000 <= Date.now()) return setRestState(null);
    primeAudio();
    setRestState({
      label, source,
      totalSec: restSec,
      targetEndMs: startedAt + restSec * 1000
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
    if (willBeDone && !validQuantity(entry.sets[setIdx].value)) {
      setInvalidRow(entry.sets[setIdx].id);
      return;
    }
    setInvalidRow('');
    updateEntry(entryIdx, (e) => ({
      ...e,
      sets: e.sets!.map((s, i) => (i === setIdx ? { ...s, done: willBeDone } : s))
    }));
    if (willBeDone) triggerRest(entry.restSec, entry.exerciseName, entry.sets[setIdx].id);
  };

  const handleToggleRoundDone = (entryIdx: number, rIdx: number) => {
    const entry = workout.entries[entryIdx];
    if (!entry.rounds) return;
    const willBeDone = !entry.rounds[rIdx].done;
    if (willBeDone && !entry.rounds[rIdx].summary.trim()) {
      setInvalidRow(entry.rounds[rIdx].id);
      return;
    }
    setInvalidRow('');
    updateEntry(entryIdx, (e) => ({
      ...e,
      rounds: e.rounds!.map((r, i) => (i === rIdx ? { ...r, done: willBeDone } : r))
    }));
    if (willBeDone) triggerRest(entry.restSec, entry.exerciseName, entry.rounds[rIdx].id);
  };

  const handleAddSet = (entryIdx: number) => {
    updateEntry(entryIdx, (e) => {
      if (e.mode === 'complex' && e.rounds) {
        const ref = e.rounds.at(-1);
        return {
          ...e,
          rounds: [
            ...e.rounds,
            {
              id: uid('rnd'),
              load: ref?.load ?? '',
              summary: ref?.summary ?? '',
              done: false
            }
          ]
        };
      }
      if (e.sets) {
        const ref = e.sets.at(-1);
        return {
          ...e,
          sets: [
            ...e.sets,
            {
              id: uid('set'),
              load: ref?.load ?? '',
              value: ref?.value ?? '',
              done: false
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
    updateEntry(entryIdx, (e) => ({ ...e, restSec: sec }));
    setRestPickerIdx(null);
    setCustomRestInput('');
  };

  const handleSwitchEntryMode = async (entryIdx: number, nextMode: ExerciseMode) => {
    const entry = workout.entries[entryIdx];
    if (entry.mode === nextMode) return setMenuIdx(null);
    if (completedCount(entry) && !window.confirm('切换模式会清除这个动作的本次记录，继续？')) return;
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
    updateEntry(entryIdx, () => ({ ...rebuilt, routineItemId: entry.routineItemId }));
    setMenuIdx(null);
  };

  const handlePickExercise = async (ex: Exercise, replaceIdx?: number) => {
    const newEntry = await buildEntryFromExercise(ex);

    if (replaceIdx !== undefined) {
      const old = workout.entries[replaceIdx];
      if (completedCount(old) && !window.confirm('替换后会清除这个动作的本次记录，继续？')) return;
      newEntry.routineItemId = old.routineItemId;
      const next = workout.entries.map((e, i) => (i === replaceIdx ? newEntry : e));
      onChange({ ...workout, entries: next });
    } else {
      onChange({ ...workout, entries: [...workout.entries, newEntry] });
    }
    setPickerModal(null);
    setPickerQuery('');
    requestAnimationFrame(() => document.getElementById(newEntry.id)?.scrollIntoView({ block: 'nearest' }));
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
    return t.baseElapsedSec + Math.max(0, Math.floor((Date.now() - t.startedAtMs) / 1000));
  };

  const cardioSeconds = (id: string, now: number) => {
    const timer = cardioTimers[id];
    if (!timer) return 0;
    return timer.baseSec + (timer.running ? Math.max(0, Math.floor((now - timer.startedAtMs) / 1000)) : 0);
  };

  const stopCardio = (entry: SessionEntry, idx: number, complete: boolean) => {
    const seconds = cardioSeconds(entry.id, Date.now());
    setCardioTimers(prev => ({ ...prev, [entry.id]: { running: false, startedAtMs: 0, baseSec: seconds } }));
    updateEntry(idx, e => ({
      ...e, cardio: { ...e.cardio!, done: complete && seconds > 0,
        durationSec: seconds, durationMin: seconds ? String(seconds / 60) : '' }
    }));
    if (complete && !seconds) setInvalidRow(entry.id);
  };

  const toggleCardioTimer = (entry: SessionEntry, idx: number) => {
    primeAudio();
    if (cardioTimers[entry.id]?.running) return stopCardio(entry, idx, false);
    setInvalidRow('');
    setCardioTimers(prev => ({ ...prev, [entry.id]: {
      running: true, startedAtMs: Date.now(), baseSec: prev[entry.id]?.baseSec ?? 0
    }}));
    updateEntry(idx, e => ({ ...e, cardio: { ...e.cardio!, done: false, durationMin: '', durationSec: undefined } }));
  };

  const completedSetsCount = workout.entries.reduce((sum,e) => sum + completedCount(e), 0);
  const totalSets = workout.entries.reduce((sum,e) => sum + (e.sets?.length ?? e.rounds?.length ?? 1), 0);
  const canFinish = completedSetsCount > 0 || workout.entries.some(e =>
    e.cardio && cardioTimers[e.id]?.running && cardioSeconds(e.id, tickNow) > 0 ||
    e.timeBlock && blockTimers[e.id]?.running && getBlockLiveElapsed(e) > 0
  );

  const openSettlement = () => {
    if (!canFinish) return;
    const now = Date.now();
    // Freeze live timers at the review boundary, including a direct finish without pausing.
    const entries = workout.entries.map(e => {
      if (e.cardio && cardioTimers[e.id]?.running) {
        const seconds = cardioSeconds(e.id, now);
        setCardioTimers(prev => ({ ...prev, [e.id]: { running: false, startedAtMs: 0, baseSec: seconds } }));
        return { ...e, cardio: { ...e.cardio, done: seconds > 0, durationSec: seconds, durationMin: String(seconds / 60) } };
      }
      if (e.timeBlock && blockTimers[e.id]?.running) {
        const t = blockTimers[e.id];
        const sec = t.baseElapsedSec + Math.floor((now - t.startedAtMs) / 1000);
        const elapsed = e.timeBlock.isCountdown ? Math.min(e.timeBlock.targetSec, sec) : sec;
        setBlockTimers(prev => ({ ...prev, [e.id]: { running: false, startedAtMs: 0, baseElapsedSec: elapsed } }));
        return { ...e, timeBlock: { ...e.timeBlock, done: elapsed > 0, elapsedSec: elapsed } };
      }
      return e;
    });
    if (!entries.some(completedCount)) return;
    onChange({ ...workout, entries });
    setError('');
    setReviewAt(now);
    const options = planChanges(workout.originalItemsSnapshot, entries);
    setChanges(options);
    setSelectedChanges(new Set(options.filter(c => c.suggested).map(c => c.key)));
    setNewRoutineName(workout.routineName);
    setFinishModalOpen(true);
  };

  const handleConfirmFinish = async () => {
    if (saving || !completedSetsCount) return;
    setSaving(true);
    setError('');
    const session: WorkoutSession = {
      id: uid('ses'), routineId: workout.routineId,
      routineName: workout.routineName.trim() || '自由训练',
      startedAt: workout.startedAt, endedAt: reviewAt,
      durationSec: Math.max(1, Math.floor((reviewAt - workout.startedAt) / 1000)),
      notes: sessionNotes.trim() || undefined, entries: workout.entries
    };
    const actual = session.entries.filter(completedCount);
    try {
      await db.transaction('rw', db.sessions, db.exercises, db.routines, async () => {
        await db.sessions.put(session);
        await Promise.all(actual.map(e => db.exercises.update(e.exerciseId, { lastUsedAt: reviewAt })));
        if (workout.routineId) {
          const selected = changes.filter(c => selectedChanges.has(c.key));
          const items = selected.reduce((list, c) => c.apply(list), workout.originalItemsSnapshot ?? []);
          if (selected.length && !items.length) throw new Error('empty-plan');
          await db.routines.update(workout.routineId, {
            ...(selected.length ? { items } : {}), lastCompletedAt: reviewAt
          });
        } else if (saveAsRoutine) {
          const items = entriesToRoutineItems(actual.map(e => ({
            ...e, sets: e.sets?.filter(r => r.done), rounds: e.rounds?.filter(r => r.done)
          })));
          const id = uid('rt');
          await db.routines.put({
            id, name: newRoutineName.trim() || '自定义训练日',
            order: await db.routines.count() + 1, items, lastCompletedAt: reviewAt, createdAt: reviewAt
          });
          await db.sessions.update(session.id, { routineId: id });
        }
      });
      onFinish(session);
    } catch (err) {
      setSaving(false);
      setError(err instanceof Error && err.message === 'empty-plan'
        ? '请为下次训练至少保留一个动作。' : '保存失败，训练仍保留在本机，请重试。');
    }
  };

  const handleDiscardClick = () => {
    const hasProgress = workout.entries.some(
      (e) =>
        e.sets?.some((s) => s.done) ||
        e.rounds?.some((r) => r.done) ||
        e.timeBlock?.done ||
        e.cardio?.done
    );
    if ((!hasProgress && !workout.entries.length) || window.confirm('放弃本次训练？本次填写的数据将不会保存。')) {
      onDiscard();
    }
  };

  useBackHandler(true, handleDiscardClick, 5);
  useBackHandler(optionsOpen, () => setOptionsOpen(false), 30);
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

  const sortedPickerExercises = [...exercises]
    .filter((ex) => ex.name.toLowerCase().includes(pickerQuery.trim().toLowerCase()))
    .sort((a, b) => b.lastUsedAt - a.lastUsedAt);

  return (
    <div className="min-h-screen bg-[#09090B] text-[#F4F4F5] pb-44">
      {historyEntry && <ExerciseHistory entry={historyEntry} sessions={sessions} onClose={() => setHistoryEntry(null)} />}
      {/* Top Sticky Header */}
      <header className="sticky top-0 z-30 bg-[#09090B]/95 backdrop-blur-md border-b border-[#1E1E24] px-4 pb-3 safe-top">
        <div className="max-w-lg mx-auto flex items-center justify-between gap-2">
          <button type="button" aria-label="训练选项" onClick={() => setOptionsOpen(true)}
            className="w-10 h-10 flex items-center justify-center text-[#C1C1CD] rounded-full bg-[#19191D]">
            <MoreHorizontal size={20}/>
          </button>

          <div className="min-w-0 flex-1 pl-1">
            {workout.routineId ? (
              <div className="text-sm font-bold truncate">{workout.routineName}</div>
            ) : (
              <input
                value={workout.routineName}
                onChange={(e) => onChange({ ...workout, routineName: e.target.value })}
                className="w-full bg-transparent text-sm font-bold text-[#F4F4F5] focus:outline-none border-b border-transparent focus:border-[#C8FF00]"
              />
            )}
            <div className="flex items-center gap-2 text-xs font-mono tabular-nums text-[#A1A1AA] mt-0.5">
              <span>{formatHMS(elapsedSec)}</span>
              {totalSets > 0 && <span>· 已完成 {completedSetsCount}/{totalSets}</span>}
            </div>
          </div>

          <button
            type="button"
            onClick={openSettlement}
            disabled={!canFinish}
            className="px-3 py-2.5 rounded-xl bg-[#25262C] text-[#F4F4F5] disabled:text-[#858590] disabled:bg-transparent text-xs font-semibold active:scale-95 transition shrink-0"
          >
            结束训练
          </button>
        </div>
        {totalSets > 0 && <div className="max-w-lg mx-auto mt-2 h-[3px] rounded-full bg-[#26272C] overflow-hidden">
          <div className="h-full bg-[#C8FF00] transition-all" style={{ width: `${completedSetsCount * 100 / totalSets}%` }} />
        </div>}
      </header>

      {optionsOpen && (
        <div onClick={() => setOptionsOpen(false)} className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center">
          <div role="dialog" aria-label="训练选项" onClick={e => e.stopPropagation()}
            className="w-full max-w-md bg-[#151519] rounded-t-3xl sm:rounded-3xl p-5 space-y-3 safe-bottom animate-slide-up">
            <div className="flex justify-between items-center">
              <h3 className="font-semibold">训练选项</h3>
              <button aria-label="关闭选项" className="p-2" onClick={() => setOptionsOpen(false)}><X size={18}/></button>
            </div>
            <button type="button" aria-pressed={wakeActive} onClick={async () => {
              if (!wakeActive) await enableWakeLock();
              else {
                await wakeRef.current?.release().catch(() => {});
                wakeRef.current = null;
                setWakeActive(false);
              }
            }} className="w-full bg-[#24242B] p-4 rounded-xl text-sm flex items-center gap-2">
              <Sun size={16}/>保持亮屏
              <span className="ml-auto text-[#C1C1C9]">{wakeActive ? '已开启' : '未开启'}</span>
            </button>
            <button type="button" onClick={handleDiscardClick}
              className="w-full text-sm text-[#FF8276] py-4 rounded-xl bg-[#FF453A]/10">放弃本次训练</button>
          </div>
        </div>
      )}

      {/* Main Scrollable Entries */}
      <main className="max-w-lg mx-auto px-3.5 pt-3.5 space-y-3.5">
        {/* Empty state for blank workout */}
        {workout.entries.length === 0 && (
          <div className="rounded-2xl border border-dashed border-[#2C2C35] bg-[#101014] px-6 py-10 text-center space-y-1.5">
            <div className="text-base font-bold text-[#F4F4F5]">自由训练</div>
            <p className="text-xs text-[#9696A3]">点击下方添加动作</p>
          </div>
        )}

        {/* Exercise Cards */}
        {workout.entries.map((entry, idx) => {
          const exRecord = exercises.find((x) => x.id === entry.exerciseId);
          const holdTimerMode = entry.holdTimerMode ?? exRecord?.holdTimerMode ?? 'countdown';
          const holdPrepSec = entry.holdPrepSec ?? exRecord?.holdPrepSec ?? settings.prepCountdownSec;

          return (
            <section
              key={entry.id}
              id={entry.id}
              className="work-card rounded-2xl bg-[#141418] border border-[#24242B] p-3.5 space-y-3"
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

                  <button type="button" onClick={() => setHistoryEntry(entry)}
                    className="text-xs text-[#B2B2BE] py-2 shrink-0">历史记录</button>
                  <button
                    aria-label="动作选项"
                    type="button"
                    onClick={() => setMenuIdx(idx)}
                    className="w-8 h-8 rounded-lg bg-[#1A1A21] hover:bg-[#252530] flex items-center justify-center text-[#A1A1AA] shrink-0"
                  >
                    <MoreHorizontal className="w-4 h-4" />
                  </button>
                </div>

                {invalidRow === entry.id && <p role="alert" className="field-error">{entry.cardio ? '请先计时或填写训练分钟数' : '请先计时或记录轮数、最佳成绩'}</p>}
                {/* Quick Config Pills Row (Rest + Hold Timer Prefs) */}
                {(entry.mode === 'reps' ||
                  entry.mode === 'hold' ||
                  entry.mode === 'complex') && (
                  <div className="flex items-center flex-wrap gap-1.5">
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
                  </div>
                )}
              </div>

              {/* MODE: REPS / HOLD */}
              {(entry.mode === 'reps' || entry.mode === 'hold') && entry.sets && (
                <div>
                  {entry.sets.some(row => row.id === invalidRow) && <p role="alert" className="field-error">请先填写有效的{entry.mode === 'hold' ? '秒数' : '次数'}</p>}
                  <div className={`set-table ${entry.trackLoad ? 'weighted' : ''} ${entry.mode === 'hold' ? 'hold' : ''}`}>
                    <div className="set-line set-heading">
                      <span>组</span>
                      {entry.trackLoad && <span>重量 kg</span>}
                      <span>{entry.mode === 'hold' ? '秒数' : '次数'}</span>
                      {entry.mode === 'hold' && <span>计时</span>}
                      <span>完成</span>
                    </div>
                    {entry.sets.map((s, sIdx) => (
                      <div key={s.id} className={`set-line ${s.done ? 'done' : ''}`}>
                        <button
                          type="button"
                          onClick={() => {
                            if (entry.sets!.length > 1 && window.confirm(`删除第 ${sIdx + 1} 组？`)) {
                              handleDeleteSet(idx, sIdx);
                            }
                          }}
                          className={`text-xs font-mono text-center ${
                            s.done ? 'text-[#C8FF00] font-bold' : 'text-[#9696A3]'
                          }`}
                          title="点击可删除该组"
                        >
                          {sIdx + 1}
                        </button>

                        {entry.trackLoad && (
                          <input
                            inputMode="decimal"
                            aria-label={`第 ${sIdx+1} 组重量`}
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
                          aria-label={`第 ${sIdx+1} 组${entry.mode === 'hold' ? '秒数' : '次数'}`}
                          aria-invalid={invalidRow === s.id}
                          value={s.value}
                          placeholder={entry.mode === 'hold' ? '秒' : '次'}
                          onFocus={selectAllOnFocus}
                          onChange={(e) => {
                            const val = e.target.value;
                            setInvalidRow('');
                            updateEntry(idx, (ent) => ({
                              ...ent,
                              sets: ent.sets!.map((item, i) =>
                                i === sIdx ? { ...item, value: val, done: item.done && validQuantity(val) } : item
                              )
                            }));
                          }}
                          className="w-full py-2 px-1.5 rounded-lg bg-[#141418] border border-[#27272F] text-sm font-mono font-bold text-center text-[#F4F4F5] tabular-nums focus:outline-none focus:border-[#C8FF00]"
                        />

                        {entry.mode === 'hold' && (
                          <button
                            type="button"
                            onClick={() => { setRestState(null); setHoldModal({ entryIdx: idx, setIdx: sIdx }); }}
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
                              : 'bg-[#1E1E26] text-[#9696A3] border border-[#2C2C35]'
                          }`}
                          aria-pressed={s.done}
                          aria-label={s.done ? '撤销本组' : '完成本组'}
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
                      ＋ 添加一组
                    </button>
                  </div>
                </div>
              )}

              {/* MODE: COMPLEX */}
              {entry.mode === 'complex' && entry.rounds && (
                <div>
                  {entry.rounds.some(row => row.id === invalidRow) && <p role="alert" className="field-error">请先填写本轮内容</p>}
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

                  <div className={`set-table circuit ${entry.trackLoad ? 'weighted' : ''}`}>
                    <div className="set-line set-heading">
                      <span>轮</span>
                      <span>每步次数</span>
                      {entry.trackLoad && <span>重量 kg</span>}
                      <span>完成</span>
                    </div>
                    {entry.rounds.map((r, rIdx) => (
                      <div key={r.id} className={`set-line ${r.done ? 'done' : ''}`}>
                        <button
                          type="button"
                          onClick={() => {
                            if (entry.rounds!.length > 1 && window.confirm(`删除第 ${rIdx + 1} 轮？`)) {
                              handleDeleteSet(idx, rIdx);
                            }
                          }}
                          className={`text-xs font-mono text-center ${
                            r.done ? 'text-[#C8FF00] font-bold' : 'text-[#9696A3]'
                          }`}
                        >
                          {rIdx + 1}
                        </button>

                        <input
                          aria-label={`第 ${rIdx+1} 轮每步次数`}
                          value={r.summary}
                          onFocus={selectAllOnFocus}
                          onChange={(e) => {
                            const val = e.target.value;
                            setInvalidRow('');
                            updateEntry(idx, (ent) => ({
                              ...ent,
                              rounds: ent.rounds!.map((item, i) =>
                                i === rIdx ? { ...item, summary: val, done: item.done && !!val.trim() } : item
                              )
                            }));
                          }}
                          className="w-full py-1.5 px-2 rounded-lg bg-[#141418] border border-[#27272F] text-xs font-mono text-[#F4F4F5] focus:outline-none focus:border-[#C8FF00]"
                        />

                        {entry.trackLoad && (
                          <input
                            inputMode="decimal"
                            aria-label={`第 ${rIdx+1} 轮重量`}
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
                          aria-label={r.done ? '撤销本轮' : '完成本轮'}
                          onClick={() => handleToggleRoundDone(idx, rIdx)}
                          className={`h-10 rounded-xl flex items-center justify-center active:scale-90 transition ${
                            r.done
                              ? 'bg-[#C8FF00] text-[#09090B]'
                              : 'bg-[#1E1E26] text-[#9696A3] border border-[#2C2C35]'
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
                      ＋ 添加一轮
                    </button>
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
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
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
                            tb.isCountdown ? 'bg-[#27272F] text-[#F4F4F5]' : 'text-[#9696A3]'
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
                            !tb.isCountdown ? 'bg-[#27272F] text-[#F4F4F5]' : 'text-[#9696A3]'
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
                                  timeBlock: { ...e.timeBlock!, targetSec: m * 60, elapsedSec: 0, done: false }
                                }));
                              }}
                              className={`px-2 py-1 rounded-md border ${
                                tb.targetSec === m * 60
                                  ? 'border-[#C8FF00]/50 text-[#C8FF00] bg-[#C8FF00]/10'
                                  : 'border-[#22222A] text-[#9696A3]'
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
                      disabled={tb.done}
                      onClick={() => { setInvalidRow(''); toggleBlockRun(entry); }}
                      className={`w-full py-3 rounded-xl text-sm font-bold flex items-center justify-center gap-2 active:scale-[0.98] transition ${
                        isRunning
                          ? 'bg-[#27272F] text-[#F4F4F5]'
                          : 'bg-[#C8FF00] text-[#09090B]'
                      }`}
                    >
                      {tb.done ? '计时已结束' : isRunning ? (
                        <>
                          <Pause className="w-4 h-4 fill-current" /> 暂停计时
                        </>
                      ) : (
                        <>
                          <Play className="w-4 h-4 fill-current" />{' '}
                          {liveElapsed > 0 ? '继续计时' : '开始计时'}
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
                          <div className="text-[11px] text-[#9696A3]">轮数</div>
                          <div className="font-mono text-lg font-bold tabular-nums mt-0.5">
                            {tb.rounds}
                          </div>
                        </div>
                        <span className="px-2.5 py-1.5 rounded-lg bg-[#C8FF00]/15 border border-[#C8FF00]/40 text-[#C8FF00] font-mono text-xs font-bold">
                          +1
                        </span>
                      </button>

                      <div className="p-3 rounded-xl bg-[#141418] border border-[#27272F]">
                        <div className="text-[11px] text-[#9696A3]">最佳</div>
                        <input
                          value={tb.best}
                          placeholder="14s"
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
                      placeholder="备注"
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
                        const seconds = getBlockLiveElapsed(entry);
                        if (!tb.done && !seconds && !tb.rounds && !tb.best.trim()) {
                          setInvalidRow(entry.id);
                          return;
                        }
                        setInvalidRow('');
                        if (isRunning) toggleBlockRun(entry);
                        updateEntry(idx, (e) => ({
                          ...e,
                          timeBlock: {
                            ...e.timeBlock!,
                            elapsedSec: seconds,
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
                      {tb.done ? '✓ 已完成' : '标记完成'}
                    </button>
                  </div>
                );
              })()}

              {/* MODE: CARDIO */}
              {entry.mode === 'cardio' && entry.cardio && (() => {
                const c = entry.cardio;
                const ct = cardioTimers[entry.id];
                const live = cardioSeconds(entry.id, tickNow);
                const pace = calculatePace(ct?.running ? String(live / 60) : c.durationMin, c.distanceKm);
                return (
                  <div className="space-y-2.5">
                    <div className="grid grid-cols-2 gap-2">
                      <div className="p-3 rounded-xl bg-[#09090B] border border-[#22222A]">
                        <div className="flex items-center justify-between text-xs text-[#A1A1AA]">
                          <span>{ct?.running || c.durationSec != null ? '时长' : '分钟'}</span>
                          {!c.done && <button type="button" onClick={() => toggleCardioTimer(entry, idx)}
                            className="text-[#C8FF00]">{ct?.running ? '暂停' : ct?.baseSec ? '继续' : '开始计时'}</button>}
                        </div>
                        {ct?.running || c.durationSec != null ? (
                          <div className="flex items-center justify-between mt-1">
                            <span className="font-mono text-lg font-bold">{formatHMS(ct?.running ? live : c.durationSec!)}</span>
                            {!ct?.running && !c.done && <button className="text-xs text-[#B6B6BE]" onClick={() => {
                              setCardioTimers(prev => ({...prev, [entry.id]: {running:false, startedAtMs:0, baseSec:0}}));
                              updateEntry(idx, e => ({...e,cardio:{...c,durationMin:'',durationSec:undefined}}));
                            }}>手填</button>}
                          </div>
                        ) : <input
                          aria-label="有氧分钟数" inputMode="decimal" value={c.durationMin} placeholder="分钟"
                          onFocus={selectAllOnFocus} onChange={ev => {
                            const val = ev.target.value;
                            setInvalidRow('');
                            updateEntry(idx, e => ({...e,cardio:{...c, durationMin:val, done:c.done && Number(val)>0}}));
                          }}
                          className="w-full bg-transparent font-mono text-lg font-bold text-[#F4F4F5] mt-1 focus:outline-none"
                        />}
                      </div>
                      <div className="p-3 rounded-xl bg-[#09090B] border border-[#22222A]">
                        <div className="flex items-center justify-between text-[11px] text-[#9696A3]">
                          <span>km</span>
                          {pace && <span className="font-mono text-[#C8FF00]">{pace}</span>}
                        </div>
                        <input
                          inputMode="decimal"
                          value={c.distanceKm}
                          placeholder="-"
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
                      placeholder="坡度 / 速度 / 参数"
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
                      placeholder="备注"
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
                      onClick={() => {
                        if (ct?.running) return stopCardio(entry, idx, true);
                        if (!c.done && !(Number(c.durationMin) > 0 && Number.isFinite(Number(c.durationMin)))) {
                          setInvalidRow(entry.id);
                          return;
                        }
                        setInvalidRow('');
                        updateEntry(idx, e => ({...e,cardio:{...c,done:!c.done}}));
                      }}
                      className={`w-full py-3 rounded-xl text-xs font-bold transition ${
                        c.done
                          ? 'bg-[#C8FF00] text-[#09090B]'
                          : 'bg-[#1E1E26] text-[#E4E4E7] border border-[#2C2C35]'
                      }`}
                    >
                      {c.done ? '✓ 已完成' : '标记完成'}
                    </button>
                  </div>
                );
              })()}

              {/* Optional Per-Entry Note if set */}
              {entry.note !== undefined && entry.mode !== 'time_block' && entry.mode !== 'cardio' && (
                <input
                  value={entry.note}
                  placeholder="本项备注"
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
            <Plus className="w-4 h-4 text-[#A1A1AA]" /> 添加复合循环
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
        const initialTimerMode = entry.holdTimerMode ?? exRecord?.holdTimerMode ?? 'countdown';
        const initialPrepSec = entry.holdPrepSec ?? exRecord?.holdPrepSec ?? settings.prepCountdownSec;

        return (
          <HoldTimerModal
            resume={runningHold}
            onTimerChange={(startsAt, countdownSec) => {
              setRunningHold(startsAt == null ? undefined : { ...holdModal, startsAt, countdownSec });
            }}
            exerciseName={entry.exerciseName}
            setIndex={holdModal.setIdx}
            initialTargetSec={initialTargetSec}
            initialTimerMode={initialTimerMode}
            initialPrepSec={initialPrepSec}
            soundEnabled={settings.soundEnabled}
            vibrateEnabled={settings.vibrateEnabled}
            onSaveExerciseTimerPrefs={(prefs) => {
              updateEntry(holdModal.entryIdx, e => ({ ...e, ...prefs }));
            }}
            onComplete={(sec, finishedAt) => {
              setRunningHold(undefined);
              setInvalidRow('');
              updateEntry(holdModal.entryIdx, (e) => ({
                ...e,
                sets: e.sets!.map((s, i) =>
                  i === holdModal.setIdx ? { ...s, value: String(sec), done: true } : s
                )
              }));
              setHoldModal(null);
              triggerRest(entry.restSec, entry.exerciseName, setObj.id, finishedAt);
            }}
            onClose={() => { setRunningHold(undefined); setHoldModal(null); }}
          />
        );
      })()}

      {/* Pre-Start Hold Timer Config Sheet (Accessible BEFORE tapping ▶) */}
      {holdConfigIdx !== null && (() => {
        const entry = workout.entries[holdConfigIdx];
        if (!entry) return null;
        const exRecord = exercises.find((x) => x.id === entry.exerciseId);
        const currMode = entry.holdTimerMode ?? exRecord?.holdTimerMode ?? 'countdown';
        const parsedPrep = Math.max(0, Math.min(60, parseInt(holdConfigPrepInput, 10) || 0));

        const savePrefs = (nextMode: 'countdown' | 'stopwatch', nextPrepStr: string) => {
          const nextPrep = Math.max(0, Math.min(60, parseInt(nextPrepStr, 10) || 0));
          updateEntry(holdConfigIdx, e => ({ ...e, holdTimerMode: nextMode, holdPrepSec: nextPrep }));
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
                  <div className="text-sm font-bold">静态计时</div>
                  <div className="text-xs text-[#9696A3] mt-0.5">{entry.exerciseName}</div>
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
                <div className="text-xs text-[#A1A1AA] mb-1.5">计时方式</div>
                <div className="grid grid-cols-2 p-1 rounded-xl bg-[#09090B] border border-[#22222A] text-xs font-semibold">
                  <button
                    type="button"
                    onClick={() => savePrefs('countdown', holdConfigPrepInput)}
                    className={`py-2.5 rounded-lg transition ${
                      currMode === 'countdown' ? 'bg-[#C8FF00] text-[#09090B]' : 'text-[#9696A3]'
                    }`}
                  >
                    倒计时
                  </button>
                  <button
                    type="button"
                    onClick={() => savePrefs('stopwatch', holdConfigPrepInput)}
                    className={`py-2.5 rounded-lg transition ${
                      currMode === 'stopwatch' ? 'bg-[#C8FF00] text-[#09090B]' : 'text-[#9696A3]'
                    }`}
                  >
                    正计时
                  </button>
                </div>
              </div>

              <div>
                <div className="text-xs text-[#A1A1AA] mb-1.5">准备倒数</div>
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
                  <div className="text-sm font-bold">组间休息</div>
                  <div className="text-xs text-[#9696A3] mt-0.5">{entry.exerciseName}</div>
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
                替换动作
              </button>

              {(entry.sets?.length ?? entry.rounds?.length ?? 0) > 1 && (
                <button type="button" onClick={() => { handleRemoveLastSet(menuIdx); setMenuIdx(null); }}
                  className="w-full text-left px-4 py-3 rounded-xl bg-[#1C1C22] text-sm font-medium">
                  删除最后一{entry.rounds ? '轮' : '组'}
                </button>
              )}

              {(entry.mode === 'reps' || entry.mode === 'hold' || entry.mode === 'complex') && (
                <button
                  type="button"
                  onClick={() => {
                    const nextTrack = !entry.trackLoad;
                    updateEntry(menuIdx, (e) => ({ ...e, trackLoad: nextTrack }));

                    setMenuIdx(null);
                  }}
                  className="w-full text-left px-4 py-3 rounded-xl bg-[#1C1C22] hover:bg-[#24242D] text-sm font-medium"
                >
                  {entry.trackLoad ? '隐藏重量列' : '显示重量列'}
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
                  添加备注
                </button>
              )}

              {/* Switch mode */}
              <div className="p-3 rounded-xl bg-[#0E0E12] border border-[#22222A]">
                <div className="text-xs text-[#9696A3] mb-2">记录模式</div>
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
                  if (completedCount(entry) && !window.confirm('移除这个动作及其本次记录？')) return;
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
                {pickerModal.replaceIdx !== undefined ? '替换动作' : '选择动作'}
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
              <Search className="w-4 h-4 text-[#9696A3] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                value={pickerQuery}
                onChange={(e) => setPickerQuery(e.target.value)}
                placeholder="搜索或输入新动作…"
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
              {pickerQuery.trim() ? `新建「${pickerQuery.trim()}」` : '新建自定义动作'}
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
                  <span className="text-xs font-mono text-[#9696A3] shrink-0">
                    {MODE_LABELS[ex.defaultMode]}
                  </span>
                </button>
              ))}
              {sortedPickerExercises.length === 0 && (
                <div className="text-center text-xs text-[#9696A3] py-8">无匹配动作</div>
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
                本次训练
              </div>
              <h3 className="text-lg font-bold mt-0.5">{workout.routineName}</h3>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div className="rounded-xl bg-[#09090B] border border-[#22222A] p-3">
                <div className="text-xs text-[#9696A3]">训练耗时</div>
                <div className="font-mono text-lg font-bold tabular-nums mt-0.5">
                  {formatHMS(Math.max(1, Math.floor((reviewAt - workout.startedAt) / 1000)))}
                </div>
              </div>
              <div className="rounded-xl bg-[#09090B] border border-[#22222A] p-3">
                <div className="text-xs text-[#9696A3]">已完成</div>
                <div className="font-mono text-lg font-bold tabular-nums text-[#C8FF00] mt-0.5">
                  {completedSetsCount} / {totalSets}
                </div>
              </div>
            </div>

            <div>
              <label className="block text-xs text-[#A1A1AA] mb-1.5">训练备注</label>
              <textarea
                rows={2}
                value={sessionNotes}
                onChange={(e) => setSessionNotes(e.target.value)}
                placeholder="记录今日体感或状态…"
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#09090B] border border-[#27272F] text-sm text-[#F4F4F5] focus:outline-none focus:border-[#C8FF00]"
              />
            </div>

            {error && <p role="alert" className="field-error">{error}</p>}
            {workout.routineId ? (
              changes.length > 0 && (
                <div className="space-y-2">
                  <h4 className="font-semibold text-sm">更新下次计划</h4>
                  <p className="text-xs text-[#B7B7C1]">仅勾选项会更新计划。本次成绩都会保存。</p>
                  {changes.map(change => (
                    <label key={change.key} className="change-option">
                      <input type="checkbox" checked={selectedChanges.has(change.key)}
                        onChange={ev => {
                          const next = new Set(selectedChanges);
                          if (ev.target.checked) next.add(change.key);
                          else next.delete(change.key);
                          setSelectedChanges(next);
                        }} />
                      <span>
                        <strong>{change.title}</strong>
                        <span className="block text-xs text-[#C3C3CC] mt-1 leading-relaxed whitespace-pre-line">{change.detail}</span>
                      </span>
                    </label>
                  ))}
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
                    存为固定训练日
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
                disabled={saving || !completedSetsCount}
                onClick={handleConfirmFinish}
                className="py-3.5 rounded-xl bg-[#C8FF00] text-[#09090B] text-sm font-bold active:scale-95 transition"
              >
                {saving ? '正在保存…' : '保存训练'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
