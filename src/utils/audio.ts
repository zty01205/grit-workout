let audioCtx: AudioContext | null = null;
let lastImmediateKey = '';
let lastImmediateAt = 0;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!audioCtx) audioCtx = new Ctx();
  return audioCtx;
}

/**
 * Unlock Safari / Android WebView Web Audio on user gesture.
 */
export function primeAudio(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  if (ctx.state === 'suspended') {
    ctx.resume().catch(() => {});
  }
}

function schedulePing(
  ctx: AudioContext,
  freq: number,
  durationMs: number,
  gainValue: number,
  delayMs: number
): void {
  const startAt = ctx.currentTime + delayMs / 1000;
  const durSec = durationMs / 1000;
  const endAt = startAt + durSec;

  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(freq, startAt);

  // Clickless 6ms fade-in -> full sustain plateau -> crisp 25ms release
  gain.gain.setValueAtTime(0.0001, startAt);
  gain.gain.linearRampToValueAtTime(gainValue, startAt + 0.006);
  gain.gain.setValueAtTime(gainValue, Math.max(startAt + 0.01, endAt - 0.025));
  gain.gain.exponentialRampToValueAtTime(0.0001, endAt);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(startAt);
  osc.stop(endAt + 0.015);
}

/**
 * Ultra-clean, loud pure-sine ping (Apple Watch / Xunji minimalist style).
 * Ensures suspended AudioContext is resumed BEFORE scheduling so long rests
 * never drop the finish chime.
 */
export function playCleanPing(
  freq = 1174.66,
  durationMs = 150,
  gainValue = 1.0,
  delayMs = 0
): void {
  try {
    if (delayMs === 0) {
      const now = Date.now();
      const key = `${freq}_${durationMs}`;
      if (key === lastImmediateKey && now - lastImmediateAt < 60) {
        return; // Prevent StrictMode or duplicate-tick amplitude stacking
      }
      lastImmediateKey = key;
      lastImmediateAt = now;
    }
    const ctx = getAudioContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      ctx
        .resume()
        .then(() => schedulePing(ctx, freq, durationMs, gainValue, delayMs))
        .catch(() => {});
    } else {
      schedulePing(ctx, freq, durationMs, gainValue, delayMs);
    }
  } catch {
    // Ignore audio failures when blocked by browser autoplay policy
  }
}

/**
 * Crisp countdown tick (3, 2, 1) — clean 880Hz
 */
export function playTickBeep(soundEnabled: boolean): void {
  if (!soundEnabled) return;
  playCleanPing(880, 85, 0.88, 0);
}

/**
 * Crisp start ping ("GO!") — bright 1175Hz
 */
export function playGoBeep(
  soundEnabled: boolean,
  vibrateEnabled: boolean
): void {
  if (soundEnabled) {
    playCleanPing(1174.66, 220, 1.0, 0);
  }
  if (vibrateEnabled && typeof navigator !== 'undefined' && 'vibrate' in navigator) {
    try {
      navigator.vibrate(140);
    } catch {
      // Ignore
    }
  }
}

/**
 * Minimalist high-loudness double-ping ("ding - ding!") — same crisp 1175Hz
 */
export function playCompleteBeep(
  soundEnabled: boolean,
  vibrateEnabled: boolean
): void {
  if (soundEnabled) {
    playCleanPing(1174.66, 140, 1.0, 0);
    playCleanPing(1174.66, 200, 1.0, 230);
  }
  if (vibrateEnabled && typeof navigator !== 'undefined' && 'vibrate' in navigator) {
    try {
      navigator.vibrate([160, 90, 240]);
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
