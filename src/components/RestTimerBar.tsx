import React, { useEffect, useRef, useState } from 'react';
import { formatMS } from '../utils/export';
import { playCompleteBeep, playTickBeep } from '../utils/audio';

interface RestTimerBarProps {
  label: string;
  targetEndMs: number;
  totalSec: number;
  soundEnabled: boolean;
  vibrateEnabled: boolean;
  onAdjust: (deltaSec: number) => void;
  onDismiss: () => void;
}

export const RestTimerBar: React.FC<RestTimerBarProps> = ({
  label,
  targetEndMs,
  totalSec,
  soundEnabled,
  vibrateEnabled,
  onAdjust,
  onDismiss
}) => {
  const [remainSec, setRemainSec] = useState<number>(() =>
    Math.max(0, Math.ceil((targetEndMs - Date.now()) / 1000))
  );
  const completedRef = useRef<boolean>(false);
  const lastBeepRef = useRef<number>(-1);
  const onDismissRef = useRef(onDismiss);
  onDismissRef.current = onDismiss;

  useEffect(() => {
    completedRef.current = false;
    lastBeepRef.current = -1;
    let dismissTimer: number | undefined;

    const tick = () => {
      const rem = Math.max(0, Math.ceil((targetEndMs - Date.now()) / 1000));
      setRemainSec(rem);
      if (rem > 0 && rem <= 3 && rem !== lastBeepRef.current) {
        lastBeepRef.current = rem;
        playTickBeep(soundEnabled);
      }
      if (rem === 0 && !completedRef.current) {
        completedRef.current = true;
        playCompleteBeep(soundEnabled, vibrateEnabled);
        dismissTimer = window.setTimeout(() => {
          onDismissRef.current();
        }, 1800);
      }
    };
    tick();
    const id = window.setInterval(tick, 200);
    return () => {
      window.clearInterval(id);
      if (dismissTimer !== undefined) window.clearTimeout(dismissTimer);
    };
  }, [targetEndMs, soundEnabled, vibrateEnabled]);

  const pct = totalSec > 0 ? Math.max(0, Math.min(100, (remainSec / totalSec) * 100)) : 0;

  return (
    <div className="fixed bottom-0 inset-x-0 z-40 px-3 pb-3 safe-bottom pointer-events-none">
      <div className="max-w-lg mx-auto pointer-events-auto rounded-2xl bg-[#141418]/98 backdrop-blur-md border border-[#C8FF00]/45 p-3.5 shadow-2xl animate-slide-up">
        <div className="flex items-center justify-between gap-2 mb-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-2 h-2 rounded-full bg-[#C8FF00] animate-pulse shrink-0" />
            <span className="text-xs text-[#A1A1AA] truncate">
              组间休息 · <span className="text-[#F4F4F5] font-medium">{label}</span>
            </span>
          </div>
          <span className="font-mono text-2xl font-bold tabular-nums text-[#C8FF00] tracking-tight shrink-0">
            {remainSec === 0 ? 'GO!' : formatMS(remainSec)}
          </span>
        </div>

        <div className="w-full h-1.5 rounded-full bg-[#22222A] overflow-hidden mb-3">
          <div
            className="h-full bg-[#C8FF00] transition-all duration-300"
            style={{ width: `${pct}%` }}
          />
        </div>

        <div className="grid grid-cols-3 gap-2 text-xs font-mono">
          <button
            type="button"
            onClick={() => onAdjust(-15)}
            className="py-2 rounded-xl bg-[#1E1E26] hover:bg-[#272732] text-[#E4E4E7] border border-[#2B2B35] font-semibold active:scale-95 transition"
          >
            -15s
          </button>
          <button
            type="button"
            onClick={() => onAdjust(15)}
            className="py-2 rounded-xl bg-[#1E1E26] hover:bg-[#272732] text-[#E4E4E7] border border-[#2B2B35] font-semibold active:scale-95 transition"
          >
            +15s
          </button>
          <button
            type="button"
            onClick={onDismiss}
            className="py-2 rounded-xl bg-[#27272F] hover:bg-[#32323D] text-[#F4F4F5] font-sans font-semibold active:scale-95 transition"
          >
            跳过休息
          </button>
        </div>
      </div>
    </div>
  );
};
