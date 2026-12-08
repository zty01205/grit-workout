import React, { useEffect, useRef, useState } from 'react';
import { playCompleteBeep, playGoBeep, playTickBeep, primeAudio } from '../utils/audio';
import { useBackHandler } from '../utils/backStack';

interface HoldTimerModalProps {
  exerciseName: string;
  setIndex: number;
  targetSec: number;
  prepSec: number;
  soundEnabled: boolean;
  vibrateEnabled: boolean;
  onChangePrepSec: (sec: number) => void;
  onComplete: (recordedSec: number) => void;
  onClose: () => void;
}

export const HoldTimerModal: React.FC<HoldTimerModalProps> = ({
  exerciseName,
  setIndex,
  targetSec,
  prepSec,
  soundEnabled,
  vibrateEnabled,
  onChangePrepSec,
  onComplete,
  onClose
}) => {
  const [isCountdown, setIsCountdown] = useState<boolean>(targetSec >= 15);
  const [targetInput, setTargetInput] = useState<string>(String(Math.max(1, targetSec || 15)));
  const [prepInput, setPrepInput] = useState<string>(String(Math.max(0, prepSec)));
  const [phase, setPhase] = useState<'ready' | 'prep' | 'running'>('ready');
  const [displaySec, setDisplaySec] = useState<number>(Math.max(1, targetSec || 15));
  const [elapsedSec, setElapsedSec] = useState<number>(0);

  const phaseStartRef = useRef<number>(0);
  const lastBeepSecRef = useRef<number>(-1);
  const finishedRef = useRef<boolean>(false);
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  useBackHandler(true, onClose, 40);

  const parsedTarget = Math.max(1, parseInt(targetInput, 10) || 15);
  const parsedPrep = Math.max(0, parseInt(prepInput, 10) || 0);

  const handleSetPrep = (val: string) => {
    setPrepInput(val);
    const num = Math.max(0, Math.min(60, parseInt(val, 10) || 0));
    onChangePrepSec(num);
  };

  const startTimer = () => {
    primeAudio();
    lastBeepSecRef.current = -1;
    finishedRef.current = false;
    onChangePrepSec(parsedPrep);

    if (parsedPrep > 0) {
      phaseStartRef.current = Date.now();
      setPhase('prep');
      setDisplaySec(parsedPrep);
      playTickBeep(soundEnabled);
    } else {
      phaseStartRef.current = Date.now();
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
          lastBeepSecRef.current = -1;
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
            // Auto-fill, check set, and enter rest timer immediately without manual confirmation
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
        <div>
          <div className="text-xs font-mono text-[#A1A1AA]">
            {exerciseName} · 第 {setIndex + 1} 组
          </div>
          {phase === 'ready' && (
            <div className="inline-grid grid-cols-2 p-1 rounded-xl bg-[#09090B] border border-[#22222A] mt-3 text-xs font-semibold">
              <button
                type="button"
                onClick={() => {
                  setIsCountdown(false);
                  setDisplaySec(0);
                }}
                className={`px-4 py-1.5 rounded-lg transition ${
                  !isCountdown ? 'bg-[#C8FF00] text-[#09090B]' : 'text-[#71717A]'
                }`}
              >
                正计时（测极限）
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsCountdown(true);
                  setDisplaySec(parsedTarget);
                }}
                className={`px-4 py-1.5 rounded-lg transition ${
                  isCountdown ? 'bg-[#C8FF00] text-[#09090B]' : 'text-[#71717A]'
                }`}
              >
                倒计时（自动进休息）
              </button>
            </div>
          )}
        </div>

        {/* Big Clock or Editable Target Input */}
        <div className="py-1">
          {phase === 'ready' && isCountdown ? (
            <div className="flex items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => setTargetInput(String(Math.max(1, parsedTarget - 5)))}
                className="w-12 h-12 rounded-2xl bg-[#1E1E26] border border-[#2C2C35] text-sm font-mono font-bold text-[#E4E4E7] active:scale-95 transition"
              >
                -5
              </button>
              <div className="relative inline-flex items-baseline justify-center">
                <input
                  inputMode="numeric"
                  value={targetInput}
                  onChange={(e) => setTargetInput(e.target.value.replace(/[^\d]/g, ''))}
                  className="w-32 py-2 rounded-2xl bg-[#09090B] border border-[#2C2C35] focus:border-[#C8FF00] focus:outline-none font-mono text-5xl font-bold tabular-nums text-center text-[#F4F4F5]"
                  aria-label="目标倒计时秒数"
                />
                <span className="ml-1.5 font-mono text-xl text-[#71717A]">s</span>
              </div>
              <button
                type="button"
                onClick={() => setTargetInput(String(parsedTarget + 5))}
                className="w-12 h-12 rounded-2xl bg-[#1E1E26] border border-[#2C2C35] text-sm font-mono font-bold text-[#E4E4E7] active:scale-95 transition"
              >
                +5
              </button>
            </div>
          ) : (
            <div
              className={`font-mono text-7xl font-bold tabular-nums tracking-tight ${
                phase === 'prep'
                  ? 'text-[#FF9F0A]'
                  : phase === 'running'
                  ? 'text-[#C8FF00]'
                  : 'text-[#F4F4F5]'
              }`}
            >
              {phase === 'ready'
                ? '0s'
                : `${displaySec}${phase === 'prep' ? '' : 's'}`}
            </div>
          )}

          <div className="text-xs mt-2.5 font-medium text-[#A1A1AA]">
            {phase === 'ready' &&
              (isCountdown
                ? '点击数字可直接输入秒数 · 到点发声并自动进入组间休息'
                : '点开始后正计时，力竭后手动停止并填入')}
            {phase === 'prep' && '准备上杠 / 摆好姿势…'}
            {phase === 'running' &&
              (isCountdown
                ? '倒计时进行中 · 归零自动响铃并进入休息'
                : '正计时进行中 · 结束后点停止')}
          </div>
        </div>

        {/* Configurable Prep Countdown (Visible when ready) */}
        {phase === 'ready' && (
          <div className="p-3 rounded-2xl bg-[#09090B] border border-[#22222A] space-y-2 text-left">
            <div className="flex items-center justify-between text-xs">
              <span className="text-[#A1A1AA]">开始前准备倒数（秒）</span>
              <span className="text-[#71717A] font-mono">自动记住</span>
            </div>
            <div className="flex items-center gap-1.5">
              {[0, 3, 5, 10].map((sec) => (
                <button
                  key={sec}
                  type="button"
                  onClick={() => handleSetPrep(String(sec))}
                  className={`flex-1 py-2 rounded-xl text-xs font-mono font-bold border transition ${
                    parsedPrep === sec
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
                onChange={(e) => handleSetPrep(e.target.value.replace(/[^\d]/g, ''))}
                placeholder="自定"
                className="w-16 py-2 px-2 rounded-xl bg-[#141418] border border-[#27272F] focus:border-[#C8FF00] focus:outline-none text-xs font-mono text-center text-[#F4F4F5]"
                aria-label="自定义准备秒数"
              />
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

          {phase === 'ready' ? (
            <button
              type="button"
              onClick={startTimer}
              className="py-3.5 rounded-xl bg-[#C8FF00] text-[#09090B] text-sm font-bold active:scale-95 transition"
            >
              开始计秒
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
