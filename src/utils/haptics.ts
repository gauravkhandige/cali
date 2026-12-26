/**
 * Minimal zero-dependency haptic feedback helper.
 * Safe to import and invoke in Node/Vitest and browsers without vibration support.
 */

export function tickHaptic(durationMs: number = 12): void {
  if (
    typeof navigator === 'undefined' ||
    typeof navigator.vibrate !== 'function'
  ) {
    return;
  }

  try {
    navigator.vibrate(durationMs);
  } catch {
    // Ignore unsupported or gesture-blocked vibration errors.
  }
}
