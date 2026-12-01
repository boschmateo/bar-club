/**
 * Synthesized Web Audio cues for the 60-second Dead Hang timer.
 * Requires zero external audio assets and respects browser autoplay rules.
 */

let audioCtx: AudioContext | null = null;

function getContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!audioCtx) {
    audioCtx = new Ctx();
  }
  if (audioCtx.state === 'suspended') {
    void audioCtx.resume();
  }
  return audioCtx;
}

function playTone(frequency: number, durationSec: number, gainPeak = 0.14, delaySec = 0): void {
  const ctx = getContext();
  if (!ctx) return;

  const now = ctx.currentTime + delaySec;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();

  osc.type = 'sine';
  osc.frequency.setValueAtTime(frequency, now);

  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(gainPeak, now + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

  osc.connect(gain);
  gain.connect(ctx.destination);

  osc.start(now);
  osc.stop(now + durationSec + 0.02);
}

export function playTimerCue(kind: 'start' | 'halfway' | 'tick' | 'complete'): void {
  try {
    if (kind === 'start') {
      playTone(587.33, 0.11, 0.1); // D5 crisp start pip
    } else if (kind === 'halfway') {
      playTone(659.25, 0.1, 0.1);
      playTone(880, 0.12, 0.1, 0.11);
    } else if (kind === 'tick') {
      playTone(523.25, 0.07, 0.08); // C5 countdown tick
    } else if (kind === 'complete') {
      playTone(659.25, 0.14, 0.14, 0); // E5
      playTone(783.99, 0.14, 0.14, 0.11); // G5
      playTone(1046.5, 0.34, 0.16, 0.22); // C6 bell
    }
  } catch {
    // Ignore audio errors on restricted environments.
  }
}

/**
 * Lightweight tactile haptic feedback on devices supporting the Vibration API.
 * Gracefully no-ops on iOS Safari and desktop browsers.
 */
export function triggerHaptic(kind: 'tap' | 'success' | 'sweep' = 'tap'): void {
  try {
    if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return;
    if (kind === 'tap') navigator.vibrate(10);
    else if (kind === 'success') navigator.vibrate([12, 35, 18]);
    else if (kind === 'sweep') navigator.vibrate([15, 40, 20, 40, 28]);
  } catch {
    // Ignore unsupported vibration environments.
  }
}
