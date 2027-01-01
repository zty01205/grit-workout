import React, { useState } from 'react';
import { X, Plus, Trash2 } from 'lucide-react';
import type { Exercise, ExerciseMode } from '../types';
import { uid } from '../db/database';
import { useBackHandler } from '../utils/backStack';
import { selectAllOnFocus } from '../utils/input';

interface ExerciseModalProps {
  initial?: Exercise | null;
  initialName?: string;
  forceComplex?: boolean;
  onSave: (exercise: Exercise) => void;
  onClose: () => void;
}

const SINGLE_MODES: { mode: ExerciseMode; title: string }[] = [
  { mode: 'reps', title: '次数' },
  { mode: 'hold', title: '静态' },
  { mode: 'time_block', title: '计时练习' },
  { mode: 'cardio', title: '有氧' }
];

const REST_PRESETS = [0, 60, 90, 120, 150, 180];

export const ExerciseModal: React.FC<ExerciseModalProps> = ({
  initial,
  initialName = '',
  forceComplex = false,
  onSave,
  onClose
}) => {
  const isComplexInit = forceComplex || initial?.defaultMode === 'complex';
  const [name, setName] = useState(initial?.name ?? initialName);
  const [mode, setMode] = useState<ExerciseMode>(
    isComplexInit ? 'complex' : initial?.defaultMode ?? 'reps'
  );
  const [trackLoad, setTrackLoad] = useState<boolean>(
    initial ? initial.trackLoad : mode === 'complex' ? true : false
  );
  const [restSec, setRestSec] = useState<number>(
    initial?.defaultRestSec ?? (mode === 'time_block' || mode === 'cardio' ? 0 : 90)
  );
  const [blockMin, setBlockMin] = useState<string>(
    String(Math.round((initial?.defaultBlockSec ?? 900) / 60))
  );
  const [holdTimerMode, setHoldTimerMode] = useState<'countdown' | 'stopwatch'>(
    initial?.holdTimerMode ?? 'countdown'
  );
  const [holdPrepStr, setHoldPrepStr] = useState<string>(
    initial?.holdPrepSec !== undefined ? String(initial.holdPrepSec) : '5'
  );
  const [recipe, setRecipe] = useState<string[]>(
    initial?.defaultRecipe?.length ? initial.defaultRecipe : ['Swing ×10', '翻站 ×5', '挺举 ×5']
  );

  useBackHandler(true, onClose, 40);

  const handleModeChange = (nextMode: ExerciseMode) => {
    setMode(nextMode);
    if (nextMode === 'time_block' || nextMode === 'cardio') {
      setRestSec(0);
      setTrackLoad(false);
    } else if (restSec === 0) {
      setRestSec(90);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;
    const now = Date.now();
    const cleanedRecipe =
      mode === 'complex'
        ? recipe.map((r) => r.trim()).filter(Boolean)
        : undefined;

    const ex: Exercise = {
      id: initial?.id ?? uid('ex'),
      name: trimmed,
      defaultMode: mode,
      trackLoad: mode === 'reps' || mode === 'hold' || mode === 'complex' ? trackLoad : false,
      defaultRestSec: mode === 'time_block' || mode === 'cardio' ? 0 : restSec,
      defaultBlockSec:
        mode === 'time_block'
          ? Math.max(60, (parseInt(blockMin, 10) || 15) * 60)
          : undefined,
      defaultRecipe: cleanedRecipe?.length ? cleanedRecipe : undefined,
      holdTimerMode: mode === 'hold' ? holdTimerMode : undefined,
      holdPrepSec:
        mode === 'hold'
          ? Math.max(0, Math.min(60, parseInt(holdPrepStr, 10) || 0))
          : undefined,
      createdAt: initial?.createdAt ?? now,
      lastUsedAt: initial?.lastUsedAt ?? now
    };
    onSave(ex);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-md bg-[#141418] border-t sm:border border-[#27272F] rounded-t-3xl sm:rounded-3xl p-5 space-y-4 max-h-[90vh] overflow-y-auto animate-slide-up safe-bottom"
      >
        <div className="flex items-center justify-between">
          <h3 className="text-base font-bold text-[#F4F4F5]">
            {initial ? '编辑动作' : isComplexInit ? '新建复合循环' : '新建动作'}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-[#1E1E26] flex items-center justify-center text-[#A1A1AA] hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Name */}
        <div>
          <label className="block text-xs text-[#A1A1AA] mb-1.5">
            {mode === 'complex' ? '复合循环名称' : '动作名称'}
          </label>
          <input
            autoFocus
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={mode === 'complex' ? '输入复合循环名称' : '输入动作名称'}
            className="w-full px-3.5 py-2.5 rounded-xl bg-[#09090B] border border-[#27272F] text-sm text-[#F4F4F5] focus:outline-none focus:border-[#C8FF00]"
          />
        </div>

        {/* Mode Selection */}
        {!isComplexInit && (
          <div>
            <label className="block text-xs text-[#A1A1AA] mb-1.5">记录模式</label>
            <div className="grid grid-cols-4 gap-2">
              {SINGLE_MODES.map((m) => {
                const active = mode === m.mode;
                return (
                  <button
                    key={m.mode}
                    type="button"
                    onClick={() => handleModeChange(m.mode)}
                    className={`py-2.5 px-2 rounded-xl border text-center transition ${
                      active
                        ? 'bg-[#C8FF00]/12 border-[#C8FF00] text-[#C8FF00]'
                        : 'bg-[#0E0E12] border-[#22222A] text-[#A1A1AA] hover:border-[#363642]'
                    }`}
                  >
                    <div className="text-xs font-bold">{m.title}</div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Complex Recipe Editor */}
        {mode === 'complex' && (
          <div>
            <label className="block text-xs text-[#A1A1AA] mb-1.5">每轮步骤</label>
            <div className="space-y-2">
              {recipe.map((step, idx) => (
                <div key={idx} className="flex items-center gap-2">
                  <span className="text-xs font-mono text-[#71717A] w-5 text-center">{idx + 1}</span>
                  <input
                    value={step}
                    onChange={(e) => {
                      const next = [...recipe];
                      next[idx] = e.target.value;
                      setRecipe(next);
                    }}
                    placeholder="如 Swing ×10"
                    className="flex-1 px-3 py-2 rounded-xl bg-[#09090B] border border-[#27272F] text-sm text-[#F4F4F5] focus:outline-none focus:border-[#C8FF00]"
                  />
                  {recipe.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setRecipe(recipe.filter((_, i) => i !== idx))}
                      className="p-2 rounded-lg text-[#71717A] hover:text-[#FF453A]"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              ))}
              <button
                type="button"
                onClick={() => setRecipe([...recipe, ''])}
                className="w-full py-2 rounded-xl border border-dashed border-[#2F2F3A] text-xs text-[#A1A1AA] hover:text-[#F4F4F5] flex items-center justify-center gap-1"
              >
                <Plus className="w-3.5 h-3.5" /> 添加步骤
              </button>
            </div>
          </div>
        )}

        {/* Load toggle & Rest presets for reps / hold / complex */}
        {(mode === 'reps' || mode === 'hold' || mode === 'complex') && (
          <>
            <label className="flex items-center justify-between gap-3 p-3 rounded-xl bg-[#0E0E12] border border-[#22222A] cursor-pointer">
              <div className="text-sm font-medium text-[#F4F4F5]">记录重量</div>
              <input
                type="checkbox"
                checked={trackLoad}
                onChange={(e) => setTrackLoad(e.target.checked)}
                className="w-5 h-5 accent-[#C8FF00] shrink-0"
              />
            </label>

            <div>
              <label className="block text-xs text-[#A1A1AA] mb-1.5">组间休息</label>
              <div className="grid grid-cols-6 gap-1.5">
                {REST_PRESETS.map((sec) => {
                  const active = restSec === sec;
                  return (
                    <button
                      key={sec}
                      type="button"
                      onClick={() => setRestSec(sec)}
                      className={`py-2 rounded-lg text-xs font-mono font-semibold border transition ${
                        active
                          ? 'bg-[#C8FF00] text-[#09090B] border-transparent'
                          : 'bg-[#0E0E12] text-[#A1A1AA] border-[#22222A]'
                      }`}
                    >
                      {sec === 0 ? '关' : `${sec}s`}
                    </button>
                  );
                })}
              </div>
            </div>

            {mode === 'hold' && (
              <div className="space-y-3 pt-1">
                <div>
                  <label className="block text-xs text-[#A1A1AA] mb-1.5">计时方式</label>
                  <div className="grid grid-cols-2 p-1 rounded-xl bg-[#09090B] border border-[#22222A] text-xs font-semibold">
                    <button
                      type="button"
                      onClick={() => setHoldTimerMode('countdown')}
                      className={`py-2 rounded-lg transition ${
                        holdTimerMode === 'countdown'
                          ? 'bg-[#C8FF00] text-[#09090B]'
                          : 'text-[#71717A]'
                      }`}
                    >
                      倒计时
                    </button>
                    <button
                      type="button"
                      onClick={() => setHoldTimerMode('stopwatch')}
                      className={`py-2 rounded-lg transition ${
                        holdTimerMode === 'stopwatch'
                          ? 'bg-[#C8FF00] text-[#09090B]'
                          : 'text-[#71717A]'
                      }`}
                    >
                      正计时
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-xs text-[#A1A1AA] mb-1.5">准备倒数</label>
                  <div className="flex items-center gap-1.5">
                    {[0, 3, 5, 8, 10].map((sec) => (
                      <button
                        key={sec}
                        type="button"
                        onClick={() => setHoldPrepStr(String(sec))}
                        className={`flex-1 py-2 rounded-lg text-xs font-mono font-bold border transition ${
                          holdPrepStr === String(sec)
                            ? 'bg-[#C8FF00] text-[#09090B] border-transparent'
                            : 'bg-[#0E0E12] text-[#A1A1AA] border-[#22222A]'
                        }`}
                      >
                        {sec === 0 ? '关' : `${sec}s`}
                      </button>
                    ))}
                    <input
                      inputMode="numeric"
                      value={holdPrepStr}
                      placeholder="秒"
                      onFocus={selectAllOnFocus}
                      onChange={(e) => setHoldPrepStr(e.target.value.replace(/[^\d]/g, ''))}
                      className="w-14 py-2 px-1.5 rounded-lg bg-[#09090B] border border-[#27272F] text-xs font-mono text-center text-[#F4F4F5] focus:outline-none focus:border-[#C8FF00]"
                    />
                  </div>
                </div>
              </div>
            )}
          </>
        )}

        {/* Default block duration for time_block */}
        {mode === 'time_block' && (
          <div>
            <label className="block text-xs text-[#A1A1AA] mb-1.5">默认时长</label>
            <div className="flex items-center gap-2">
              {[10, 15, 20].map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setBlockMin(String(m))}
                  className={`px-3.5 py-2 rounded-xl text-xs font-mono font-semibold border ${
                    blockMin === String(m)
                      ? 'bg-[#C8FF00] text-[#09090B] border-transparent'
                      : 'bg-[#0E0E12] text-[#A1A1AA] border-[#22222A]'
                  }`}
                >
                  {m}m
                </button>
              ))}
              <input
                inputMode="numeric"
                value={blockMin}
                onFocus={selectAllOnFocus}
                onChange={(e) => setBlockMin(e.target.value.replace(/[^\d]/g, ''))}
                className="w-20 px-3 py-2 rounded-xl bg-[#09090B] border border-[#27272F] text-sm font-mono text-center text-[#F4F4F5] focus:outline-none focus:border-[#C8FF00]"
              />
            </div>
          </div>
        )}

        <button
          type="submit"
          className="w-full py-3.5 rounded-xl bg-[#C8FF00] text-[#09090B] text-sm font-bold tracking-wide active:scale-[0.98] transition"
        >
          {initial ? '保存修改' : '确认创建'}
        </button>
      </form>
    </div>
  );
};
