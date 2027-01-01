import React, { useState } from 'react';
import {
  ChevronRight,
  Pencil,
  Play,
  Plus,
  Sparkles,
  X,
  Zap
} from 'lucide-react';
import { db } from '../db/database';
import { loadPersonalSchedulePreset } from '../db/presets';
import type { ActiveWorkoutState, Exercise, Routine, RoutineItem } from '../types';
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
  item: RoutineItem
): GroupedPreviewRun[] {
  const plan = getNormalizedPlannedSets(item);
  const runs: GroupedPreviewRun[] = [];
  for (let i = 0; i < plan.length; i++) {
    const load = item.trackLoad
      ? formatLoadDisplay(plan[i].load)
      : '';
    const val = item.mode !== 'complex' ? plan[i].value || '' : '';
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
  activeWorkout: ActiveWorkoutState | null;
  routines: Routine[];
  exercises: Exercise[];
  onStartRoutine: (routine: Routine) => void;
  onStartBlank: () => void;
}

function formatLastAgo(ts?: number): string {
  if (!ts) return '尚未练过';
  const day = (d: Date) => Date.UTC(d.getFullYear(),d.getMonth(),d.getDate());
  const days = (day(new Date()) - day(new Date(ts))) / 86400000;
  if (days === 0) return '今天练过';
  if (days === 1) return '昨天练过';
  return `${days} 天前`;
}

export const TrainTab: React.FC<TrainTabProps> = ({
  activeWorkout,
  routines,
  exercises,
  onStartRoutine,
  onStartBlank
}) => {
  const [previewRoutineId, setPreviewRoutineId] = useState<string | null>(null);
  const [editingRoutine, setEditingRoutine] = useState<Routine | null | 'new'>(null);
  const [loadingPreset, setLoadingPreset] = useState(false);

  const previewRoutine = previewRoutineId
    ? routines.find((r) => r.id === previewRoutineId) ?? null
    : null;

  useBackHandler(!!previewRoutine, () => setPreviewRoutineId(null), 10);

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
      <header className="pt-2">
        <div className="flex items-center gap-1.5 text-xs font-mono font-bold tracking-[.16em] text-[#C8FF00]">
          <Zap size={15} fill="currentColor" /> GRIT
        </div>
        <h1 className="mt-2 text-[28px] font-bold tracking-tight">{activeWorkout ? '训练计划' : '开始训练'}</h1>
      </header>
      {!activeWorkout && <button type="button" onClick={onStartBlank} className="quick-start">
        <Play size={17} fill="currentColor" /> 自由开练
      </button>}
      <div className="flex items-center justify-between pt-2">
        <h2 className="font-semibold text-base">我的训练日</h2>
        <button type="button" onClick={() => setEditingRoutine('new')}
          className="flex items-center gap-1 py-2 text-[13px] font-medium text-[#D4D4DD]">
          <Plus size={16} /> 新建训练日
        </button>
      </div>
      {routines.length === 0 ? (
        <div className="rounded-2xl bg-[#16161B] px-5 py-6">
          <div className="flex items-center gap-2 text-base font-semibold"><Sparkles size={18} className="text-[#C8FF00]" />试试预设课表</div>
          <p className="text-sm text-[#ABABB7] mt-2 leading-relaxed">5 个训练日，包含倒立、徒手力量和壶铃训练。载入后可以自由调整。</p>
          <button type="button" disabled={loadingPreset} onClick={handleLoadPreset}
            className="mt-5 w-full py-3 rounded-xl bg-[#282830] text-sm font-semibold">
            {loadingPreset ? '正在载入…' : '载入预设课表'}
          </button>
        </div>
      ) : (
        <div className="routine-list">
          {routines.map(rt => {
            const sets = rt.items.reduce((n, item) => n + (item.plannedSets?.length || item.targetSets), 0);
            return <button key={rt.id} type="button" onClick={() => setPreviewRoutineId(rt.id)}>
              <span className="min-w-0 flex-1">
                <strong className="block text-[16px] truncate">{rt.name}</strong>
                <span className="block text-[13px] text-[#AEAEBB] mt-1">
                  {rt.items.length} 个动作 · {sets} 组
                </span>
              </span>
              <span className="text-xs text-[#A0A0AD]">{formatLastAgo(rt.lastCompletedAt)}</span>
              <ChevronRight size={17} className="text-[#83838C]" />
            </button>;
          })}
        </div>
      )}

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
                {activeWorkout?.routineId !== previewRoutine.id && <button
                  type="button"
                  onClick={() => setEditingRoutine(previewRoutine)}
                  className="px-3 py-1.5 rounded-xl bg-[#1E1E26] hover:bg-[#272732] border border-[#2C2C35] text-xs font-semibold text-[#E4E4E7] inline-flex items-center gap-1"
                >
                  <Pencil className="w-3.5 h-3.5" /> 编辑
                </button>}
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
              {/* Exercises Checklist Preview */}
              <div className="space-y-2">
                {previewRoutine.items.map((item, idx) => {
                  const runs =
                    item.mode === 'reps' || item.mode === 'hold' || item.mode === 'complex'
                      ? groupPlannedRuns(item)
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
                <Play className="w-4 h-4 fill-current" /> {activeWorkout ? '返回进行中的训练' : '开始训练'}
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
