/**
 * Zero-dependency Web Audio API synthesizer, haptics, and Screen Wake Lock helpers.
 * Safe to import and invoke in non-browser environments (Node / Vitest).
 */

type AudioContextConstructor = new () => AudioContext;

interface WindowWithWebkitAudio {
  AudioContext?: AudioContextConstructor;
  webkitAudioContext?: AudioContextConstructor;
}

interface WakeLockLike {
  request: (type: 'screen') => Promise<WakeLockSentinel>;
}

interface ToneOptions {
  type?: OscillatorType;
  gain?: number;
  startOffsetSec?: number;
  endFreqHz?: number;
  attackSec?: number;
}

let audioContext: AudioContext | null = null;
let audioMuted = false;
let silentBufferPlayed = false;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') {
    return null;
  }

  if (audioContext && audioContext.state !== 'closed') {
    return audioContext;
  }

  const win = window as unknown as WindowWithWebkitAudio;
  const Ctor = win.AudioContext ?? win.webkitAudioContext;
  if (typeof Ctor !== 'function') {
    return null;
  }

  try {
    audioContext = new Ctor();
    silentBufferPlayed = false;
    return audioContext;
  } catch {
    return null;
  }
}

function getWakeLockApi(): WakeLockLike | null {
  if (typeof navigator === 'undefined') {
    return null;
  }

  const nav = navigator as { wakeLock?: WakeLockLike };
  if (!nav.wakeLock || typeof nav.wakeLock.request !== 'function') {
    return null;
  }

  return nav.wakeLock;
}

function playTone(
  freqHz: number,
  durationSec: number,
  options: ToneOptions = {}
): void {
  if (audioMuted) {
    return;
  }

  const ctx = getAudioContext();
  if (!ctx) {
    return;
  }

  try {
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }

    const startTime = ctx.currentTime + (options.startOffsetSec ?? 0);
    const attackSec = Math.min(options.attackSec ?? 0.008, durationSec * 0.4);
    const peakGain = options.gain ?? 0.14;
    const stopTime = startTime + durationSec;

    const oscillator = ctx.createOscillator();
    const gainNode = ctx.createGain();

    oscillator.type = options.type ?? 'sine';
    oscillator.frequency.setValueAtTime(freqHz, startTime);
    if (options.endFreqHz !== undefined) {
      oscillator.frequency.exponentialRampToValueAtTime(
        options.endFreqHz,
        stopTime
      );
    }

    gainNode.gain.setValueAtTime(0.0001, startTime);
    gainNode.gain.exponentialRampToValueAtTime(peakGain, startTime + attackSec);
    gainNode.gain.exponentialRampToValueAtTime(0.0001, stopTime);

    oscillator.connect(gainNode);
    gainNode.connect(ctx.destination);

    oscillator.onended = () => {
      oscillator.disconnect();
      gainNode.disconnect();
    };

    oscillator.start(startTime);
    oscillator.stop(stopTime + 0.02);
  } catch {
    // Ignore audio scheduling errors on restricted or torn-down contexts.
  }
}

/**
 * Enables or disables synthesized Web Audio playback.
 */
export function setAudioMuted(muted: boolean): void {
  audioMuted = muted;
}

/**
 * Returns whether synthesized Web Audio playback is currently muted.
 */
export function isAudioMuted(): boolean {
  return audioMuted;
}

/**
 * Lazily creates and unlocks the shared AudioContext on a user gesture.
 */
export function unlockAudio(): void {
  const ctx = getAudioContext();
  if (!ctx) {
    return;
  }

  try {
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }

    if (!silentBufferPlayed) {
      const buffer = ctx.createBuffer(1, 1, ctx.sampleRate || 22050);
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(ctx.destination);
      source.onended = () => {
        source.disconnect();
      };
      source.start(0);
      silentBufferPlayed = true;
    }
  } catch {
    // Ignore unlock failures when browser autoplay policy rejects playback.
  }
}

/**
 * Plays a short crisp beep for 3-2-1 prep, or a brighter higher tone on GO.
 */
export function playCountdownBeep(isGo: boolean = false): void {
  if (isGo) {
    playTone(1046.5, 0.22, { type: 'triangle', gain: 0.18, attackSec: 0.006 });
    return;
  }

  playTone(660, 0.11, { type: 'sine', gain: 0.13, attackSec: 0.006 });
}

/**
 * Plays a subtle tick on every 5-second mark during an isometric hold.
 */
export function playHoldTick(elapsedSec: number): void {
  if (!Number.isFinite(elapsedSec)) {
    return;
  }

  const wholeSec = Math.floor(elapsedSec);
  if (wholeSec <= 0 || wholeSec % 5 !== 0) {
    return;
  }

  const freqHz = wholeSec % 10 === 0 ? 587.33 : 493.88;
  playTone(freqHz, 0.055, { type: 'sine', gain: 0.08, attackSec: 0.004 });
}

/**
 * Plays an ascending dual-tone chime when a rest timer completes.
 */
export function playRestCompleteChime(): void {
  playTone(523.25, 0.18, {
    type: 'sine',
    gain: 0.15,
    startOffsetSec: 0,
    attackSec: 0.01,
  });
  playTone(783.99, 0.32, {
    type: 'sine',
    gain: 0.17,
    startOffsetSec: 0.14,
    attackSec: 0.01,
  });
}

/**
 * Plays a soft confirmation blip and triggers a brief haptic pulse.
 */
export function playSetCompleteFeedback(): void {
  playTone(587.33, 0.12, {
    type: 'sine',
    gain: 0.12,
    endFreqHz: 783.99,
    attackSec: 0.006,
  });
  vibrate(18);
}

/**
 * Safely triggers device vibration when supported by the browser.
 */
export function vibrate(pattern: number | number[] = 18): void {
  if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') {
    return;
  }

  try {
    navigator.vibrate(pattern);
  } catch {
    // Ignore unsupported or gesture-blocked vibration errors.
  }
}

/**
 * Returns whether the Screen Wake Lock API is available in this runtime.
 */
export function isWakeLockSupported(): boolean {
  return getWakeLockApi() !== null;
}

/**
 * Requests a screen wake lock so the display stays awake during timers.
 */
export async function requestWakeLock(): Promise<WakeLockSentinel | null> {
  const api = getWakeLockApi();
  if (!api) {
    return null;
  }

  try {
    return await api.request('screen');
  } catch {
    return null;
  }
}

/**
 * Releases a previously acquired screen wake lock sentinel if still active.
 */
export async function releaseWakeLock(
  sentinel: WakeLockSentinel | null
): Promise<void> {
  if (!sentinel || sentinel.released) {
    return;
  }

  try {
    await sentinel.release();
  } catch {
    // Ignore errors when the sentinel was already released by the OS/tab.
  }
}
