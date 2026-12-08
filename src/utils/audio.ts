let audioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!audioCtx) audioCtx = new Ctx();
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

/**
 * Unlock iOS Safari Web Audio on user gesture.
 */
export function primeAudio(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  if (ctx.state === 'suspended') {
    ctx.resume().catch(() => {});
  }
}

export function playTone(
  freq = 880,
  durationMs = 120,
  gainValue = 0.16
): void {
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, ctx.currentTime);
    gain.gain.setValueAtTime(gainValue, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + durationMs / 1000);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + durationMs / 1000);
  } catch {
    // Ignore audio failures when blocked by browser autoplay policy
  }
}

export function playTickBeep(soundEnabled: boolean): void {
  if (!soundEnabled) return;
  playTone(660, 90, 0.12);
}

export function playCompleteBeep(
  soundEnabled: boolean,
  vibrateEnabled: boolean
): void {
  if (soundEnabled) {
    playTone(880, 140, 0.22);
    setTimeout(() => playTone(1174, 220, 0.24), 170);
  }
  if (vibrateEnabled && typeof navigator !== 'undefined' && 'vibrate' in navigator) {
    try {
      navigator.vibrate([120, 80, 160]);
    } catch {
      // Ignore on iOS Safari
    }
  }
}

export function playGoBeep(
  soundEnabled: boolean,
  vibrateEnabled: boolean
): void {
  if (soundEnabled) {
    playTone(1046, 220, 0.22);
  }
  if (vibrateEnabled && typeof navigator !== 'undefined' && 'vibrate' in navigator) {
    try {
      navigator.vibrate(100);
    } catch {
      // Ignore
    }
  }
}

/**
 * Request Screen Wake Lock so the phone stays awake during workouts.
 */
export async function requestWakeLock(): Promise<WakeLockSentinel | null> {
  try {
    if ('wakeLock' in navigator && navigator.wakeLock) {
      return await navigator.wakeLock.request('screen');
    }
  } catch {
    // Ignore if unsupported or battery saver blocks it
  }
  return null;
}
