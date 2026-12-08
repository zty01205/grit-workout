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
  const restSec = overrides?.restSec ?? ex.defaultRestSec;
  const blockTargetSec = overrides?.blockTargetSec ?? ex.defaultBlockSec ?? 900;
  const recipe = overrides?.recipe ?? ex.defaultRecipe;
  const cue = overrides?.cue ?? ex.cue;

  const last = await getLastPerformance(ex.id, mode);

  if (mode === 'reps' || mode === 'hold') {
    const prevSets = last?.sets?.filter((s) => s.done) ?? [];
    const fallbackLoad = overrides?.initialLoad ?? '';
    const fallbackVal = overrides?.initialValue ?? '';
    const sets = Array.from({ length: Math.max(1, targetSets) }, (_, i) => {
      const ref = prevSets[i] ?? prevSets[prevSets.length - 1];
      const prevLoad = ref?.load ?? fallbackLoad;
      const prevVal = ref?.value ?? fallbackVal;
      const formattedLoad = formatLoadDisplay(prevLoad);
      let prevText = '首次';
      if (ref) {
        prevText =
          trackLoad && formattedLoad
            ? `${formattedLoad} ${mode === 'hold' ? '·' : '×'} ${prevVal}${mode === 'hold' ? 's' : ''}`
            : `${prevVal}${mode === 'hold' ? 's' : '次'}`;
      } else if (fallbackLoad || fallbackVal) {
        const fl = trackLoad ? formatLoadDisplay(fallbackLoad) : '';
        const fv = fallbackVal ? `${fallbackVal}${mode === 'hold' ? 's' : '次'}` : '';
        prevText = `计划 ${[fl, fv].filter(Boolean).join(mode === 'hold' ? ' · ' : ' × ')}`;
      }

      return {
        id: uid('set'),
        load: prevLoad,
        value: prevVal,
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
    const fallbackLoad = overrides?.initialLoad ?? '';
    const rounds = Array.from({ length: Math.max(1, targetSets) }, (_, i) => {
      const ref = prevRounds[i] ?? prevRounds[prevRounds.length - 1];
      const refLoad = ref?.load ?? fallbackLoad;
      const formattedLoad = formatLoadDisplay(refLoad);
      return {
        id: uid('rnd'),
        load: refLoad,
        summary: ref?.summary || defaultSummary,
        done: false,
        prevText: ref
          ? `${formattedLoad ? formattedLoad + ' · ' : ''}${ref.summary}`
          : fallbackLoad
          ? `预设 ${formatLoadDisplay(fallbackLoad)}`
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
        targetSec: prevBlock?.targetSec || blockTargetSec,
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

export function entriesToRoutineItems(entries: SessionEntry[]): RoutineItem[] {
  return entries.map((e) => ({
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
    blockTargetSec: e.timeBlock?.targetSec,
    recipe: e.recipe,
    cue: e.cue
  }));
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
      diffs.push(`${c.exerciseName}：${o.targetSets} → ${currSets} ${c.mode === 'complex' ? '轮' : '组'}`);
    }
  }
  return diffs;
}
