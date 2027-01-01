import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { GripVertical, Plus, Search, Trash2, X } from 'lucide-react';
import { db, uid } from '../db/database';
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
    trackLoad: it.trackLoad,
    restSecStr: String(it.restSec ?? ex?.defaultRestSec ?? 90),
    blockMinStr: String(Math.round((it.blockTargetSec ?? 900) / 60)),
    holdPrepStr: String(it.holdPrepSec ?? ex?.holdPrepSec ?? ''),
    holdTimerMode: it.holdTimerMode ?? ex?.holdTimerMode ?? 'countdown',
    sets,
    cue: it.cue,
    recipe: it.recipe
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
    cue: d.cue,
    holdPrepSec: d.holdPrepStr ? Math.min(60, Number(d.holdPrepStr)) : undefined,
    holdTimerMode: d.holdTimerMode,
    recipe: d.recipe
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
  const [items, setItems] = useState<DraftItem[]>(() =>
    (initial?.items ?? []).map((it) => toDraft(it, exMap))
  );
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerQuery, setPickerQuery] = useState('');
  const [createExOpen, setCreateExOpen] = useState<{
    initialName?: string;
    forceComplex?: boolean;
  } | null>(null);

  // Pointer drag-to-reorder state
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dragTranslateY, setDragTranslateY] = useState(0);
  const formRef = useRef<HTMLFormElement | null>(null);
  const itemRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const dragMetaRef = useRef<{
    id: string;
    pointerId: number;
    startClientY: number;
    lastClientY: number;
    startOffsetTop: number;
    startScrollTop: number;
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

  const recalcDragTranslate = useCallback(() => {
    const meta = dragMetaRef.current;
    if (!meta) return;
    const el = itemRefs.current[meta.id];
    const formEl = formRef.current;
    if (!el || !formEl) return;
    const nextY =
      meta.lastClientY -
      meta.startClientY -
      (el.offsetTop - meta.startOffsetTop) +
      (formEl.scrollTop - meta.startScrollTop);
    setDragTranslateY(nextY);
  }, []);

  const checkSwap = useCallback((clientY: number) => {
    const meta = dragMetaRef.current;
    if (!meta) return;
    const list = itemsRef.current;
    const currIdx = list.findIndex((x) => x.id === meta.id);
    if (currIdx === -1) return;

    if (currIdx < list.length - 1) {
      const nextEl = itemRefs.current[list[currIdx + 1].id];
      if (nextEl) {
        const rect = nextEl.getBoundingClientRect();
        if (clientY > rect.top + rect.height * 0.5) {
          const next = [...list];
          const tmp = next[currIdx];
          next[currIdx] = next[currIdx + 1];
          next[currIdx + 1] = tmp;
          itemsRef.current = next;
          setItems(next);
          navigator.vibrate?.(10);
          return;
        }
      }
    }

    if (currIdx > 0) {
      const prevEl = itemRefs.current[list[currIdx - 1].id];
      if (prevEl) {
        const rect = prevEl.getBoundingClientRect();
        if (clientY < rect.top + rect.height * 0.5) {
          const next = [...list];
          const tmp = next[currIdx];
          next[currIdx] = next[currIdx - 1];
          next[currIdx - 1] = tmp;
          itemsRef.current = next;
          setItems(next);
          navigator.vibrate?.(10);
        }
      }
    }
  }, []);

  // Re-sync visual transform immediately after React commits a reorder (zero flicker)
  useLayoutEffect(() => {
    if (draggingId) {
      recalcDragTranslate();
    }
  }, [items, draggingId, recalcDragTranslate]);

  useEffect(() => {
    if (!draggingId) return;

    const handlePointerMove = (e: PointerEvent) => {
      const meta = dragMetaRef.current;
      if (!meta || e.pointerId !== meta.pointerId) return;
      meta.lastClientY = e.clientY;
      checkSwap(e.clientY);
      recalcDragTranslate();
    };

    const finishDrag = (e: PointerEvent) => {
      const meta = dragMetaRef.current;
      if (!meta || e.pointerId !== meta.pointerId) return;
      dragMetaRef.current = null;
      setDraggingId(null);
      setDragTranslateY(0);
    };

    // Auto-scroll container when dragging near top/bottom edges
    let rafId = 0;
    const edgeThreshold = 56;
    const autoScrollLoop = () => {
      const meta = dragMetaRef.current;
      const formEl = formRef.current;
      if (meta && formEl) {
        const rect = formEl.getBoundingClientRect();
        let scrollDelta = 0;
        if (meta.lastClientY < rect.top + edgeThreshold && formEl.scrollTop > 0) {
          const ratio = Math.min(1, (rect.top + edgeThreshold - meta.lastClientY) / edgeThreshold);
          scrollDelta = -Math.ceil(ratio * 10);
        } else if (
          meta.lastClientY > rect.bottom - edgeThreshold &&
          formEl.scrollTop < formEl.scrollHeight - formEl.clientHeight
        ) {
          const ratio = Math.min(
            1,
            (meta.lastClientY - (rect.bottom - edgeThreshold)) / edgeThreshold
          );
          scrollDelta = Math.ceil(ratio * 10);
        }

        if (scrollDelta !== 0) {
          formEl.scrollTop += scrollDelta;
          checkSwap(meta.lastClientY);
          recalcDragTranslate();
        }
      }
      rafId = requestAnimationFrame(autoScrollLoop);
    };
    rafId = requestAnimationFrame(autoScrollLoop);

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', finishDrag);
    window.addEventListener('pointercancel', finishDrag);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', finishDrag);
      window.removeEventListener('pointercancel', finishDrag);
    };
  }, [draggingId, checkSwap, recalcDragTranslate]);

  const handleDragStart = (id: string, e: React.PointerEvent<HTMLDivElement>) => {
    if (items.length <= 1) return;
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const el = itemRefs.current[id];
    const formEl = formRef.current;
    if (!el || !formEl) return;

    // Dismiss any focused input before dragging
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }

    e.preventDefault();
    dragMetaRef.current = {
      id,
      pointerId: e.pointerId,
      startClientY: e.clientY,
      lastClientY: e.clientY,
      startOffsetTop: el.offsetTop,
      startScrollTop: formEl.scrollTop
    };
    setDragTranslateY(0);
    setDraggingId(id);
    navigator.vibrate?.(12);
  };

  const addExerciseItem = (ex: Exercise) => {
    setPickerOpen(false);
    setPickerQuery('');

    const isSetBased =
      ex.defaultMode === 'reps' ||
      ex.defaultMode === 'hold' ||
      ex.defaultMode === 'complex';
    const sets = isSetBased ? [{ id: uid('ps'), load: '', value: '' }] : [];

    const id = uid('ri');
    setItems((prev) => [
      ...prev,
      {
        id,
        exerciseId: ex.id,
        exerciseName: ex.name,
        mode: ex.defaultMode,
        trackLoad: ex.trackLoad,
        restSecStr: String(ex.defaultRestSec),
        blockMinStr: String(Math.round((ex.defaultBlockSec ?? 900) / 60)),
        holdPrepStr: ex.holdPrepSec !== undefined ? String(ex.holdPrepSec) : '',
        holdTimerMode: ex.holdTimerMode ?? 'countdown',
        sets,
        recipe: ex.defaultRecipe
      }
    ]);
    requestAnimationFrame(() => itemRefs.current[id]?.scrollIntoView({ block: 'nearest' }));
  };

  const updateItem = (idx: number, patch: Partial<DraftItem>) => {
    setItems((prev) => prev.map((x, i) => (i === idx ? { ...x, ...patch } : x)));
  };

  const handleAddDraftSet = (idx: number) => {
    setItems((prev) =>
      prev.map((item, i) => {
        if (i !== idx) return item;
        const previous = item.sets.at(-1)!;
        return { ...item, sets: [...item.sets, { ...previous, id: uid('ps') }] };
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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !items.length) return;
    const count = await db.routines.count();

    const routine: Routine = {
      ...initial,
      id: initial?.id ?? uid('rt'),
      name: name.trim(),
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
        ref={formRef}
        onSubmit={handleSubmit}
        className={`w-full max-w-md bg-[#141418] border-t sm:border border-[#2C2C35] rounded-t-3xl sm:rounded-3xl p-5 space-y-4 max-h-[92vh] overflow-y-auto animate-slide-up safe-bottom ${
          draggingId ? 'select-none' : ''
        }`}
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

        <div>
          <label className="block text-xs text-[#A1A1AA] mb-1">训练日名称</label>
          <input
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="输入训练日名称"
            className="w-full px-3.5 py-2.5 rounded-xl bg-[#09090B] border border-[#27272F] text-sm text-[#F4F4F5] focus:outline-none focus:border-[#C8FF00]"
          />
        </div>

        {/* Items list */}
        <div className="space-y-3 relative">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[#A1A1AA]">训练动作</span>
          </div>

          {items.map((it, idx) => {
            const isRepsOrHold = it.mode === 'reps' || it.mode === 'hold';
            const isDragging = draggingId === it.id;

            return (
              <div
                key={it.id}
                ref={(el) => {
                  itemRefs.current[it.id] = el;
                }}
                style={
                  isDragging
                    ? { transform: `translate3d(0, ${dragTranslateY}px, 0) scale(1.015)` }
                    : undefined
                }
                className={`plan-card p-3 rounded-2xl border space-y-2.5 ${
                  isDragging
                    ? 'relative z-20 bg-[#18181F] border-[#C8FF00]/70 shadow-2xl shadow-black/70'
                    : draggingId
                    ? 'bg-[#0E0E12] border-[#22222A] opacity-80 transition-opacity'
                    : 'bg-[#0E0E12] border-[#22222A]'
                }`}
              >
                {/* Item Header — drag handle on the left/title area */}
                <div className="flex items-center justify-between gap-2">
                  <div
                    onPointerDown={(e) => handleDragStart(it.id, e)}
                    className={`min-w-0 flex-1 flex items-center gap-1.5 py-0.5 select-none ${
                      items.length > 1
                        ? 'touch-none cursor-grab active:cursor-grabbing'
                        : ''
                    }`}
                  >
                    {items.length > 1 && (
                      <GripVertical
                        className={`w-4 h-4 shrink-0 transition-colors ${
                          isDragging ? 'text-[#C8FF00]' : 'text-[#52525B]'
                        }`}
                      />
                    )}
                    <span className="text-xs font-mono text-[#9898A4]">{idx + 1}.</span>
                    <span className="text-sm font-bold text-[#F4F4F5] truncate">
                      {it.exerciseName}
                    </span>
                    <span className="text-[11px] font-mono px-1.5 py-0.5 rounded bg-[#1E1E26] text-[#A1A1AA] shrink-0">
                      {MODE_LABELS[it.mode]}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setItems(items.filter((_, i) => i !== idx))}
                    className="p-1.5 text-[#9898A4] hover:text-[#FF453A] shrink-0"
                    aria-label="删除动作"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>

                {/* Compact Timing Bar (Rest + Hold Prep/Mode) */}
                {(isRepsOrHold || it.mode === 'complex') && (
                  <div className="flex flex-wrap items-center gap-2 text-xs text-[#A1A1AA]">
                    <label className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#141418] border border-[#27272F]">
                      <span>休息</span>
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
                      <span className="text-[#9898A4] font-mono">s</span>
                    </label>

                    {it.mode === 'hold' && (
                      <>
                        <label className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#141418] border border-[#27272F]">
                          <span>准备</span>
                          <input
                            inputMode="numeric"
                            value={it.holdPrepStr}
                            placeholder="默认"
                            onFocus={selectAllOnFocus}
                            onChange={(e) =>
                              updateItem(idx, {
                                holdPrepStr: e.target.value.replace(/[^\d]/g, '')
                              })
                            }
                            className="w-8 bg-transparent font-mono font-bold text-center text-[#FF9F0A] placeholder:text-[#52525B] focus:outline-none"
                          />
                          <span className="text-[#9898A4] font-mono">s</span>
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

                {/* Per-Set Table for Reps / Hold */}
                {isRepsOrHold && (
                  <div className="space-y-1.5">
                    <div
                      className={`grid items-center gap-2 text-xs text-[#ABAAB5] ${
                        it.trackLoad
                          ? 'grid-cols-[26px_1fr_1fr_32px]'
                          : 'grid-cols-[26px_1fr_32px]'
                      }`}
                    >
                      <span className="text-center">组</span>
                      {it.trackLoad && <span className="text-center">重量 kg</span>}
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
                        <span className="text-xs font-mono text-[#9898A4] text-center">
                          {sIdx + 1}
                        </span>

                        {it.trackLoad && (
                          <input
                            inputMode="decimal"
                            aria-label={`第 ${sIdx+1} 组重量`}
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
                          aria-label={`第 ${sIdx+1} 组${it.mode === 'hold' ? '秒数' : '次数'}`}
                          pattern="[0-9]*[1-9][0-9]*"
                          title="填写正整数或留空"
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
                              : 'text-[#9898A4] hover:text-[#FF453A] hover:bg-[#FF453A]/10'
                          }`}
                          aria-label="删除此组"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}

                    <div className="pt-1">
                      <button
                        type="button"
                        onClick={() => handleAddDraftSet(idx)}
                        className="w-full py-2 rounded-lg bg-[#1A1A21] hover:bg-[#23232D] text-xs font-semibold text-[#E4E4E7]"
                      >
                        ＋ 添加一组
                      </button>
                    </div>
                  </div>
                )}

                {/* Per-Round Table for Complex */}
                {it.mode === 'complex' && (
                  <div className="space-y-1.5">
                    {it.recipe && it.recipe.length > 0 && (
                      <div className="text-xs font-mono text-[#9898A4] px-1">
                        {it.recipe.join(' → ')}
                      </div>
                    )}
                    {it.sets.map((row, sIdx) => (
                      <div
                        key={row.id}
                        className={`grid items-center gap-2 ${
                          it.trackLoad ? 'grid-cols-[44px_1fr_32px]' : 'grid-cols-[1fr_32px]'
                        }`}
                      >
                        <span className="text-xs font-mono text-[#9898A4]">
                          {sIdx + 1} 轮
                        </span>
                        {it.trackLoad && (
                          <input
                            inputMode="decimal"
                            aria-label={`第 ${sIdx+1} 组重量`}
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
                              : 'text-[#9898A4] hover:text-[#FF453A]'
                          }`}
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                    <div className="pt-1">
                      <button
                        type="button"
                        onClick={() => handleAddDraftSet(idx)}
                        className="w-full py-2 rounded-lg bg-[#1A1A21] hover:bg-[#23232D] text-xs font-semibold text-[#E4E4E7]"
                      >
                        ＋ 添加一轮
                      </button>
                    </div>
                  </div>
                )}

                {/* Time Block Duration Planning */}
                {it.mode === 'time_block' && (
                  <label className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-[#141418] border border-[#27272F] text-xs text-[#A1A1AA]">
                    <span>目标时长</span>
                    <span className="inline-flex items-center gap-1">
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
                      <span className="text-[#9898A4]">分钟</span>
                    </span>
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
              <Plus className="w-3.5 h-3.5" /> 添加复合循环
            </button>
          </div>
        </div>

        <div className="flex items-center gap-2 pt-2">
          {initial && onDelete && (
            <button
              type="button"
              onClick={() => {
                if (window.confirm(`确认删除「${initial.name}」？`)) {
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
            disabled={!name.trim() || !items.length}
            className="disabled:opacity-40 flex-1 py-3.5 rounded-xl bg-[#C8FF00] text-[#09090B] text-sm font-bold"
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
                className="text-xs text-[#9898A4]"
              >
                关闭
              </button>
            </div>
            <div className="relative">
              <Search className="w-4 h-4 text-[#9898A4] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                value={pickerQuery}
                onChange={(e) => setPickerQuery(e.target.value)}
                placeholder="搜索或输入新动作…"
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
              + {pickerQuery.trim() ? `新建「${pickerQuery.trim()}」` : '新建自定义动作'}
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
                  <span className="text-xs font-mono text-[#9898A4]">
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
    </div>
  );
};
