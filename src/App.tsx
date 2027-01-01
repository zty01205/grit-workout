import React, { useLayoutEffect, useEffect, useRef, useState } from 'react';
import { App as CapApp } from '@capacitor/app';
import { useLiveQuery } from 'dexie-react-hooks';
import { BarChart3, List, Zap } from 'lucide-react';
import { db, DEFAULT_SETTINGS, ensureSettings } from './db/database';
import type { ActiveWorkoutState, Routine } from './types';
import { buildEntryFromExercise } from './utils/workoutBuilder';
import { dispatchBackAction } from './utils/backStack';
import { TrainTab } from './components/TrainTab';
import { ResumeWorkout } from './components/ResumeWorkout';
import { WorkoutView } from './components/WorkoutView';
import { HistoryTab } from './components/HistoryTab';
import { LibraryTab } from './components/LibraryTab';

const ACTIVE_STORAGE_KEY = 'grit_active_workout_v1';

type TabKey = 'train' | 'history' | 'library';

export function App() {
  const [tab, setTab] = useState<TabKey>('train');
  const [collapsed, setCollapsed] = useState(false);
  const workoutScroll = useRef(0);
  const [savedAt, setSavedAt] = useState<number>();
  const tabRef = useRef<TabKey>(tab);
  tabRef.current = tab;
  const [exitToastVisible, setExitToastVisible] = useState(false);
  const lastBackPressRef = useRef<number>(0);
  const [activeWorkout, setActiveWorkout] = useState<ActiveWorkoutState | null>(() => {
    try {
      const raw = localStorage.getItem(ACTIVE_STORAGE_KEY);
      if (!raw) return null;
      const state = JSON.parse(raw) as ActiveWorkoutState;
      // Older drafts did not identify the plan row behind each set.
      if (state.originalItemsSnapshot && !state.entries.some(e => e.routineItemId) && !state.version) {
        const remaining = [...state.originalItemsSnapshot];
        for (const e of state.entries) {
          const index = remaining.findIndex(it => it.exerciseId === e.exerciseId);
          if (index < 0) continue;
          const [item] = remaining.splice(index,1);
          e.routineItemId = item.id;
          (e.sets ?? e.rounds)?.forEach((r,i) => { if (i < item.targetSets) r.planIndex = i; });
        }
      }
      return { ...state, version: 2 };
    } catch {
      return null;
    }
  });

  const expanded = !!activeWorkout && !collapsed;
  useLayoutEffect(() => {
    if (!activeWorkout) workoutScroll.current = 0;
    window.scrollTo(0, expanded ? workoutScroll.current : 0);
  }, [tab, expanded, activeWorkout?.startedAt]);

  const minimize = () => {
    workoutScroll.current = window.scrollY;
    setCollapsed(true);
  };
  const resume = () => setCollapsed(false);

  useEffect(() => {
    ensureSettings();
  }, []);

  // Intercept Android hardware / edge-swipe back button
  useEffect(() => {
    let cleanup: (() => void) | undefined;
    let disposed = false;
    let toastTimer: number | undefined;

    CapApp.addListener('backButton', () => {
      // 1. Let active modal / sub-view / active workout handle back first
      if (dispatchBackAction()) return;

      // 2. If on secondary tab, return to home "train" tab
      if (tabRef.current !== 'train') {
        setTab('train');
        return;
      }

      // 3. On home root tab: require double back within 2s to exit
      const now = Date.now();
      if (now - lastBackPressRef.current < 2000) {
        CapApp.exitApp();
      } else {
        lastBackPressRef.current = now;
        setExitToastVisible(true);
        window.clearTimeout(toastTimer);
        toastTimer = window.setTimeout(() => setExitToastVisible(false), 2000);
      }
    })
      .then((handle) => {
        if (disposed) void handle.remove();
        else cleanup = () => handle.remove();
      })
      .catch(() => {
        // Running in standard web browser without Capacitor native bridge
      });

    return () => {
      disposed = true;
      window.clearTimeout(toastTimer);
      cleanup?.();
    };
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
    if (activeWorkout) return resume();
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
          createdAt: Date.now(),
          lastUsedAt: Date.now()
        };
        return buildEntryFromExercise(ex, item);
      })
    );

    setActiveWorkout({
      version: 2,
      routineId: routine.id,
      routineName: routine.name,
      startedAt: Date.now(),
      originalItemsSnapshot: routine.items,
      entries
    });
  };

  const handleStartBlank = () => {
    if (activeWorkout) return resume();
    setActiveWorkout({
      routineName: '自由训练',
      startedAt: Date.now(),
      entries: []
    });
  };

  return (
    <div className="min-h-screen bg-[#09090B] text-[#F4F4F5]">
      {activeWorkout && (
        <div hidden={collapsed}>
          <WorkoutView
            workout={activeWorkout}
            minimized={collapsed}
            onMinimize={minimize}
            exercises={exercises}
            settings={settings}
            onChange={setActiveWorkout}
            sessions={sessions}
            onFinish={(session) => {
              setSavedAt(session.startedAt);
              setActiveWorkout(null);
              setTab('history');
            }}
            onDiscard={() => { setActiveWorkout(null); setTab('train'); }}
          />
        </div>
      )}
      {!expanded && <div className={activeWorkout ? 'pb-20' : ''}>
        {tab === 'train' && (
          <TrainTab
            routines={routines}
            exercises={exercises}
            activeWorkout={activeWorkout}
            onStartRoutine={handleStartRoutine}
            onStartBlank={handleStartBlank}
          />
        )}

        {tab === 'history' && <HistoryTab sessions={sessions} savedAt={savedAt} />}

        {tab === 'library' && (
          <LibraryTab activeWorkout={activeWorkout} exercises={exercises} sessions={sessions} settings={settings} />
        )}

        {/* Exit Confirmation Toast on Home Root */}
        {exitToastVisible && (
          <div className="fixed bottom-24 inset-x-0 z-50 flex justify-center pointer-events-none px-4">
            <div className="px-4 py-2 rounded-full bg-[#1E1E26] border border-[#32323E] text-xs font-medium text-[#F4F4F5] shadow-xl animate-slide-up">
              再按一次返回退出 GRIT
            </div>
          </div>
        )}

        {/* Fixed Bottom 3-Tab Navigation */}
        <nav className="fixed bottom-0 inset-x-0 z-30 bg-[#0D0D10]/95 backdrop-blur-md border-t border-[#1E1E24] safe-bottom">
          {activeWorkout && <ResumeWorkout workout={activeWorkout} onResume={resume} />}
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
              onClick={() => { setSavedAt(undefined); setTab('history'); }}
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
      </div>}
    </div>
  );
}

export default App;
