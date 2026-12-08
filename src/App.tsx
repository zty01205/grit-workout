import React, { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { BarChart3, List, Zap } from 'lucide-react';
import { db, DEFAULT_SETTINGS, ensureSettings } from './db/database';
import type { ActiveWorkoutState, Routine } from './types';
import { buildEntryFromExercise } from './utils/workoutBuilder';
import { TrainTab } from './components/TrainTab';
import { WorkoutView } from './components/WorkoutView';
import { HistoryTab } from './components/HistoryTab';
import { LibraryTab } from './components/LibraryTab';

const ACTIVE_STORAGE_KEY = 'grit_active_workout_v1';

type TabKey = 'train' | 'history' | 'library';

export function App() {
  const [tab, setTab] = useState<TabKey>('train');
  const [activeWorkout, setActiveWorkout] = useState<ActiveWorkoutState | null>(() => {
    try {
      const raw = localStorage.getItem(ACTIVE_STORAGE_KEY);
      return raw ? (JSON.parse(raw) as ActiveWorkoutState) : null;
    } catch {
      return null;
    }
  });

  useEffect(() => {
    ensureSettings();
  }, []);

  // Auto-persist active workout so accidental page refresh never loses progress
  useEffect(() => {
    try {
      if (activeWorkout) {
        localStorage.setItem(ACTIVE_STORAGE_KEY, JSON.stringify(activeWorkout));
      } else {
        localStorage.removeItem(ACTIVE_STORAGE_KEY);
      }
    } catch {
      // Ignore storage quota errors
    }
  }, [activeWorkout]);

  const routines = useLiveQuery(() => db.routines.orderBy('order').toArray(), []) ?? [];
  const exercises = useLiveQuery(() => db.exercises.toArray(), []) ?? [];
  const sessions = useLiveQuery(() => db.sessions.toArray(), []) ?? [];
  const settings = useLiveQuery(() => db.settings.get('default'), []) ?? DEFAULT_SETTINGS;

  const handleStartRoutine = async (routine: Routine) => {
    const allEx = await db.exercises.toArray();
    const byId = Object.fromEntries(allEx.map((e) => [e.id, e]));

    const entries = await Promise.all(
      routine.items.map(async (item) => {
        const ex = byId[item.exerciseId] ?? {
          id: item.exerciseId,
          name: item.exerciseName,
          defaultMode: item.mode,
          trackLoad: item.trackLoad,
          defaultRestSec: item.restSec,
          defaultBlockSec: item.blockTargetSec,
          defaultRecipe: item.recipe,
          cue: item.cue,
          createdAt: Date.now(),
          lastUsedAt: Date.now()
        };
        return buildEntryFromExercise(ex, item);
      })
    );

    setActiveWorkout({
      routineId: routine.id,
      routineName: routine.name,
      memo: routine.memo,
      startedAt: Date.now(),
      originalItemsSnapshot: routine.items,
      entries
    });
  };

  const handleStartBlank = () => {
    setActiveWorkout({
      routineName: '自由训练',
      startedAt: Date.now(),
      entries: []
    });
  };

  if (activeWorkout) {
    return (
      <WorkoutView
        workout={activeWorkout}
        exercises={exercises}
        settings={settings}
        onChange={setActiveWorkout}
        onFinish={() => {
          setActiveWorkout(null);
          setTab('history');
        }}
        onDiscard={() => setActiveWorkout(null)}
      />
    );
  }

  return (
    <div className="min-h-screen bg-[#09090B] text-[#F4F4F5]">
      {tab === 'train' && (
        <TrainTab
          routines={routines}
          exercises={exercises}
          onStartRoutine={handleStartRoutine}
          onStartBlank={handleStartBlank}
        />
      )}

      {tab === 'history' && <HistoryTab sessions={sessions} />}

      {tab === 'library' && (
        <LibraryTab exercises={exercises} sessions={sessions} settings={settings} />
      )}

      {/* Fixed Bottom 3-Tab Navigation */}
      <nav className="fixed bottom-0 inset-x-0 z-30 bg-[#0D0D10]/95 backdrop-blur-md border-t border-[#1E1E24] safe-bottom">
        <div className="max-w-lg mx-auto grid grid-cols-3 pt-2 pb-1">
          <button
            type="button"
            onClick={() => setTab('train')}
            className={`flex flex-col items-center gap-1 py-1 text-xs font-semibold transition ${
              tab === 'train' ? 'text-[#C8FF00]' : 'text-[#71717A] hover:text-[#A1A1AA]'
            }`}
          >
            <Zap className={`w-5 h-5 ${tab === 'train' ? 'fill-current' : ''}`} />
            <span>开练</span>
          </button>

          <button
            type="button"
            onClick={() => setTab('history')}
            className={`flex flex-col items-center gap-1 py-1 text-xs font-semibold transition ${
              tab === 'history' ? 'text-[#C8FF00]' : 'text-[#71717A] hover:text-[#A1A1AA]'
            }`}
          >
            <BarChart3 className="w-5 h-5" />
            <span>历史</span>
          </button>

          <button
            type="button"
            onClick={() => setTab('library')}
            className={`flex flex-col items-center gap-1 py-1 text-xs font-semibold transition ${
              tab === 'library' ? 'text-[#C8FF00]' : 'text-[#71717A] hover:text-[#A1A1AA]'
            }`}
          >
            <List className="w-5 h-5" />
            <span>动作库</span>
          </button>
        </div>
      </nav>
    </div>
  );
}

export default App;
