export type ExerciseMode = 'reps' | 'hold' | 'time_block' | 'cardio' | 'complex';

export interface Exercise {
  id: string;
  name: string;
  defaultMode: ExerciseMode;
  trackLoad: boolean;
  defaultRestSec: number;
  defaultBlockSec?: number;
  defaultRecipe?: string[];
  holdTimerMode?: 'countdown' | 'stopwatch';
  holdPrepSec?: number;
  cue?: string;
  createdAt: number;
  lastUsedAt: number;
}

export interface PlannedSet {
  load?: string;
  value?: string;
}

export interface RoutineItem {
  id: string;
  exerciseId: string;
  exerciseName: string;
  mode: ExerciseMode;
  trackLoad: boolean;
  targetSets: number;
  restSec: number;
  holdPrepSec?: number;
  holdTimerMode?: 'countdown' | 'stopwatch';
  plannedSets?: PlannedSet[];
  initialLoad?: string;
  initialValue?: string;
  blockTargetSec?: number;
  recipe?: string[];
  cue?: string;
}

export interface Routine {
  id: string;
  name: string;
  subtitle?: string;
  memo?: string;
  order: number;
  items: RoutineItem[];
  lastCompletedAt?: number;
  createdAt: number;
}

export interface SetLog {
  id: string;
  load: string;
  value: string;
  done: boolean;
  planIndex?: number;
}

export interface ComplexRoundLog {
  id: string;
  load: string;
  summary: string;
  done: boolean;
  planIndex?: number;
}

export interface TimeBlockLog {
  targetSec: number;
  elapsedSec: number;
  isCountdown: boolean;
  rounds: number;
  best: string;
  note: string;
  done: boolean;
}

export interface CardioLog {
  durationMin: string;
  durationSec?: number;
  distanceKm: string;
  param: string;
  note: string;
  done: boolean;
}

export interface SessionEntry {
  routineItemId?: string;
  id: string;
  exerciseId: string;
  exerciseName: string;
  mode: ExerciseMode;
  trackLoad: boolean;
  restSec: number;
  holdPrepSec?: number;
  holdTimerMode?: 'countdown' | 'stopwatch';
  cue?: string;
  note?: string;
  sets?: SetLog[];
  recipe?: string[];
  rounds?: ComplexRoundLog[];
  timeBlock?: TimeBlockLog;
  cardio?: CardioLog;
}

export interface WorkoutSession {
  id: string;
  routineId?: string;
  routineName: string;
  startedAt: number;
  endedAt: number;
  durationSec: number;
  notes?: string;
  entries: SessionEntry[];
}

export interface AppSettings {
  id: 'default';
  defaultRestSec: number;
  prepCountdownSec: number;
  soundEnabled: boolean;
  vibrateEnabled: boolean;
  keepAwake: boolean;
}

export interface RunningHold {
  entryIdx: number;
  setIdx: number;
  startsAt: number;
  countdownSec: number | null;
}

export interface ActiveWorkoutState {
  version?: number;
  timers?: {
    hold?: RunningHold;
    rest: { source: string; label: string; targetEndMs: number; totalSec: number } | null;
    blocks: Record<string, { running: boolean; startedAtMs: number; baseElapsedSec: number }>;
    cardio: Record<string, { running: boolean; startedAtMs: number; baseSec: number }>;
  };
  routineId?: string;
  routineName: string;
  memo?: string;
  startedAt: number;
  originalItemsSnapshot?: RoutineItem[];
  entries: SessionEntry[];
}

export const MODE_LABELS: Record<ExerciseMode, string> = {
  reps: '次数',
  hold: '静态',
  time_block: '计时练习',
  cardio: '有氧',
  complex: '复合循环'
};
