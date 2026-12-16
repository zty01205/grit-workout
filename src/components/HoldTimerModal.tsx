import React, { useEffect, useRef, useState } from 'react';
import { Settings2 } from 'lucide-react';
import { playCompleteBeep, playGoBeep, playTickBeep, primeAudio } from '../utils/audio';
import { useBackHandler } from '../utils/backStack';
import { selectAllOnFocus } from '../utils/input';

interface HoldTimerModalProps {
  exerciseName: string;
  setIndex: number;
  initialTargetSec: number | null;
  initialTimerMode: 'countdown' | 'stopwatch';
  initialPrepSec: number;
  soundEnabled: boolean;
  vibrateEnabled: boolean;
  onSaveExerciseTimerPrefs: (prefs: {
    holdTimerMode: 'countdown' | 'stopwatch';
    holdPrepSec: number;
  }) => void;
  onComplete: (recordedSec: number) => void;
  onClose: () => void;
}

export const HoldTimerModal: React.FC<HoldTimerModalProps> = ({
  exerciseName,
  setIndex,
  initialTargetSec,
  initialTimerMode,
  initialPrepSec,
  soundEnabled,
  vibrateEnabled,
  onSaveExerciseTimerPrefs,
  onComplete,
  onClose
}) => {
  const [timerMode, setTimerMode] = useState<'countdown' | 'stopwatch'>(initialTimerMode);
  const [targetInput, setTargetInput] = useState<string>(
    initialTargetSec && initialTargetSec > 0 ? String(initialTargetSec) : ''
  );
  const [prepInput, setPrepInput] = useState<string>(String(Math.max(0, initialPrepSec)));

  // Auto-launch immediately UNLESS countdown mode has no target seconds filled yet
  const canAutoStart =
    initialTimerMode === 'stopwatch' || (initialTargetSec !== null && initialTargetSec > 0);

  const [phase, setPhase] = useState<'config' | 'prep' | 'running'>(() => {
    if (!canAutoStart) return 'config';
    return initialPrepSec > 0 ? 'prep' : 'running';
  });

  const parsedTarget = Math.max(1, parseInt(targetInput, 10) || 15);
  const parsedPrep = Math.max(0, Math.min(60, parseInt(prepInput, 10) || 0));
  const isCountdown = timerMode === 'countdown';

  const [displaySec, setDisplaySec] = useState<number>(() => {
    if (!canAutoStart) return initialTargetSec || 15;
    if (initialPrepSec > 0) return initialPrepSec;
    return initialTimerMode === 'countdown' ? initialTargetSec || 15 : 0;
  });
  const [elapsedSec, setElapsedSec] = useState<number>(0);

  const phaseStartRef = useRef<number>(Date.now());
  const lastBeepSecRef = useRef<number>(-1);
  const finishedRef = useRef<boolean>(false);
  const initialBeepFiredRef = useRef<boolean>(false);
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  useBackHandler(true, onClose, 40);

  // Play initial audio cue when auto-launching
  useEffect(() => {
    if (!canAutoStart || initialBeepFiredRef.current) return;
    initialBeepFiredRef.current = true;
    primeAudio();
    phaseStartRef.current = Date.now();
    if (initialPrepSec > 0) {
      lastBeepSecRef.current = initialPrepSec;
      playTickBeep(soundEnabled);
    } else {
      lastBeepSecRef.current = parsedTarget;
      playGoBeep(soundEnabled, vibrateEnabled);
    }
    // Only on initial mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const persistPrefs = (nextMode: 'countdown' | 'stopwatch', nextPrepStr: string) => {
    const nextPrep = Math.max(0, Math.min(60, parseInt(nextPrepStr, 10) || 0));
    onSaveExerciseTimerPrefs({ holdTimerMode: nextMode, holdPrepSec: nextPrep });
  };

  const startTimer = () => {
    primeAudio();
    finishedRef.current = false;
    persistPrefs(timerMode, prepInput);

    if (parsedPrep > 0) {
      phaseStartRef.current = Date.now();
      lastBeepSecRef.current = parsedPrep;
      setPhase('prep');
      setDisplaySec(parsedPrep);
      playTickBeep(soundEnabled);
    } else {
      phaseStartRef.current = Date.now();
      lastBeepSecRef.current = parsedTarget;
      setPhase('running');
      setElapsedSec(0);
      setDisplaySec(isCountdown ? parsedTarget : 0);
      playGoBeep(soundEnabled, vibrateEnabled);
    }
  };

  useEffect(() => {
    if (phase !== 'prep' && phase !== 'running') return;

    const timer = window.setInterval(() => {
      const now = Date.now();
      const diffSec = Math.floor((now - phaseStartRef.current) / 1000);

      if (phase === 'prep') {
        const rem = parsedPrep - diffSec;
        if (rem <= 0) {
          phaseStartRef.current = now;
          lastBeepSecRef.current = parsedTarget;
          setPhase('running');
          setElapsedSec(0);
          setDisplaySec(isCountdown ? parsedTarget : 0);
          playGoBeep(soundEnabled, vibrateEnabled);
        } else {
          setDisplaySec(rem);
          if (rem !== lastBeepSecRef.current) {
            lastBeepSecRef.current = rem;
            playTickBeep(soundEnabled);
          }
        }
      } else if (phase === 'running') {
        setElapsedSec(diffSec);
        if (isCountdown) {
          const rem = parsedTarget - diffSec;
          if (rem <= 0 && !finishedRef.current) {
            finishedRef.current = true;
            window.clearInterval(timer);
            playCompleteBeep(soundEnabled, vibrateEnabled);
            onCompleteRef.current(parsedTarget);
          } else if (rem > 0) {
            setDisplaySec(rem);
            if (rem <= 3 && rem !== lastBeepSecRef.current) {
              lastBeepSecRef.current = rem;
              playTickBeep(soundEnabled);
            }
          }
        } else {
          setDisplaySec(diffSec);
        }
      }
    }, 100);

    return () => window.clearInterval(timer);
  }, [phase, parsedPrep, isCountdown, parsedTarget, soundEnabled, vibrateEnabled]);

  const manualStopValue = Math.max(1, elapsedSec);

  return (
    <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="w-full max-w-md bg-[#141418] border-t sm:border border-[#2C2C35] rounded-t-3xl sm:rounded-3xl p-6 text-center space-y-5 animate-slide-up safe-bottom">
        {/* Header with Settings Toggle */}
        <div className="flex items-center justify-between gap-2">
          <div className="text-left min-w-0">
            <div className="text-sm font-bold text-[#F4F4F5] truncate">{exerciseName}</div>
            <div className="text-xs font-mono text-[#71717A]">
              第 {setIndex + 1} 组 · {isCountdown ? `倒计时 ${parsedTarget}s` : '正计时'}
              {parsedPrep > 0 ? ` · 准备 ${parsedPrep}s` : ''}
            </div>
          </div>

          {phase !== 'config' && (
            <button
              type="button"
              onClick={() => {
                setPhase('config');
                if (!targetInput) setTargetInput(String(parsedTarget));
              }}
              className="px-3 py-1.5 rounded-xl bg-[#1E1E26] border border-[#2C2C35] text-xs font-semibold text-[#A1A1AA] hover:text-[#F4F4F5] inline-flex items-center gap-1 shrink-0"
            >
              <Settings2 className="w-3.5 h-3.5" /> 调整
            </button>
          )}
        </div>

        {/* CONFIG MODE */}
        {phase === 'config' ? (
          <div className="space-y-4">
            <div className="grid grid-cols-2 p-1 rounded-xl bg-[#09090B] border border-[#22222A] text-xs font-semibold">
              <button
                type="button"
                onClick={() => {
                  setTimerMode('countdown');
                  persistPrefs('countdown', prepInput);
                }}
                className={`py-2 rounded-lg transition ${
                  isCountdown ? 'bg-[#C8FF00] text-[#09090B]' : 'text-[#71717A]'
                }`}
              >
                倒计时（自动进休息）
              </button>
              <button
                type="button"
                onClick={() => {
                  setTimerMode('stopwatch');
                  persistPrefs('stopwatch', prepInput);
                }}
                className={`py-2 rounded-lg transition ${
                  !isCountdown ? 'bg-[#C8FF00] text-[#09090B]' : 'text-[#71717A]'
                }`}
              >
                正计时（测极限）
              </button>
            </div>

            {isCountdown && (
              <div className="space-y-1.5">
                <div className="text-xs text-[#A1A1AA]">本组目标秒数</div>
                <div className="flex items-center justify-center gap-3">
                  <button
                    type="button"
                    onClick={() => setTargetInput(String(Math.max(1, parsedTarget - 5)))}
                    className="w-12 h-12 rounded-2xl bg-[#1E1E26] border border-[#2C2C35] text-sm font-mono font-bold text-[#E4E4E7] active:scale-95"
                  >
                    -5
                  </button>
                  <div className="inline-flex items-baseline">
                    <input
                      inputMode="numeric"
                      value={targetInput}
                      placeholder="15"
                      onFocus={selectAllOnFocus}
                      onChange={(e) => setTargetInput(e.target.value.replace(/[^\d]/g, ''))}
                      className="w-28 py-2 rounded-2xl bg-[#09090B] border border-[#2C2C35] focus:border-[#C8FF00] focus:outline-none font-mono text-4xl font-bold tabular-nums text-center text-[#F4F4F5]"
                    />
                    <span className="ml-1.5 font-mono text-lg text-[#71717A]">s</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setTargetInput(String(parsedTarget + 5))}
                    className="w-12 h-12 rounded-2xl bg-[#1E1E26] border border-[#2C2C35] text-sm font-mono font-bold text-[#E4E4E7] active:scale-95"
                  >
                    +5
                  </button>
                </div>
              </div>
            )}

            <div className="p-3 rounded-2xl bg-[#09090B] border border-[#22222A] space-y-2 text-left">
              <div className="flex items-center justify-between text-xs">
                <span className="text-[#A1A1AA]">「{exerciseName}」专属准备倒数</span>
                <span className="text-[#71717A] font-mono">独立记住</span>
              </div>
              <div className="flex items-center gap-1.5">
                {[0, 3, 5, 8, 10].map((sec) => (
                  <button
                    key={sec}
                    type="button"
                    onClick={() => {
                      setPrepInput(String(sec));
                      persistPrefs(timerMode, String(sec));
                    }}
                    className={`flex-1 py-2 rounded-xl text-xs font-mono font-bold border transition ${
                      parsedPrep === sec && prepInput !== ''
                        ? 'bg-[#C8FF00] text-[#09090B] border-transparent'
                        : 'bg-[#141418] text-[#A1A1AA] border-[#27272F]'
                    }`}
                  >
                    {sec === 0 ? '关' : `${sec}s`}
                  </button>
                ))}
                <input
                  inputMode="numeric"
                  value={prepInput}
                  placeholder="秒"
                  onFocus={selectAllOnFocus}
                  onChange={(e) => {
                    const raw = e.target.value.replace(/[^\d]/g, '');
                    setPrepInput(raw);
                    if (raw !== '') persistPrefs(timerMode, raw);
                  }}
                  className="w-14 py-2 px-1.5 rounded-xl bg-[#141418] border border-[#27272F] focus:border-[#C8FF00] focus:outline-none text-xs font-mono text-center text-[#F4F4F5]"
                />
              </div>
            </div>
          </div>
        ) : (
          /* LIVE PREP / RUNNING CLOCK */
          <div className="py-3">
            <div
              className={`font-mono text-7xl font-bold tabular-nums tracking-tight ${
                phase === 'prep' ? 'text-[#FF9F0A]' : 'text-[#C8FF00]'
              }`}
            >
              {displaySec}
              {phase === 'running' ? 's' : ''}
            </div>
            <div className="text-xs mt-3 font-medium text-[#A1A1AA]">
              {phase === 'prep'
                ? '准备就位…'
                : isCountdown
                ? '倒计时进行中 · 归零自动响铃并进入组间休息'
                : '正计时进行中 · 结束后点停止并填入'}
            </div>
          </div>
        )}

        {/* Action Buttons */}
        <div className="grid grid-cols-2 gap-3 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="py-3.5 rounded-xl bg-[#22222A] text-sm font-medium text-[#E4E4E7] active:scale-95 transition"
          >
            取消
          </button>

          {phase === 'config' ? (
            <button
              type="button"
              onClick={startTimer}
              className="py-3.5 rounded-xl bg-[#C8FF00] text-[#09090B] text-sm font-bold active:scale-95 transition"
            >
              开始计时
            </button>
          ) : phase === 'prep' ? (
            <button
              type="button"
              onClick={() => {
                phaseStartRef.current = Date.now();
                setPhase('running');
                setElapsedSec(0);
                setDisplaySec(isCountdown ? parsedTarget : 0);
                playGoBeep(soundEnabled, vibrateEnabled);
              }}
              className="py-3.5 rounded-xl bg-[#FF9F0A] text-[#09090B] text-sm font-bold active:scale-95 transition"
            >
              跳过准备
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                finishedRef.current = true;
                onComplete(manualStopValue);
              }}
              className="py-3.5 rounded-xl bg-[#C8FF00] text-[#09090B] text-sm font-bold active:scale-95 transition"
            >
              {isCountdown ? `提前结束 (${manualStopValue}s)` : `停止并填入 ${manualStopValue}s`}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
