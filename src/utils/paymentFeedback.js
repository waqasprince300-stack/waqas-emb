/**
 * 0 KB Web Audio API soft confirmation chime + non-blocking celebration pill pub/sub.
 * Synthesizes a warm, pleasant ~200ms 2-note chime (JazzCash / Apple Pay style)
 * with zero network download, instant offline playback, and user-persisted mute preference.
 */

const SOUND_MUTE_STORAGE_KEY = 'sg_payment_sound_muted_v1';

const muteListeners = new Set();
const celebrationListeners = new Set();
let sharedAudioCtx = null;
let audioGestureUnlocked = false;
let celebrationSeq = 0;

export function isPaymentSoundMuted() {
  try {
    return localStorage.getItem(SOUND_MUTE_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function setPaymentSoundMuted(muted) {
  const next = Boolean(muted);
  try {
    if (next) {
      localStorage.setItem(SOUND_MUTE_STORAGE_KEY, '1');
    } else {
      localStorage.removeItem(SOUND_MUTE_STORAGE_KEY);
    }
  } catch {
    // ignore storage quota / privacy mode errors
  }
  for (const fn of muteListeners) {
    try {
      fn(next);
    } catch {
      // ignore
    }
  }
  return next;
}

export function togglePaymentSoundMuted() {
  const next = setPaymentSoundMuted(!isPaymentSoundMuted());
  if (!next) {
    playPaymentSuccessChime();
  }
  return next;
}

export function subscribePaymentSoundMuted(listener) {
  if (typeof listener !== 'function') return () => {};
  muteListeners.add(listener);
  return () => {
    muteListeners.delete(listener);
  };
}

function getAudioContext() {
  if (typeof window === 'undefined') return null;
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return null;
  if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
    sharedAudioCtx = new Ctx();
  }
  return sharedAudioCtx;
}

/**
 * Unlocks Web Audio on the user's first tap/click/keypress so incoming real-time Socket.io
 * `payment_recorded` notifications for Party Users can play the soft chime reliably on mobile/desktop.
 */
function ensureAudioUnlockOnFirstGesture() {
  if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return;
  const unlockEvents = ['pointerdown', 'touchstart', 'keydown'];
  const unlock = () => {
    if (audioGestureUnlocked) return;
    try {
      if (isPaymentSoundMuted()) return;
      const ctx = getAudioContext();
      if (!ctx) return;
      const finalize = () => {
        audioGestureUnlocked = true;
        for (const ev of unlockEvents) {
          window.removeEventListener(ev, unlock, true);
        }
      };
      if (ctx.state === 'suspended') {
        ctx.resume().then(finalize).catch(() => {});
      } else {
        finalize();
      }
      // 1-frame silent buffer unlocks iOS WebKit audio hardware with zero audible sound
      const buf = ctx.createBuffer(1, 1, 22050);
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.connect(ctx.destination);
      src.start(0);
    } catch {
      // ignore if browser blocks before valid gesture
    }
  };
  for (const ev of unlockEvents) {
    window.addEventListener(ev, unlock, { capture: true, passive: true });
  }
}

ensureAudioUnlockOnFirstGesture();

/**
 * Plays a soft, warm two-note major-fifth bell chime (D5 -> A5, ~-21 dB peak).
 * Never throws even if autoplay is restricted or Web Audio is unavailable.
 */
export function playPaymentSuccessChime() {
  if (isPaymentSoundMuted()) return false;

  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(16);
    }
  } catch {
    // ignore haptic errors
  }

  try {
    const ctx = getAudioContext();
    if (!ctx) return false;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }

    const now = ctx.currentTime;
    const notes = [
      { freq: 587.33, start: now, duration: 0.16, peak: 0.082 }, // D5 warm base
      { freq: 880.0, start: now + 0.082, duration: 0.26, peak: 0.095 }, // A5 clear fifth
    ];

    for (const n of notes) {
      const osc = ctx.createOscillator();
      const subOsc = ctx.createOscillator();
      const gain = ctx.createGain();
      const subGain = ctx.createGain();

      osc.type = 'sine';
      osc.frequency.setValueAtTime(n.freq, n.start);

      subOsc.type = 'triangle';
      subOsc.frequency.setValueAtTime(n.freq * 2, n.start);
      subGain.gain.setValueAtTime(0.14, n.start);

      gain.gain.setValueAtTime(0.0001, n.start);
      gain.gain.linearRampToValueAtTime(n.peak, n.start + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, n.start + n.duration);

      osc.connect(gain);
      subOsc.connect(subGain);
      subGain.connect(gain);
      gain.connect(ctx.destination);

      osc.start(n.start);
      subOsc.start(n.start);
      osc.stop(n.start + n.duration + 0.02);
      subOsc.stop(n.start + n.duration + 0.02);
    }
    return true;
  } catch {
    return false;
  }
}

export function subscribePaymentCelebration(listener) {
  if (typeof listener !== 'function') return () => {};
  celebrationListeners.add(listener);
  return () => {
    celebrationListeners.delete(listener);
  };
}

/**
 * Triggers the soft chime + floating animated checkmark celebration pill.
 * @param {{ title: string, subtitle?: string, playSound?: boolean, tone?: 'success' | 'amber' }} opts
 */
export function triggerPaymentCelebration(opts = {}) {
  const { title = 'Payment Saved', subtitle = '', playSound = true, tone = 'success' } = opts;
  if (playSound) {
    playPaymentSuccessChime();
  }
  const event = {
    id: ++celebrationSeq,
    title: String(title || 'Saved'),
    subtitle: String(subtitle || ''),
    tone: tone === 'amber' ? 'amber' : 'success',
  };
  for (const fn of celebrationListeners) {
    try {
      fn(event);
    } catch {
      // ignore
    }
  }
  return event;
}
