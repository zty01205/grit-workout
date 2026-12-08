import React, { useState } from 'react';
import { ArrowDown, ArrowUp, Maximize2, Plus, Search, Trash2, X } from 'lucide-react';
import { db, uid } from '../db/database';
import type { Exercise, Routine, RoutineItem } from '../types';
import { MODE_LABELS } from '../types';
import { ExerciseModal } from './ExerciseModal';

interface RoutineEditorModalProps {
  initial?: Routine | null;
  exercises: Exercise[];
  onSave: (routine: Routine) => void;
  onDelete?: (id: string) => void;
  onClose: () => void;
}

export const RoutineEditorModal: React.FC<RoutineEditorModalProps> = ({
  initial,
  exercises,
  onSave,
  onDelete,
  onClose
}) => {
  const [name, setName] = useState(initial?.name ?? '');
  const [memo, setMemo] = useState(initial?.memo ?? '');
  const [memoFullScreen, setMemoFullScreen] = useState(false);
  const [items, setItems] = useState<RoutineItem[]>(initial?.items ?? []);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerQuery, setPickerQuery] = useState('');
  const [createExOpen, setCreateExOpen] = useState<{
    initialName?: string;
    forceComplex?: boolean;
  } | null>(null);

  const addExerciseItem = (ex: Exercise) => {
    setItems((prev) => [
      ...prev,
      {
        id: uid('ri'),
        exerciseId: ex.id,
        exerciseName: ex.name,
        mode: ex.defaultMode,
        trackLoad: ex.trackLoad,
        targetSets: ex.defaultMode === 'time_block' || ex.defaultMode === 'cardio' ? 1 : 3,
        restSec: ex.defaultRestSec,
        blockTargetSec: ex.defaultBlockSec,
        recipe: ex.defaultRecipe,
        cue: ex.cue
      }
    ]);
    setPickerOpen(false);
    setPickerQuery('');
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
    const routine: Routine = {
      id: initial?.id ?? uid('rt'),
      name: name.trim(),
      memo: memo.trim() || undefined,
      order: initial?.order ?? count + 1,
      items,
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
              rows={6}
              value={memo}
              onChange={(e) => setMemo(e.target.value)}
              placeholder="例：【护具】裸腕即可&#10;【热身】开合跳60s + 手腕五步…"
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#09090B] border border-[#27272F] text-[13px] leading-relaxed text-[#E4E4E7] focus:outline-none focus:border-[#C8FF00] min-h-[150px] resize-y"
            />
          </div>
        </div>

        {/* Items list */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[#A1A1AA]">
              训练动作骨架（{items.length} 项）
            </span>
          </div>

          {items.map((it, idx) => (
            <div
              key={it.id}
              className="p-3 rounded-xl bg-[#0E0E12] border border-[#22222A] space-y-2"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0 flex items-center gap-2">
                  <span className="text-xs font-mono text-[#71717A]">{idx + 1}.</span>
                  <span className="text-sm font-semibold truncate">{it.exerciseName}</span>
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

              {(it.mode === 'reps' || it.mode === 'hold' || it.mode === 'complex') && (
                <div className="flex flex-wrap items-center gap-3 text-xs text-[#A1A1AA]">
                  <label className="flex items-center gap-1.5">
                    <span>{it.mode === 'complex' ? '轮数' : '组数'}</span>
                    <input
                      type="number"
                      min={1}
                      max={20}
                      value={it.targetSets}
                      onChange={(e) => {
                        const v = Math.max(1, parseInt(e.target.value, 10) || 1);
                        setItems(items.map((x, i) => (i === idx ? { ...x, targetSets: v } : x)));
                      }}
                      className="w-12 py-1 px-1.5 rounded-lg bg-[#141418] border border-[#27272F] font-mono text-center text-[#F4F4F5]"
                    />
                  </label>
                  <label className="flex items-center gap-1.5">
                    <span>休息(s)</span>
                    <input
                      type="number"
                      min={0}
                      max={600}
                      step={15}
                      value={it.restSec}
                      onChange={(e) => {
                        const v = Math.max(0, parseInt(e.target.value, 10) || 0);
                        setItems(items.map((x, i) => (i === idx ? { ...x, restSec: v } : x)));
                      }}
                      className="w-16 py-1 px-1.5 rounded-lg bg-[#141418] border border-[#27272F] font-mono text-center text-[#F4F4F5]"
                    />
                  </label>
                  {it.trackLoad && (
                    <label className="flex items-center gap-1.5">
                      <span>初始(kg)</span>
                      <input
                        inputMode="decimal"
                        value={it.initialLoad ?? ''}
                        placeholder="如 15"
                        onChange={(e) => {
                          const v = e.target.value;
                          setItems(
                            items.map((x, i) =>
                              i === idx ? { ...x, initialLoad: v || undefined } : x
                            )
                          );
                        }}
                        className="w-16 py-1 px-1.5 rounded-lg bg-[#141418] border border-[#27272F] font-mono text-center text-[#F4F4F5] focus:outline-none focus:border-[#C8FF00]"
                      />
                    </label>
                  )}
                </div>
              )}
            </div>
          ))}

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
                autoFocus
                value={pickerQuery}
                onChange={(e) => setPickerQuery(e.target.value)}
                placeholder="搜索或输入新动作名…"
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
            <div className="flex-1 overflow-y-auto space-y-1.5 min-h-[180px]">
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
            addExerciseItem(ex);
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
