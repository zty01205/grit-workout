import Dexie, { type EntityTable } from 'dexie';
import type {
  AppSettings,
  Exercise,
  Routine,
  SessionEntry,
  WorkoutSession
} from '../types';

class GritDatabase extends Dexie {
  exercises!: EntityTable<Exercise, 'id'>;
  routines!: EntityTable<Routine, 'id'>;
  sessions!: EntityTable<WorkoutSession, 'id'>;
  settings!: EntityTable<AppSettings, 'id'>;

  constructor() {
    super('grit_workout_db');
    this.version(1).stores({
      exercises: 'id, name, defaultMode, lastUsedAt',
      routines: 'id, order, lastCompletedAt',
      sessions: 'id, routineId, startedAt, endedAt',
      settings: 'id'
    });
  }
}

export const db = new GritDatabase();

export const DEFAULT_SETTINGS: AppSettings = {
  id: 'default',
  defaultRestSec: 90,
  prepCountdownSec: 3,
  soundEnabled: true,
  vibrateEnabled: true,
  keepAwake: true
};

export async function ensureSettings(): Promise<AppSettings> {
  const existing = await db.settings.get('default');
  if (existing) return existing;
  await db.settings.put(DEFAULT_SETTINGS);
  return DEFAULT_SETTINGS;
}

export function uid(prefix = 'id'): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

/**
 * Find the most recent completed entry for a given exercise (and optional mode)
 * so workouts automatically pre-fill last actual performance.
 */
export async function getLastPerformance(
  exerciseId: string,
  mode?: SessionEntry['mode']
): Promise<SessionEntry | null> {
  const sessions = await db.sessions.orderBy('startedAt').reverse().toArray();
  for (const session of sessions) {
    for (const entry of session.entries) {
      if (entry.exerciseId !== exerciseId) continue;
      if (mode && entry.mode !== mode) continue;
      // Ensure entry has actual completed data
      if (entry.sets && entry.sets.some((s) => s.done)) return entry;
      if (entry.rounds && entry.rounds.some((r) => r.done)) return entry;
      if (entry.timeBlock && entry.timeBlock.done) return entry;
      if (entry.cardio && entry.cardio.done) return entry;
    }
  }
  return null;
}

export function extractNumericLoad(loadStr: string): number | null {
  if (!loadStr) return null;
  const cleaned = loadStr.replace(/,/g, '').trim();
  // Match e.g. "2×16kg" -> 32, "+15kg" -> 15, "80kg" -> 80, "-10kg" -> -10
  const multMatch = cleaned.match(/^(\d+(?:\.\d+)?)\s*[xX×*]\s*(\d+(?:\.\d+)?)/);
  if (multMatch) {
    return parseFloat(multMatch[1]) * parseFloat(multMatch[2]);
  }
  const numMatch = cleaned.match(/([+-]?\d+(?:\.\d+)?)/);
  if (numMatch) return parseFloat(numMatch[1]);
  return null;
}
