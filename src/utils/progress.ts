import type { PlannedSet, RoutineItem, SessionEntry } from '../types';
import { formatLoadDisplay } from './export';
import { entriesToRoutineItems, getNormalizedPlannedSets } from './workoutBuilder';

export function completedCount(entry: SessionEntry) {
  return (entry.sets ?? entry.rounds)?.filter(row => row.done).length ??
    Number(!!(entry.timeBlock?.done || entry.cardio?.done));
}

export function validQuantity(value: string) {
  return /^\d+$/.test(value.trim()) && Number.isSafeInteger(Number(value)) && Number(value) > 0;
}

export interface PlanChange {
  key: string;
  title: string;
  detail: string;
  suggested: boolean;
  apply: (items: RoutineItem[]) => RoutineItem[];
}

function describe(row: PlannedSet, item: RoutineItem) {
  const weight = item.trackLoad ? formatLoadDisplay(row.load) : '';
  const amount = row.value ? row.value + (item.mode === 'hold' ? ' 秒' : ' 次') : '';
  return [weight, amount].filter(Boolean).join(' × ') || '未设目标';
}

// Only preselect comparable, fully completed sets. A different load notation,
// missing baseline, smaller set or change in structure needs an explicit choice.
function improves(before: PlannedSet[], after: PlannedSet[]) {
  let higher = false;
  for (const [i, a] of before.entries()) {
    const b = after[i];
    if (!a.value || !b.value || !validQuantity(a.value) || !validQuantity(b.value)) return false;
    if (+b.value < +a.value) return false;
    if (+b.value > +a.value) higher = true;
    if (a.load === b.load) continue;
    if (!a.load || !b.load || ![a.load,b.load].every(v => /^\+?\d+(\.\d+)?$/.test(v))) return false;
    if (+b.load < +a.load) return false;
    if (+b.load > +a.load) higher = true;
  }
  return higher;
}

export function planChanges(original: RoutineItem[] | undefined, entries: SessionEntry[]): PlanChange[] {
  if (!original) return [];
  const changes: PlanChange[] = [];
  const used = new Set<string>();
  const order: string[] = [];
  for (const entry of entries) {
    const item = entry.routineItemId
      ? original.find(o => o.id === entry.routineItemId)
      : undefined;
    const rows = entry.sets ?? entry.rounds ?? [];
    const [next] = entriesToRoutineItems([entry]);
    const title = entry.exerciseName;
    if (item) {
      used.add(item.id);
      order.push(item.id);
    }
    if (!item || item.exerciseId !== entry.exerciseId || item.mode !== entry.mode) {
      if (!completedCount(entry)) continue;
      const [replacement] = entriesToRoutineItems([{
        ...entry, sets: entry.sets?.filter(s => s.done), rounds: entry.rounds?.filter(r => r.done)
      }]);
      if (!item) order.push(replacement.id);
      changes.push({
        key: entry.id, title, suggested: false,
        detail: item ? '替换「' + item.exerciseName + '」' : '加入训练日 · ' + replacement.targetSets + (entry.rounds ? ' 轮' : ' 组'),
        apply: items => item
          ? items.map(o => o.id === item.id ? { ...replacement, id: o.id } : o)
          : [...items, replacement]
      });
      continue;
    }
    function patch(key: string, detail: string, fields: Partial<RoutineItem>, suggested = false) {
      changes.push({ key: entry.id + key, title, detail, suggested,
        apply: items => items.map(o => o.id === item!.id ? { ...o, ...fields } : o) });
    }
    if (item.restSec !== entry.restSec && rows.length) {
      patch('rest', '组间休息　' + item.restSec + ' 秒 → ' + entry.restSec + ' 秒', { restSec: entry.restSec });
    }
    if (entry.timeBlock && entry.timeBlock.targetSec !== (item.blockTargetSec ?? 900)) {
      patch('time', '目标时长　' + (item.blockTargetSec ?? 900) / 60 + ' → ' + entry.timeBlock.targetSec / 60 + ' 分钟',
        { blockTargetSec: entry.timeBlock.targetSec });
    }
    if (!rows.length || !completedCount(entry)) continue;
    const before = getNormalizedPlannedSets(item);
    // Ignore extra sets that were never performed. Keep the old targets of skipped sets.
    const kept = rows.map((row, i) => ({ row, i })).filter(({row}) => row.done || row.planIndex != null);
    const after = kept.map(({row,i}) => row.done ? next.plannedSets![i] : before[row.planIndex!]);
    const unit = entry.rounds ? '轮' : '组';
    const structural = kept.length !== before.length || kept.some(({row},i) => row.planIndex !== i);
    const details: string[] = [];
    if (structural) details.push(kept.length !== before.length
      ? before.length + ' ' + unit + ' → ' + kept.length + ' ' + unit : '调整' + unit + '次');
    if (item.trackLoad !== next.trackLoad) details.push(entry.trackLoad ? '显示重量' : '隐藏重量');
    after.forEach((row, i) => {
      const a = before[i] ? describe(before[i],item) : '新增';
      const b = describe(row,next);
      if (a !== b) details.push('第 ' + (i+1) + ' ' + unit + '　' + a + ' → ' + b);
    });
    if (details.length) patch('sets',details.join('\n'),{
      plannedSets: after, targetSets: after.length, initialLoad: after[0]?.load,
      initialValue: after[0]?.value, trackLoad: next.trackLoad
    }, !structural && rows.every(r => r.done) && item.trackLoad === next.trackLoad && improves(before, after));
  }
  for (const item of original) {
    if (used.has(item.id)) continue;
    changes.push({ key: 'remove-' + item.id, title: item.exerciseName, detail: '从下次计划移除',
      suggested: false, apply: items => items.filter(o => o.id !== item.id) });
  }
  // Apply ordering last. An unselected addition/removal must not affect the plan.
  const positions = new Map(order.map((id, i) => [id, i]));
  const defaultOrder = [
    ...original.filter(o => used.has(o.id)).map(o => o.id),
    ...order.filter(id => !used.has(id))
  ];
  if (order.some((id, i) => defaultOrder[i] !== id)) {
    changes.push({
      key: 'order', title: '沿用本次动作顺序', suggested: false,
      detail: entries.map(e => e.exerciseName).join(' → '),
      apply: items => {
        const sorted = items.filter(item => positions.has(item.id))
          .sort((a, b) => positions.get(a.id)! - positions.get(b.id)!);
        let index = 0;
        return items.map(item => positions.has(item.id) ? sorted[index++] : item);
      }
    });
  }
  return changes;
}
