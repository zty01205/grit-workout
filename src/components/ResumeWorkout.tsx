import { useEffect, useState } from 'react';
import { ChevronUp } from 'lucide-react';
import type { ActiveWorkoutState } from '../types';
import { formatHMS } from '../utils/export';
import { completedCount } from '../utils/progress';

function timerLabel(workout: ActiveWorkoutState, now: number) {
  const timers = workout.timers;
  const hold = timers?.hold;
  if (hold) {
    const seconds = Math.floor((now - hold.startsAt) / 1000);
    if (seconds < 0) return '准备 ' + formatHMS(-seconds);
    if (hold.countdownSec) return '倒计时 ' + formatHMS(hold.countdownSec - seconds);
    return '计时 ' + formatHMS(seconds);
  }
  if (timers?.rest && timers.rest.targetEndMs > now) {
    return '休息 ' + formatHMS(Math.ceil((timers.rest.targetEndMs - now) / 1000));
  }
  for (const entry of workout.entries) {
    const block = timers?.blocks?.[entry.id];
    const cardio = timers?.cardio?.[entry.id];
    if (block?.running && entry.timeBlock) {
      const sec = block.baseElapsedSec + Math.floor((now - block.startedAtMs) / 1000);
      return entry.timeBlock.isCountdown ? '倒计时 ' + formatHMS(entry.timeBlock.targetSec - sec) : '计时 ' + formatHMS(sec);
    }
    if (cardio?.running) return '有氧 ' + formatHMS(cardio.baseSec + Math.floor((now - cardio.startedAtMs) / 1000));
  }
  return '已完成 ' + workout.entries.reduce((sum, e) => sum + completedCount(e), 0) +
    '/' + workout.entries.reduce((sum, e) => sum + (e.sets?.length ?? e.rounds?.length ?? 1), 0);
}

export function ResumeWorkout({ workout, onResume }: { workout: ActiveWorkoutState; onResume: () => void }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, []);
  return (
    <button type="button" className="resume-workout" onClick={onResume}>
      <span className="min-w-0 flex-1 text-left">
        <strong className="block truncate text-sm">{workout.routineName || '自由训练'}</strong>
        <span className="text-xs text-[#B9BCC4] tabular-nums">
          {formatHMS((now - workout.startedAt) / 1000)} · {timerLabel(workout, now)}
        </span>
      </span>
      <span className="flex items-center gap-1 font-bold text-sm text-[#C8FF00]">继续训练 <ChevronUp size={18}/></span>
    </button>
  );
}
