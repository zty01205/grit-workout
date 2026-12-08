import { getLastPerformance, uid } from '../db/database';
import { formatLoadDisplay } from './export';
import type {
  Exercise,
  ExerciseMode,
  RoutineItem,
  SessionEntry
} from '../types';

export async function buildEntryFromExercise(
  ex: Exercise,
  overrides?: Partial<RoutineItem>
): Promise<SessionEntry> {
  const mode: ExerciseMode = overrides?.mode ?? ex.defaultMode;
  const trackLoad = overrides?.trackLoad ?? ex.trackLoad;
  const targetSets = overrides?.targetSets ?? (mode === 'time_block' || mode === 'cardio' ? 1 : 3);
  // Rest duration is globally bound to the exercise itself
  const restSec =
    mode === 'time_block' || mode === 'cardio' ? 0 : ex.defaultRestSec;
  const blockTargetSec = overrides?.blockTargetSec ?? ex.defaultBlockSec ?? 900;
  const recipe = overrides?.recipe ?? ex.defaultRecipe;
  const cue = overrides?.cue ?? ex.cue;

  const last = await getLastPerformance(ex.id, mode);
  const hasRoutinePlan = overrides !== undefined;

  if (mode === 'reps' || mode === 'hold') {
    const prevSets = last?.sets?.filter((s) => s.done) ?? [];
    const plannedLoad = overrides?.initialLoad?.trim() ?? '';
    const plannedVal = overrides?.initialValue?.trim() ?? '';

    const sets = Array.from({ length: Math.max(1, targetSets) }, (_, i) => {
      const ref = prevSets[i] ?? prevSets[prevSets.length - 1];
      // If started from a routine with planned values, respect the plan 100%;
      // otherwise gracefully fall back to last actual performance.
      const inputLoad =
        hasRoutinePlan && plannedLoad ? plannedLoad : ref?.load ?? '';
      const inputVal =
        hasRoutinePlan && plannedVal ? plannedVal : ref?.value ?? '';

      let prevText = '首次';
      if (ref) {
        const refLoadFmt = formatLoadDisplay(ref.load);
        prevText =
          trackLoad && refLoadFmt
            ? `${refLoadFmt} ${mode === 'hold' ? '·' : '×'} ${ref.value}${mode === 'hold' ? 's' : ''}`
            : `${ref.value}${mode === 'hold' ? 's' : '次'}`;
      }

      return {
        id: uid('set'),
        load: inputLoad,
        value: inputVal,
        done: false,
        prevText
      };
    });

    return {
      id: uid('ent'),
      exerciseId: ex.id,
      exerciseName: ex.name,
      mode,
      trackLoad,
      restSec,
      cue,
      sets
    };
  }

  if (mode === 'complex') {
    const activeRecipe = recipe?.length ? recipe : ['动作A ×10', '动作B ×5'];
    const defaultSummary = activeRecipe
      .map((s) => {
        const m = s.match(/[×xX*]\s*(\d+)/);
        return m ? m[1] : s;
      })
      .join(' / ');
    const prevRounds = last?.rounds?.filter((r) => r.done) ?? [];
    const plannedLoad = overrides?.initialLoad?.trim() ?? '';

    const rounds = Array.from({ length: Math.max(1, targetSets) }, (_, i) => {
      const ref = prevRounds[i] ?? prevRounds[prevRounds.length - 1];
      const inputLoad =
        hasRoutinePlan && plannedLoad ? plannedLoad : ref?.load ?? '';
      const refLoadFmt = formatLoadDisplay(ref?.load);
      return {
        id: uid('rnd'),
        load: inputLoad,
        summary: ref?.summary || defaultSummary,
        done: false,
        prevText: ref
          ? `${refLoadFmt ? refLoadFmt + ' · ' : ''}${ref.summary}`
          : '首次'
      };
    });

    return {
      id: uid('ent'),
      exerciseId: ex.id,
      exerciseName: ex.name,
      mode: 'complex',
      trackLoad,
      restSec,
      cue,
      recipe: activeRecipe,
      rounds
    };
  }

  if (mode === 'time_block') {
    const prevBlock = last?.timeBlock;
    return {
      id: uid('ent'),
      exerciseId: ex.id,
      exerciseName: ex.name,
      mode: 'time_block',
      trackLoad: false,
      restSec: 0,
      cue,
      timeBlock: {
        targetSec: overrides?.blockTargetSec || prevBlock?.targetSec || blockTargetSec,
        elapsedSec: 0,
        isCountdown: prevBlock ? prevBlock.isCountdown : true,
        rounds: 0,
        best: '',
        note: '',
        done: false
      }
    };
  }

  // cardio
  const prevCardio = last?.cardio;
  return {
    id: uid('ent'),
    exerciseId: ex.id,
    exerciseName: ex.name,
    mode: 'cardio',
    trackLoad: false,
    restSec: 0,
    cue,
    cardio: {
      durationMin: prevCardio?.durationMin ?? '30',
      distanceKm: prevCardio?.distanceKm ?? '',
      param: prevCardio?.param ?? '',
      note: '',
      done: false
    }
  };
}

function getRepresentativeLoadAndValue(entry: SessionEntry): {
  load?: string;
  value?: string;
} {
  if ((entry.mode === 'reps' || entry.mode === 'hold') && entry.sets?.length) {
    const done = entry.sets.filter((s) => s.done);
    const pool = done.length ? done : entry.sets;
    const firstLoad = pool.find((s) => s.load.trim())?.load.trim();
    const firstVal = pool.find((s) => s.value.trim())?.value.trim();
    return {
      load: entry.trackLoad ? firstLoad : undefined,
      value: firstVal
    };
  }
  if (entry.mode === 'complex' && entry.rounds?.length) {
    const done = entry.rounds.filter((r) => r.done);
    const pool = done.length ? done : entry.rounds;
    const firstLoad = pool.find((r) => r.load.trim())?.load.trim();
    return {
      load: entry.trackLoad ? firstLoad : undefined
    };
  }
  return {};
}

export function entriesToRoutineItems(entries: SessionEntry[]): RoutineItem[] {
  return entries.map((e) => {
    const rep = getRepresentativeLoadAndValue(e);
    return {
      id: uid('ri'),
      exerciseId: e.exerciseId,
      exerciseName: e.exerciseName,
      mode: e.mode,
      trackLoad: e.trackLoad,
      targetSets:
        e.mode === 'complex'
          ? e.rounds?.length || 3
          : e.mode === 'reps' || e.mode === 'hold'
          ? e.sets?.length || 3
          : 1,
      restSec: e.restSec,
      initialLoad: rep.load,
      initialValue: rep.value,
      blockTargetSec: e.timeBlock?.targetSec,
      recipe: e.recipe,
      cue: e.cue
    };
  });
}

export function detectSkeletonDiff(
  original: RoutineItem[] | undefined,
  current: SessionEntry[]
): string[] {
  if (!original) return [];
  const diffs: string[] = [];

  if (original.length !== current.length) {
    const origIds = new Set(original.map((o) => o.exerciseId));
    const currIds = new Set(current.map((c) => c.exerciseId));
    for (const c of current) {
      if (!origIds.has(c.exerciseId)) diffs.push(`新增「${c.exerciseName}」`);
    }
    for (const o of original) {
      if (!currIds.has(o.exerciseId)) diffs.push(`移除「${o.exerciseName}」`);
    }
    if (diffs.length === 0) {
      diffs.push(`动作数量 ${original.length} → ${current.length}`);
    }
    return diffs;
  }

  for (let i = 0; i < original.length; i++) {
    const o = original[i];
    const c = current[i];
    if (o.exerciseId !== c.exerciseId) {
      diffs.push(`替换：${o.exerciseName} → ${c.exerciseName}`);
      continue;
    }
    if (o.mode !== c.mode) {
      diffs.push(`${c.exerciseName}：切换记录模式`);
    }
    if (o.trackLoad !== c.trackLoad) {
      diffs.push(`${c.exerciseName}：${c.trackLoad ? '显示' : '隐藏'}重量(kg)列`);
    }
    const currSets =
      c.mode === 'complex'
        ? c.rounds?.length || 1
        : c.mode === 'reps' || c.mode === 'hold'
        ? c.sets?.length || 1
        : 1;
    if (o.targetSets !== currSets) {
      diffs.push(
        `${c.exerciseName}：${o.targetSets} → ${currSets} ${c.mode === 'complex' ? '轮' : '组'}`
      );
    }

    // Also check if completed load / reps / sec changed vs planned values
    const hasCompleted =
      c.sets?.some((s) => s.done) || c.rounds?.some((r) => r.done);
    if (hasCompleted) {
      const rep = getRepresentativeLoadAndValue(c);
      const origLoad = (o.initialLoad ?? '').trim();
      const origVal = (o.initialValue ?? '').trim();
      const nextLoad = (rep.load ?? '').trim();
      const nextVal = (rep.value ?? '').trim();
      if (c.trackLoad && nextLoad && nextLoad !== origLoad) {
        diffs.push(
          `${c.exerciseName}：重量 ${origLoad ? formatLoadDisplay(origLoad) + ' → ' : ''}${formatLoadDisplay(nextLoad)}`
        );
      } else if (nextVal && nextVal !== origVal) {
        const unit = c.mode === 'hold' ? 's' : '次';
        diffs.push(
          `${c.exerciseName}：${origVal ? origVal + unit + ' → ' : ''}${nextVal}${unit}`
        );
      }
    }
  }
  return diffs;
}
