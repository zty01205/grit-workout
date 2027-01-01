import { getLastPerformance, uid } from '../db/database';
import type {
  Exercise,
  ExerciseMode,
  PlannedSet,
  RoutineItem,
  SessionEntry
} from '../types';

export function getNormalizedPlannedSets(item: RoutineItem): PlannedSet[] {
  if (item.plannedSets && item.plannedSets.length > 0) {
    return item.plannedSets.map((ps) => ({
      load: item.trackLoad ? ps.load?.trim() || undefined : undefined,
      value: item.mode !== 'complex' ? ps.value?.trim() || undefined : undefined
    }));
  }
  return Array.from({ length: Math.max(1, item.targetSets) }, () => ({
    load: item.trackLoad ? item.initialLoad?.trim() || undefined : undefined,
    value: item.mode !== 'complex' ? item.initialValue?.trim() || undefined : undefined
  }));
}

export async function buildEntryFromExercise(
  ex: Exercise,
  overrides?: Partial<RoutineItem>
): Promise<SessionEntry> {
  const mode: ExerciseMode = overrides?.mode ?? ex.defaultMode;
  const trackLoad = overrides?.trackLoad ?? ex.trackLoad;
  const plannedArr = overrides?.plannedSets;
  const targetSets =
    plannedArr && plannedArr.length > 0
      ? plannedArr.length
      : Math.max(1, overrides?.targetSets ?? 1);

  const restSec =
    mode === 'time_block' || mode === 'cardio' ? 0 : overrides?.restSec ?? ex.defaultRestSec;
  const blockTargetSec = overrides?.blockTargetSec ?? ex.defaultBlockSec ?? 900;
  const recipe = overrides?.recipe ?? ex.defaultRecipe;
  const cue = overrides?.cue ?? ex.cue;

  const planned = !!overrides?.id;
  const last = planned ? null : await getLastPerformance(ex.id, mode);
  const base = {
    id: uid('ent'), routineItemId: overrides?.id, exerciseId: ex.id,
    exerciseName: ex.name, restSec, cue, trackLoad, mode
  };

  if (mode === 'reps' || mode === 'hold') {
    const sets = Array.from({ length: targetSets }, (_, i) => {
      const ref = last?.sets?.[i];
      const ps = plannedArr?.length ? plannedArr[i] : {
        load: overrides?.initialLoad, value: overrides?.initialValue
      };
      return {
        id: uid('set'), planIndex: planned ? i : undefined,
        load: trackLoad ? ps?.load ?? (ref?.done ? ref.load : '') : '',
        value: ps?.value ?? (ref?.done ? ref.value : ''), done: false
      };
    });
    return {
      ...base, sets,
      holdPrepSec: overrides?.holdPrepSec ?? ex.holdPrepSec,
      holdTimerMode: overrides?.holdTimerMode ?? ex.holdTimerMode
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
    const rounds = Array.from({ length: targetSets }, (_, i) => {
      const ref = last?.rounds?.[i];
      const load = plannedArr?.length ? plannedArr[i]?.load : overrides?.initialLoad;
      return {
        id: uid('rnd'), planIndex: planned ? i : undefined,
        load: trackLoad ? load ?? (ref?.done ? ref.load : '') : '',
        summary: ref?.done ? ref.summary : defaultSummary,
        done: false
      };
    });
    return { ...base, recipe: activeRecipe, rounds };
  }

  if (mode === 'time_block') {
    const prevBlock = last?.timeBlock;
    return {
      ...base,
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
    ...base,
    mode: 'cardio',
    trackLoad: false,
    restSec: 0,
    cue,
    cardio: {
      durationMin: '',
      distanceKm: '',
      param: prevCardio?.param ?? '',
      note: '',
      done: false
    }
  };
}

function entryToPlannedSets(entry: SessionEntry): PlannedSet[] | undefined {
  if ((entry.mode === 'reps' || entry.mode === 'hold') && entry.sets?.length) {
    return entry.sets.map((s) => ({
      load: entry.trackLoad ? s.load.trim() || undefined : undefined,
      value: s.value.trim() || undefined
    }));
  }
  if (entry.mode === 'complex' && entry.rounds?.length) {
    return entry.rounds.map((r) => ({
      load: entry.trackLoad ? r.load.trim() || undefined : undefined
    }));
  }
  return undefined;
}

export function entriesToRoutineItems(entries: SessionEntry[]): RoutineItem[] {
  return entries.map((e) => {
    const plannedSets = entryToPlannedSets(e);
    const firstLoad = plannedSets?.find((s) => s.load)?.load;
    const firstVal = plannedSets?.find((s) => s.value)?.value;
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
      holdTimerMode: e.holdTimerMode,
      holdPrepSec: e.holdPrepSec,
      plannedSets,
      initialLoad: firstLoad,
      initialValue: firstVal,
      blockTargetSec: e.timeBlock?.targetSec,
      recipe: e.recipe,
      cue: e.cue
    };
  });
}
