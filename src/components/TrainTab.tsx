import React, { useEffect, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Pencil,
  Play,
  Plus,
  Sparkles,
  X,
  Zap
} from 'lucide-react';
import { db, getLastPerformance } from '../db/database';
import { loadPersonalSchedulePreset } from '../db/presets';
import type { Exercise, PlannedSet, Routine, RoutineItem } from '../types';
import { formatLoadDisplay } from '../utils/export';
import { getNormalizedPlannedSets } from '../utils/workoutBuilder';
import { useBackHandler } from '../utils/backStack';
import { RoutineEditorModal } from './RoutineEditorModal';

interface GroupedPreviewRun {
  load: string;
  val: string;
  count: number;
}

function groupPlannedRuns(
  item: RoutineItem,
  fallbackSets?: PlannedSet[]
): GroupedPreviewRun[] {
  const plan = getNormalizedPlannedSets(item);
  const runs: GroupedPreviewRun[] = [];
  for (let i = 0; i < plan.length; i++) {
    const fb = fallbackSets?.[i] ?? fallbackSets?.[fallbackSets.length - 1];
    const load = item.trackLoad
      ? formatLoadDisplay(plan[i].load || fb?.load)
      : '';
    const val = item.mode !== 'complex' ? plan[i].value || fb?.value || '' : '';
    const prev = runs[runs.length - 1];
    if (prev && prev.load === load && prev.val === val) {
      prev.count += 1;
    } else {
      runs.push({ load, val, count: 1 });
    }
  }
  return runs;
}

interface TrainTabProps {
  routines: Routine[];
  exercises: Exercise[];
  onStartRoutine: (routine: Routine) => void;
  onStartBlank: () => void;
}

function formatLastAgo(ts?: number): string {
  if (!ts) return '尚未练过';
  const days = Math.floor((Date.now() - ts) / 86400000);
  if (days === 0) return '今天练过';
  if (days === 1) return '昨天练过';
  return `${days} 天前`;
}

export const TrainTab: React.FC<TrainTabProps> = ({
  routines,
  exercises,
  onStartRoutine,
  onStartBlank
}) => {
  const [previewRoutineId, setPreviewRoutineId] = useState<string | null>(null);
  const [previewMemoExpanded, setPreviewMemoExpanded] = useState(false);
  const [previewFallbackMap, setPreviewFallbackMap] = useState<
    Record<string, PlannedSet[]>
  >({});
  const [editingRoutine, setEditingRoutine] = useState<Routine | null | 'new'>(null);
  const [loadingPreset, setLoadingPreset] = useState(false);

  const previewRoutine = previewRoutineId
    ? routines.find((r) => r.id === previewRoutineId) ?? null
    : null;

  useBackHandler(!!previewRoutine, () => setPreviewRoutineId(null), 10);

  useEffect(() => {
    let cancelled = false;
    if (!previewRoutine) {
      setPreviewFallbackMap({});
      return;
    }
    (async () => {
      const entries = await Promise.all(
        previewRoutine.items.map(async (item) => {
          const plan = getNormalizedPlannedSets(item);
          const anyMissing = plan.some(
            (p) =>
              (item.trackLoad && !p.load) ||
              ((item.mode === 'reps' || item.mode === 'hold') && !p.value)
          );
          if (!anyMissing) return [item.id, []] as const;

          const last = await getLastPerformance(item.exerciseId, item.mode);
          if (last?.sets?.length) {
            const done = last.sets.filter((s) => s.done);
            if (done.length > 0) {
              return [
                item.id,
                done.map((s) => ({ load: s.load || undefined, value: s.value || undefined }))
              ] as const;
            }
          }
          if (last?.rounds?.length) {
            const done = last.rounds.filter((r) => r.done);
            if (done.length > 0) {
              return [
                item.id,
                done.map((r) => ({ load: r.load || undefined }))
              ] as const;
            }
          }
          return [item.id, []] as const;
        })
      );
      if (!cancelled) {
        setPreviewFallbackMap(Object.fromEntries(entries));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [previewRoutine]);

  const handleLoadPreset = async () => {
    setLoadingPreset(true);
    try {
      await loadPersonalSchedulePreset();
    } finally {
      setLoadingPreset(false);
    }
  };

  return (
    <div className="px-4 pt-3 pb-28 max-w-lg mx-auto space-y-5 safe-top">
      {/* Header */}
      <div className="flex items-end justify-between gap-2">
        <div>
          <div className="inline-flex items-center gap-1.5 text-xs font-mono font-bold tracking-widest text-[#C8FF00]">
            <Zap className="w-3.5 h-3.5 fill-current" /> GRIT
          </div>
          <h1 className="text-2xl font-bold tracking-tight mt-0.5">开始训练</h1>
        </div>
        <button
          type="button"
          onClick={() => setEditingRoutine('new')}
          className="px-3.5 py-2 rounded-xl bg-[#141418] border border-[#27272F] hover:border-[#3F3F4B] text-xs font-semibold text-[#E4E4E7] inline-flex items-center gap-1 active:scale-95 transition"
        >
          <Plus className="w-3.5 h-3.5" /> 新建训练日
        </button>
      </div>

      {/* Empty State with One-Tap Real Schedule Loader */}
      {routines.length === 0 ? (
        <div className="rounded-3xl bg-[#141418] border border-[#22222A] p-6 space-y-4 text-center">
          <div className="w-12 h-12 rounded-2xl bg-[#C8FF00]/12 border border-[#C8FF00]/35 flex items-center justify-center mx-auto text-[#C8FF00]">
            <Sparkles className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-base font-bold">还没有固定训练日</h2>
            <p className="text-xs text-[#71717A] mt-1 leading-relaxed">
              可以一键载入你刚才定制的周一～周六真实课表（含热身备忘、护具提示、俄挺/前水平/引体/壶铃/自由倒立），也可以从零自己建。
            </p>
          </div>
          <div className="space-y-2.5 pt-1">
            <button
              type="button"
              disabled={loadingPreset}
              onClick={handleLoadPreset}
              className="w-full py-3.5 rounded-xl bg-[#C8FF00] text-[#09090B] text-sm font-bold active:scale-[0.98] transition"
            >
              {loadingPreset ? '正在载入…' : '一键载入我的周一～周六课表'}
            </button>
            <button
              type="button"
              onClick={() => setEditingRoutine('new')}
              className="w-full py-3 rounded-xl bg-[#1E1E26] text-xs font-semibold text-[#E4E4E7]"
            >
              自己新建第一个训练日
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          {routines.map((rt) => {
            const preview = rt.items.map((i) => i.exerciseName).join(' · ');
            return (
              <button
                key={rt.id}
                type="button"
                onClick={() => {
                  setPreviewMemoExpanded(false);
                  setPreviewRoutineId(rt.id);
                }}
                className="w-full text-left rounded-2xl bg-[#141418] border border-[#22222A] hover:border-[#3A3A46] active:scale-[0.985] p-4 transition"
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <h2 className="text-[15px] font-bold text-[#F4F4F5] truncate">{rt.name}</h2>
                    {preview && (
                      <p className="text-xs text-[#A1A1AA] mt-1 truncate">{preview}</p>
                    )}
                    <div className="flex items-center gap-2.5 mt-2.5 text-xs font-mono text-[#71717A]">
                      <span>{rt.items.length} 项</span>
                      <span>·</span>
                      <span>{formatLastAgo(rt.lastCompletedAt)}</span>
                    </div>
                  </div>

                  <ChevronRight className="w-5 h-5 text-[#52525B] shrink-0" />
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* Blank Workout Quick Entry */}
      <button
        type="button"
        onClick={onStartBlank}
        className="w-full py-4 rounded-2xl border border-dashed border-[#2F2F3A] bg-[#0E0E12] hover:border-[#52525B] text-xs font-semibold text-[#A1A1AA] hover:text-[#F4F4F5] flex items-center justify-center gap-2 active:scale-[0.99] transition"
      >
        <Plus className="w-4 h-4 text-[#C8FF00]" />
        空白开练（临时跑步 / 爬坡 / 倒立 / 随心练）
      </button>

      {/* Routine Detail Preview Sheet */}
      {previewRoutine && (
        <div
          onClick={() => setPreviewRoutineId(null)}
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-[#141418] border-t sm:border border-[#2C2C35] rounded-t-3xl sm:rounded-3xl p-5 flex flex-col max-h-[88vh] animate-slide-up safe-bottom"
          >
            {/* Header */}
            <div className="flex items-start justify-between gap-3 pb-3.5 border-b border-[#1E1E24] shrink-0">
              <div className="min-w-0">
                <h3 className="text-lg font-bold text-[#F4F4F5] truncate">
                  {previewRoutine.name}
                </h3>
                <div className="text-xs font-mono text-[#71717A] mt-0.5">
                  {previewRoutine.items.length} 项 · {formatLastAgo(previewRoutine.lastCompletedAt)}
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setEditingRoutine(previewRoutine)}
                  className="px-3 py-1.5 rounded-xl bg-[#1E1E26] hover:bg-[#272732] border border-[#2C2C35] text-xs font-semibold text-[#E4E4E7] inline-flex items-center gap-1"
                >
                  <Pencil className="w-3.5 h-3.5" /> 编辑
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewRoutineId(null)}
                  className="w-8 h-8 rounded-full bg-[#1E1E26] flex items-center justify-center text-[#A1A1AA]"
                  aria-label="关闭"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Scrollable Body */}
            <div className="flex-1 overflow-y-auto py-3.5 space-y-3">
              {/* Memo Preview (Equipment & Warmup) */}
              {previewRoutine.memo && (
                <div className="rounded-2xl bg-[#0E0E12] border border-[#22222A] overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setPreviewMemoExpanded((v) => !v)}
                    className="w-full px-3.5 py-2.5 flex items-center justify-between text-xs text-left"
                  >
                    <span className="font-semibold text-[#E4E4E7] flex items-center gap-2">
                      <span className="w-2 h-2 rounded-full bg-[#FF9F0A]" />
                      护具与热身备忘
                    </span>
                    <span className="text-[#71717A] inline-flex items-center gap-1">
                      {previewMemoExpanded ? (
                        <>
                          收起 <ChevronUp className="w-3.5 h-3.5" />
                        </>
                      ) : (
                        <>
                          展开全文 <ChevronDown className="w-3.5 h-3.5" />
                        </>
                      )}
                    </span>
                  </button>
                  <div
                    className={`px-3.5 pb-3 pt-1 text-xs text-[#A1A1AA] whitespace-pre-line leading-6 border-t border-[#1E1E24] ${
                      previewMemoExpanded ? '' : 'line-clamp-2'
                    }`}
                  >
                    {previewRoutine.memo}
                  </div>
                </div>
              )}

              {/* Exercises Checklist Preview */}
              <div className="space-y-2">
                {previewRoutine.items.map((item, idx) => {
                  const runs =
                    item.mode === 'reps' || item.mode === 'hold' || item.mode === 'complex'
                      ? groupPlannedRuns(item, previewFallbackMap[item.id])
                      : [];
                  const isMultiSegment = runs.length > 1;

                  return (
                    <div
                      key={item.id}
                      className="px-3.5 py-3 rounded-2xl bg-[#0E0E12] border border-[#1E1E24] space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-3">
                        <div className="min-w-0 flex-1 flex items-center gap-2">
                          <span className="text-xs font-mono text-[#71717A]">{idx + 1}.</span>
                          <span className="text-sm font-semibold text-[#F4F4F5] truncate">
                            {item.exerciseName}
                          </span>
                        </div>

                        {!isMultiSegment && (
                          <div className="text-right text-xs font-mono text-[#A1A1AA] shrink-0 tabular-nums">
                            {item.mode === 'time_block' ? (
                              <span>{Math.round((item.blockTargetSec || 900) / 60)}m</span>
                            ) : item.mode === 'cardio' ? (
                              <span>有氧</span>
                            ) : item.mode === 'complex' ? (
                              <span>
                                {runs[0]?.load && (
                                  <>
                                    <span className="text-[#C8FF00] font-semibold">
                                      {runs[0].load}
                                    </span>
                                    <span className="text-[#52525B]"> · </span>
                                  </>
                                )}
                                {item.targetSets} 轮
                              </span>
                            ) : (
                              <span>
                                {runs[0]?.load && (
                                  <>
                                    <span className="text-[#C8FF00] font-semibold">
                                      {runs[0].load}
                                    </span>
                                    <span className="text-[#52525B]"> · </span>
                                  </>
                                )}
                                {runs[0]?.val
                                  ? `${item.targetSets} × ${runs[0].val}${item.mode === 'hold' ? 's' : ''}`
                                  : `${item.targetSets} 组`}
                              </span>
                            )}
                          </div>
                        )}
                      </div>

                      {item.recipe && item.recipe.length > 0 && (
                        <div className="text-xs font-mono text-[#71717A] pl-5 truncate">
                          {item.recipe.join(' → ')}
                        </div>
                      )}

                      {isMultiSegment && (
                        <div className="pl-5 flex flex-wrap items-center gap-1.5 text-xs font-mono text-[#A1A1AA] tabular-nums">
                          {runs.map((r, rIdx) => (
                            <React.Fragment key={rIdx}>
                              <span>
                                {r.load && (
                                  <>
                                    <span className="text-[#C8FF00] font-semibold">{r.load}</span>
                                    <span className="text-[#52525B]">·</span>
                                  </>
                                )}
                                {item.mode === 'complex'
                                  ? `${r.count}轮`
                                  : r.val
                                  ? `${r.count}×${r.val}${item.mode === 'hold' ? 's' : ''}`
                                  : `${r.count}组`}
                              </span>
                              {rIdx < runs.length - 1 && (
                                <span className="text-[#52525B]">+</span>
                              )}
                            </React.Fragment>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Big Bottom Start CTA */}
            <div className="pt-3 border-t border-[#1E1E24] shrink-0">
              <button
                type="button"
                onClick={() => {
                  const target = previewRoutine;
                  setPreviewRoutineId(null);
                  onStartRoutine(target);
                }}
                className="w-full py-4 rounded-2xl bg-[#C8FF00] text-[#09090B] text-base font-bold tracking-wide inline-flex items-center justify-center gap-2 active:scale-[0.98] transition"
              >
                <Play className="w-4 h-4 fill-current" /> 开始训练
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Routine Editor Modal */}
      {editingRoutine && (
        <RoutineEditorModal
          initial={editingRoutine === 'new' ? null : editingRoutine}
          exercises={exercises}
          onSave={async (r) => {
            await db.routines.put(r);
            setEditingRoutine(null);
          }}
          onDelete={async (id) => {
            await db.routines.delete(id);
            setEditingRoutine(null);
            if (previewRoutineId === id) setPreviewRoutineId(null);
          }}
          onClose={() => setEditingRoutine(null)}
        />
      )}
    </div>
  );
};
