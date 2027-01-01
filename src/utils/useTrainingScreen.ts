import { useEffect } from 'react';
import { Capacitor, registerPlugin } from '@capacitor/core';
import { requestWakeLock } from './audio';

const screen = registerPlugin<{ setActive(options: { active: boolean }): Promise<void> }>('TrainingScreen');

// The workout stays mounted while browsing other tabs. Only its lifetime controls the screen.
export function useTrainingScreen() {
  useEffect(() => {
    let disposed = false;
    let pending = false;
    let lock: WakeLockSentinel | null = null;
    let native = Capacitor.isPluginAvailable('TrainingScreen');

    async function acquire() {
      if (disposed || native || pending || document.hidden || (lock && !lock.released)) return;
      pending = true;
      const result = await requestWakeLock();
      pending = false;
      if (!result) return;
      if (disposed || document.hidden) {
        void result.release().catch(() => {});
        return;
      }
      lock = result;
      result.addEventListener('release', () => { if (lock === result) lock = null; });
    }

    if (native) {
      void screen.setActive({ active: true }).catch(() => {
        native = false;
        void acquire();
      });
    } else {
      void acquire();
    }
    document.addEventListener('visibilitychange', acquire);
    window.addEventListener('pageshow', acquire);
    return () => {
      disposed = true;
      document.removeEventListener('visibilitychange', acquire);
      window.removeEventListener('pageshow', acquire);
      if (native) void screen.setActive({ active: false }).catch(() => {});
      void lock?.release().catch(() => {});
    };
  }, []);
}
