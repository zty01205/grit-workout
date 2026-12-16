import React, { useState } from 'react';
import { ArrowDown, ArrowUp, Maximize2, Plus, Search, Trash2, X } from 'lucide-react';
import { db, getLastPerformance, uid } from '../db/database';
import type { Exercise, PlannedSet, Routine, RoutineItem } from '../types';
import { MODE_LABELS } from '../types';
import { useBackHandler } from '../utils/backStack';
import { selectAllOnFocus } from '../utils/input';
import { ExerciseModal } from './ExerciseModal';

interface RoutineEditorModalProps {
  initial?: Routine | null;
  exercises: Exercise[];
  onSave: (routine: Routine) => void;
  onDelete?: (id: string) => void;
  onClose: () => void;
}

interface DraftSetRow {
  id: string;
  load: string;
  value: string;
}

interface DraftItem extends Omit<RoutineItem, 'targetSets' | 'restSec' | 'blockTargetSec' | 'plannedSets'> {
  restSecStr: string;
  blockMinStr: string;
  holdPrepStr: string;
  holdTimerMode: 'countdown' | 'stopwatch';
  sets: DraftSetRow[];
}

function toDraft(it: RoutineItem, exMap: Record<string, Exercise>): DraftItem {
  const ex = exMap[it.exerciseId];
  const isSetBased = it.mode === 'reps' || it.mode === 'hold' || it.mode === 'complex';
  let sets: DraftSetRow[] = [];

  if (isSetBased) {
    if (it.plannedSets && it.plannedSets.length > 0) {
      sets = it.plannedSets.map((ps) => ({
        id: uid('ps'),
        load: ps.load ?? '',
        value: ps.value ?? ''
      }));
    } else {
      sets = Array.from({ length: Math.max(1, it.targetSets) }, () => ({
        id: uid('ps'),
        load: it.initialLoad ?? '',
        value: it.initialValue ?? ''
      }));
    }
  }

  return {
    id: it.id,
    exerciseId: it.exerciseId,
    exerciseName: it.exerciseName,
    mode: it.mode,
    trackLoad: ex ? ex.trackLoad : it.trackLoad,
    restSecStr: String(ex ? ex.defaultRestSec : it.restSec),
    blockMinStr: String(Math.round((it.blockTargetSec ?? 900) / 60)),
    holdPrepStr: ex?.holdPrepSec !== undefined ? String(ex.holdPrepSec) : '',
    holdTimerMode: ex?.holdTimerMode ?? 'countdown',
    sets,
    recipe: it.recipe,
    cue: it.cue
  };
}

function fromDraft(d: DraftItem): RoutineItem {
  const rest = Math.max(0, Math.min(600, parseInt(d.restSecStr, 10) || 0));
  const blockMin = Math.max(1, Math.min(180, parseInt(d.blockMinStr, 10) || 15));
  const isSetBased = d.mode === 'reps' || d.mode === 'hold' || d.mode === 'complex';
  const plannedSets: PlannedSet[] | undefined = isSetBased
    ? d.sets.map((s) => ({
        load: d.trackLoad ? s.load.trim() || undefined : undefined,
        value: d.mode !== 'complex' ? s.value.trim() || undefined : undefined
      }))
    : undefined;

  const firstLoad = plannedSets?.find((s) => s.load)?.load;
  const firstVal = plannedSets?.find((s) => s.value)?.value;

  return {
    id: d.id,
    exerciseId: d.exerciseId,
    exerciseName: d.exerciseName,
    mode: d.mode,
    trackLoad: d.trackLoad,
    targetSets: isSetBased ? Math.max(1, d.sets.length) : 1,
    restSec: d.mode === 'time_block' || d.mode === 'cardio' ? 0 : rest,
    plannedSets,
    initialLoad: firstLoad,
    initialValue: firstVal,
    blockTargetSec: d.mode === 'time_block' ? blockMin * 60 : undefined,
    recipe: d.recipe,
    cue: d.cue
  };
}

export const RoutineEditorModal: React.FC<RoutineEditorModalProps> = ({
  initial,
  exercises,
  onSave,
  onDelete,
  onClose
}) => {
  const exMap = Object.fromEntries(exercises.map((e) => [e.id, e]));
  const [name, setName] = useState(initial?.name ?? '');
  const [memo, setMemo] = useState(initial?.memo ?? '');
  const [memoFullScreen, setMemoFullScreen] = useState(false);
  const [items, setItems] = useState<DraftItem[]>(() =>
    (initial?.items ?? []).map((it) => toDraft(it, exMap))
  );
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerQuery, setPickerQuery] = useState('');
  const [createExOpen, setCreateExOpen] = useState<{
    initialName?: string;
    forceComplex?: boolean;
  } | null>(null);

  useBackHandler(true, onClose, 20);
  useBackHandler(
    pickerOpen,
    () => {
      setPickerOpen(false);
      setPickerQuery('');
    },
    30
  );
  useBackHandler(memoFullScreen, () => setMemoFullScreen(false), 40);

  const addExerciseItem = async (ex: Exercise) => {
    setPickerOpen(false);
    setPickerQuery('');

    const isSetBased =
      ex.defaultMode === 'reps' ||
      ex.defaultMode === 'hold' ||
      ex.defaultMode === 'complex';
    let sets: DraftSetRow[] = [];

    if (isSetBased) {
      // Auto-populate per-set draft from the most recent completed session
      const last = await getLastPerformance(ex.id, ex.defaultMode);
      if (last && (ex.defaultMode === 'reps' || ex.defaultMode === 'hold') && last.sets) {
        const done = last.sets.filter((s) => s.done);
        if (done.length > 0) {
          sets = done.map((s) => ({
            id: uid('ps'),
            load: ex.trackLoad ? s.load || '' : '',
            value: s.value || ''
          }));
        }
      } else if (last && ex.defaultMode === 'complex' && last.rounds) {
        const done = last.rounds.filter((r) => r.done);
        if (done.length > 0) {
          sets = done.map((r) => ({
            id: uid('ps'),
            load: ex.trackLoad ? r.load || '' : '',
            value: ''
          }));
        }
      }

      if (sets.length === 0) {
        sets = Array.from({ length: 3 }, () => ({
          id: uid('ps'),
          load: '',
          value: ''
        }));
      }
    }

    setItems((prev) => [
      ...prev,
      {
        id: uid('ri'),
        exerciseId: ex.id,
        exerciseName: ex.name,
        mode: ex.defaultMode,
        trackLoad: ex.trackLoad,
        restSecStr: String(ex.defaultRestSec),
        blockMinStr: String(Math.round((ex.defaultBlockSec ?? 900) / 60)),
        holdPrepStr: ex.holdPrepSec !== undefined ? String(ex.holdPrepSec) : '',
        holdTimerMode: ex.holdTimerMode ?? 'countdown',
        sets,
        recipe: ex.defaultRecipe,
        cue: ex.cue
      }
    ]);
  };

  const updateItem = (idx: number, patch: Partial<DraftItem>) => {
    setItems((prev) => prev.map((x, i) => (i === idx ? { ...x, ...patch } : x)));
  };

  const handleAddDraftSet = (idx: number) => {
    setItems((prev) =>
      prev.map((item, i) => {
        if (i !== idx) return item;
        const refLoad = [...item.sets].reverse().find((s) => s.load.trim())?.load ?? '';
        const refVal = [...item.sets].reverse().find((s) => s.value.trim())?.value ?? '';
        return {
          ...item,
          sets: [...item.sets, { id: uid('ps'), load: refLoad, value: refVal }]
        };
      })
    );
  };

  const handleDeleteDraftSet = (itemIdx: number, setIdx: number) => {
    setItems((prev) =>
      prev.map((item, i) => {
        if (i !== itemIdx || item.sets.length <= 1) return item;
        return { ...item, sets: item.sets.filter((_, si) => si !== setIdx) };
      })
    );
  };

  const handleCopyFirstToAll = (itemIdx: number) => {
    setItems((prev) =>
      prev.map((item, i) => {
        if (i !== itemIdx || item.sets.length <= 1) return item;
        const first = item.sets[0];
        return {
          ...item,
          sets: item.sets.map((s) => ({ ...s, load: first.load, value: first.value }))
        };
      })
    );
  };

  const handleMove = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= items.length) return;
    const next = [...items];
    const tmp = next[idx];
    next[idx] = next[target];
    next[target] = tmp;
    setItems(next);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    const count = await db.routines.count();

    // Persist global per-exercise settings (rest time + hold prep/mode)
    await Promise.all(
      items.map((d) => {
        const patch: Partial<Exercise> = {};
        if (d.mode === 'reps' || d.mode === 'hold' || d.mode === 'complex') {
          patch.defaultRestSec = Math.max(0, Math.min(600, parseInt(d.restSecStr, 10) || 0));
        }
        if (d.mode === 'hold') {
          patch.holdTimerMode = d.holdTimerMode;
          if (d.holdPrepStr.trim() !== '') {
            patch.holdPrepSec = Math.max(0, Math.min(60, parseInt(d.holdPrepStr, 10) || 0));
          }
        }
        return Object.keys(patch).length > 0
          ? db.exercises.update(d.exerciseId, patch)
          : Promise.resolve(0);
      })
    );

    const routine: Routine = {
      id: initial?.id ?? uid('rt'),
      name: name.trim(),
      memo: memo.trim() || undefined,
      order: initial?.order ?? count + 1,
      items: items.map(fromDraft),
      lastCompletedAt: initial?.lastCompletedAt,
      createdAt: initial?.createdAt ?? Date.now()
    };
    onSave(routine);
  };

  const filteredExercises = [...exercises]
    .filter((ex) => ex.name.toLowerCase().includes(pickerQuery.trim().toLowerCase()))
    .sort((a, b) => b.lastUsedAt - a.lastUsedAt);

  return (
    <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-md bg-[#141418] border-t sm:border border-[#2C2C35] rounded-t-3xl sm:rounded-3xl p-5 space-y-4 max-h-[92vh] overflow-y-auto animate-slide-up safe-bottom"
      >
        <div className="flex items-center justify-between">
          <h3 className="text-base font-bold">{initial ? '编辑训练日' : '新建训练日'}</h3>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-[#1E1E26] flex items-center justify-center text-[#A1A1AA]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-3">
          <div>
            <label className="block text-xs text-[#A1A1AA] mb-1">训练日名称</label>
            <input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="例：周一 · 推类 A"
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#09090B] border border-[#27272F] text-sm text-[#F4F4F5] focus:outline-none focus:border-[#C8FF00]"
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-xs text-[#A1A1AA]">
                训练日备忘（护具与热身步骤，训练页默认折叠）
              </label>
              <button
                type="button"
                onClick={() => setMemoFullScreen(true)}
                className="text-xs font-semibold text-[#C8FF00] inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#C8FF00]/10"
              >
                <Maximize2 className="w-3 h-3" /> 全屏编辑
              </button>
            </div>
            <textarea
              rows={5}
              value={memo}
              onChange={(e) => setMemo(e.target.value)}
              placeholder="例：【护具】裸腕即可&#10;【热身】开合跳60s + 手腕五步…"
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#09090B] border border-[#27272F] text-[13px] leading-relaxed text-[#E4E4E7] focus:outline-none focus:border-[#C8FF00] min-h-[120px] resize-y"
            />
          </div>
        </div>

        {/* Items list (Direct per-set planning!) */}
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[#A1A1AA]">
              训练动作（{items.length} 项）
            </span>
            <span className="text-[11px] text-[#71717A]">支持每组独立重量与次数</span>
          </div>

          {items.map((it, idx) => {
            const isRepsOrHold = it.mode === 'reps' || it.mode === 'hold';
            return (
              <div
                key={it.id}
                className="p-3 rounded-2xl bg-[#0E0E12] border border-[#22222A] space-y-2.5"
              >
                {/* Item Header */}
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0 flex items-center gap-2">
                    <span className="text-xs font-mono text-[#71717A]">{idx + 1}.</span>
                    <span className="text-sm font-bold text-[#F4F4F5] truncate">
                      {it.exerciseName}
                    </span>
                    <span className="text-[11px] font-mono px-1.5 py-0.5 rounded bg-[#1E1E26] text-[#A1A1AA] shrink-0">
                      {MODE_LABELS[it.mode]}
                    </span>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleMove(idx, -1)}
                      className="p-1 text-[#71717A] hover:text-[#F4F4F5]"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleMove(idx, 1)}
                      className="p-1 text-[#71717A] hover:text-[#F4F4F5]"
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setItems(items.filter((_, i) => i !== idx))}
                      className="p-1 text-[#71717A] hover:text-[#FF453A]"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Compact Global Timing Bar (Rest + Hold Prep/Mode) */}
                {(isRepsOrHold || it.mode === 'complex') && (
                  <div className="flex flex-wrap items-center gap-2 text-xs text-[#A1A1AA]">
                    <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#141418] border border-[#27272F]">
                      <span>休(s)</span>
                      <input
                        inputMode="numeric"
                        value={it.restSecStr}
                        placeholder="0"
                        onFocus={selectAllOnFocus}
                        onChange={(e) =>
                          updateItem(idx, { restSecStr: e.target.value.replace(/[^\d]/g, '') })
                        }
                        onBlur={() => {
                          if (!it.restSecStr.trim()) updateItem(idx, { restSecStr: '0' });
                        }}
                        className="w-10 bg-transparent font-mono font-bold text-center text-[#F4F4F5] focus:outline-none"
                      />
                    </label>

                    {it.mode === 'hold' && (
                      <>
                        <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#141418] border border-[#27272F]">
                          <span>准备(s)</span>
                          <input
                            inputMode="numeric"
                            value={it.holdPrepStr}
                            placeholder="5"
                            onFocus={selectAllOnFocus}
                            onChange={(e) =>
                              updateItem(idx, {
                                holdPrepStr: e.target.value.replace(/[^\d]/g, '')
                              })
                            }
                            className="w-9 bg-transparent font-mono font-bold text-center text-[#FF9F0A] placeholder:text-[#52525B] focus:outline-none"
                          />
                        </label>
                        <button
                          type="button"
                          onClick={() =>
                            updateItem(idx, {
                              holdTimerMode:
                                it.holdTimerMode === 'countdown' ? 'stopwatch' : 'countdown'
                            })
                          }
                          className="px-2.5 py-1.5 rounded-lg bg-[#141418] border border-[#27272F] font-semibold text-[#C8FF00]"
                        >
                          {it.holdTimerMode === 'countdown' ? '倒计时' : '正计时'}
                        </button>
                      </>
                    )}
                  </div>
                )}

                {/* Direct Per-Set Table for Reps / Hold */}
                {isRepsOrHold && (
                  <div className="space-y-1.5">
                    <div
                      className={`grid items-center gap-2 text-[11px] text-[#71717A] px-1 ${
                        it.trackLoad
                          ? 'grid-cols-[26px_1fr_1fr_32px]'
                          : 'grid-cols-[26px_1fr_32px]'
                      }`}
                    >
                      <span className="text-center">组</span>
                      {it.trackLoad && <span className="text-center">重量(kg)</span>}
                      <span className="text-center">
                        {it.mode === 'hold' ? '秒数' : '次数'}
                      </span>
                      <span />
                    </div>

                    {it.sets.map((row, sIdx) => (
                      <div
                        key={row.id}
                        className={`grid items-center gap-2 ${
                          it.trackLoad
                            ? 'grid-cols-[26px_1fr_1fr_32px]'
                            : 'grid-cols-[26px_1fr_32px]'
                        }`}
                      >
                        <span className="text-xs font-mono text-[#71717A] text-center">
                          {sIdx + 1}
                        </span>

                        {it.trackLoad && (
                          <input
                            inputMode="decimal"
                            value={row.load}
                            placeholder="kg"
                            onFocus={selectAllOnFocus}
                            onChange={(e) => {
                              const val = e.target.value;
                              updateItem(idx, {
                                sets: it.sets.map((s, si) =>
                                  si === sIdx ? { ...s, load: val } : s
                                )
                              });
                            }}
                            className="w-full py-2 px-2 rounded-lg bg-[#141418] border border-[#27272F] focus:border-[#C8FF00] focus:outline-none text-xs font-mono font-bold text-center text-[#C8FF00] placeholder:text-[#52525B]"
                          />
                        )}

                        <input
                          inputMode="decimal"
                          value={row.value}
                          placeholder={it.mode === 'hold' ? '秒' : '次'}
                          onFocus={selectAllOnFocus}
                          onChange={(e) => {
                            const val = e.target.value;
                            updateItem(idx, {
                              sets: it.sets.map((s, si) =>
                                si === sIdx ? { ...s, value: val } : s
                              )
                            });
                          }}
                          className="w-full py-2 px-2 rounded-lg bg-[#141418] border border-[#27272F] focus:border-[#C8FF00] focus:outline-none text-xs font-mono font-bold text-center text-[#F4F4F5] placeholder:text-[#52525B]"
                        />

                        <button
                          type="button"
                          disabled={it.sets.length <= 1}
                          onClick={() => handleDeleteDraftSet(idx, sIdx)}
                          className={`w-8 h-8 rounded-lg flex items-center justify-center transition ${
                            it.sets.length <= 1
                              ? 'text-[#2C2C35] cursor-not-allowed'
                              : 'text-[#71717A] hover:text-[#FF453A] hover:bg-[#FF453A]/10'
                          }`}
                          aria-label="删除此组"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}

                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => handleAddDraftSet(idx)}
                        className="flex-1 py-2 rounded-lg bg-[#1A1A21] hover:bg-[#23232D] text-xs font-semibold text-[#E4E4E7]"
                      >
                        + 加一组
                      </button>
                      {it.sets.length > 1 && (
                        <button
                          type="button"
                          onClick={() => handleCopyFirstToAll(idx)}
                          className="px-3 py-2 rounded-lg bg-[#1A1A21] hover:bg-[#23232D] text-xs text-[#A1A1AA] hover:text-[#C8FF00]"
                        >
                          全同第1组
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {/* Direct Per-Round Table for Complex */}
                {it.mode === 'complex' && (
                  <div className="space-y-1.5">
                    {it.recipe && it.recipe.length > 0 && (
                      <div className="text-xs font-mono text-[#71717A] px-1">
                        {it.recipe.join(' → ')}
                      </div>
                    )}
                    {it.sets.map((row, sIdx) => (
                      <div
                        key={row.id}
                        className={`grid items-center gap-2 ${
                          it.trackLoad ? 'grid-cols-[34px_1fr_32px]' : 'grid-cols-[1fr_32px]'
                        }`}
                      >
                        <span className="text-xs font-mono text-[#71717A]">
                          第 {sIdx + 1} 轮
                        </span>
                        {it.trackLoad && (
                          <input
                            inputMode="decimal"
                            value={row.load}
                            placeholder="重量(kg)"
                            onFocus={selectAllOnFocus}
                            onChange={(e) => {
                              const val = e.target.value;
                              updateItem(idx, {
                                sets: it.sets.map((s, si) =>
                                  si === sIdx ? { ...s, load: val } : s
                                )
                              });
                            }}
                            className="w-full py-1.5 px-2 rounded-lg bg-[#141418] border border-[#27272F] focus:border-[#C8FF00] focus:outline-none text-xs font-mono font-bold text-center text-[#C8FF00] placeholder:text-[#52525B]"
                          />
                        )}
                        <button
                          type="button"
                          disabled={it.sets.length <= 1}
                          onClick={() => handleDeleteDraftSet(idx, sIdx)}
                          className={`w-8 h-8 rounded-lg flex items-center justify-center ${
                            it.sets.length <= 1
                              ? 'text-[#2C2C35]'
                              : 'text-[#71717A] hover:text-[#FF453A]'
                          }`}
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => handleAddDraftSet(idx)}
                        className="flex-1 py-2 rounded-lg bg-[#1A1A21] hover:bg-[#23232D] text-xs font-semibold text-[#E4E4E7]"
                      >
                        + 加一轮
                      </button>
                      {it.trackLoad && it.sets.length > 1 && (
                        <button
                          type="button"
                          onClick={() => handleCopyFirstToAll(idx)}
                          className="px-3 py-2 rounded-lg bg-[#1A1A21] hover:bg-[#23232D] text-xs text-[#A1A1AA] hover:text-[#C8FF00]"
                        >
                          全同第1轮
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {/* Time Block Duration Planning */}
                {it.mode === 'time_block' && (
                  <label className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-[#141418] border border-[#27272F] text-xs text-[#A1A1AA]">
                    <span>目标时长（分钟）</span>
                    <input
                      inputMode="numeric"
                      value={it.blockMinStr}
                      onFocus={selectAllOnFocus}
                      onChange={(e) =>
                        updateItem(idx, { blockMinStr: e.target.value.replace(/[^\d]/g, '') })
                      }
                      onBlur={() => {
                        if (!it.blockMinStr.trim()) updateItem(idx, { blockMinStr: '15' });
                      }}
                      className="w-14 py-0.5 bg-transparent font-mono font-bold text-right text-[#C8FF00] focus:outline-none"
                    />
                  </label>
                )}
              </div>
            );
          })}

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setPickerOpen(true)}
              className="py-2.5 rounded-xl border border-dashed border-[#2F2F3A] text-xs font-semibold text-[#C8FF00] flex items-center justify-center gap-1"
            >
              <Plus className="w-3.5 h-3.5" /> 添加动作
            </button>
            <button
              type="button"
              onClick={() => setCreateExOpen({ forceComplex: true })}
              className="py-2.5 rounded-xl border border-dashed border-[#2F2F3A] text-xs font-semibold text-[#A1A1AA] flex items-center justify-center gap-1"
            >
              <Plus className="w-3.5 h-3.5" /> 添加复合组
            </button>
          </div>
        </div>

        <div className="flex items-center gap-2 pt-2">
          {initial && onDelete && (
            <button
              type="button"
              onClick={() => {
                if (window.confirm(`确认删除「${initial.name}」？（不影响已有历史训练记录）`)) {
                  onDelete(initial.id);
                }
              }}
              className="px-4 py-3.5 rounded-xl bg-[#FF453A]/12 text-[#FF453A] text-xs font-bold"
            >
              删除
            </button>
          )}
          <button
            type="submit"
            className="flex-1 py-3.5 rounded-xl bg-[#C8FF00] text-[#09090B] text-sm font-bold"
          >
            保存训练日
          </button>
        </div>
      </form>

      {/* Nested Exercise Picker */}
      {pickerOpen && (
        <div className="fixed inset-0 z-60 bg-black/80 flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="w-full max-w-md bg-[#141418] border-t sm:border border-[#2C2C35] rounded-t-3xl sm:rounded-3xl p-5 space-y-3 max-h-[82vh] flex flex-col safe-bottom">
            <div className="flex items-center justify-between">
              <span className="text-sm font-bold">选择动作</span>
              <button
                type="button"
                onClick={() => {
                  setPickerOpen(false);
                  setPickerQuery('');
                }}
                className="text-xs text-[#71717A]"
              >
                关闭
              </button>
            </div>
            <div className="relative">
              <Search className="w-4 h-4 text-[#71717A] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                value={pickerQuery}
                onChange={(e) => setPickerQuery(e.target.value)}
                placeholder="点此搜索，或输入新动作名…"
                className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-[#09090B] border border-[#27272F] text-sm text-[#F4F4F5] focus:outline-none focus:border-[#C8FF00]"
              />
            </div>
            <button
              type="button"
              onClick={() => {
                const q = pickerQuery.trim();
                setPickerOpen(false);
                setPickerQuery('');
                setCreateExOpen({ initialName: q });
              }}
              className="w-full py-2.5 rounded-xl bg-[#C8FF00]/12 border border-[#C8FF00]/40 text-[#C8FF00] text-xs font-bold"
            >
              + {pickerQuery.trim() ? `立即新建「${pickerQuery.trim()}」` : '新建自定义动作'}
            </button>
            <div className="flex-1 overflow-y-auto space-y-1.5 min-h-[220px]">
              {filteredExercises.map((ex) => (
                <button
                  key={ex.id}
                  type="button"
                  onClick={() => addExerciseItem(ex)}
                  className="w-full text-left px-3.5 py-3 rounded-xl bg-[#1A1A21] hover:bg-[#24242E] flex items-center justify-between"
                >
                  <span className="text-sm font-medium truncate">{ex.name}</span>
                  <span className="text-xs font-mono text-[#71717A]">
                    {MODE_LABELS[ex.defaultMode]}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {createExOpen && (
        <ExerciseModal
          initialName={createExOpen.initialName}
          forceComplex={createExOpen.forceComplex}
          onSave={async (ex) => {
            await db.exercises.put(ex);
            await addExerciseItem(ex);
            setCreateExOpen(null);
          }}
          onClose={() => setCreateExOpen(null)}
        />
      )}

      {/* Full-Screen Spacious Memo Editor */}
      {memoFullScreen && (
        <div className="fixed inset-0 z-70 bg-[#09090B] flex flex-col safe-top safe-bottom">
          <div className="px-4 py-3 border-b border-[#1E1E24] flex items-center justify-between gap-2 max-w-lg w-full mx-auto">
            <div>
              <div className="text-sm font-bold text-[#F4F4F5]">编辑训练日备忘</div>
              <div className="text-xs text-[#71717A]">{name || '未命名训练日'}</div>
            </div>
            <button
              type="button"
              onClick={() => setMemoFullScreen(false)}
              className="px-4 py-2 rounded-xl bg-[#C8FF00] text-[#09090B] text-xs font-bold"
            >
              完成
            </button>
          </div>
          <div className="flex-1 p-4 max-w-lg w-full mx-auto flex flex-col">
            <textarea
              autoFocus
              value={memo}
              onChange={(e) => setMemo(e.target.value)}
              placeholder="在这里从容编辑护具要求、热身模块步骤或注意事项…"
              className="flex-1 w-full p-4 rounded-2xl bg-[#141418] border border-[#27272F] text-sm leading-7 text-[#F4F4F5] focus:outline-none focus:border-[#C8FF00] resize-none"
            />
          </div>
        </div>
      )}
    </div>
  );
};
