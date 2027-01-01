import { X } from 'lucide-react';
import type { SessionEntry, WorkoutSession } from '../types';
import { useBackHandler } from '../utils/backStack';
import { formatDateISO, summarizeEntryPerformance } from '../utils/export';
import { completedCount } from '../utils/progress';

export function ExerciseHistory({entry, sessions, onClose}: {
  entry: SessionEntry; sessions: WorkoutSession[]; onClose: () => void;
}) {
  useBackHandler(true, onClose, 35);
  const records = [...sessions].sort((a,b) => b.startedAt - a.startedAt).flatMap(s =>
    s.entries.filter(e => e.exerciseId === entry.exerciseId && completedCount(e)).map(e => (
      <div key={s.id + e.id} className="border-t border-[#2A2A32] py-4">
        <p className="text-xs text-[#A9A9B5]">{formatDateISO(s.startedAt)} {new Date(s.startedAt).toTimeString().slice(0,5)} · {s.routineName}</p>
        <p className="mt-1 text-sm tabular-nums">{summarizeEntryPerformance(e)}</p>
      </div>
    ))
  );
  return <div onClick={onClose} className="fixed z-50 inset-0 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center">
    <div role="dialog" aria-label="动作历史" onClick={e => e.stopPropagation()}
      className="bg-[#16161B] rounded-t-3xl sm:rounded-3xl w-full max-w-md px-5 pb-6 animate-slide-up">
      <div className="flex items-center justify-between py-4 gap-3">
        <h3 className="font-bold">{entry.exerciseName} · 历史记录</h3>
        <button aria-label="关闭历史" onClick={onClose} className="p-2"><X size={18}/></button>
      </div>
      <div className="max-h-[65dvh] overflow-y-auto">
        {records.length ? records : <p className="text-sm text-[#ADADB8] py-6">这个动作还没有完成记录</p>}
      </div>
    </div>
  </div>;
}
