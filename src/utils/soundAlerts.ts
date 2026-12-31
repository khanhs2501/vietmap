export type NavChimeKind =
  | 'turn'
  | 'camera'
  | 'toll'
  | 'overspeed'
  | 'arrive'
  | 'reroute'
  | 'hazard';

let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;
  if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
    sharedAudioCtx = new AudioCtx();
  }
  return sharedAudioCtx;
}

/**
 * Unlock shared Web Audio context on first user gesture (safe on mobile Safari/Chrome).
 */
export function unlockAudio(): void {
  try {
    const ctx = getAudioContext();
    if (ctx && ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
  } catch {
    // Ignore audio initialization failures
  }
}

const CHIME_PATTERNS: Record<NavChimeKind, Array<{ freq: number; dur: number; delay: number; gain?: number }>> = {
  turn: [
    { freq: 587, dur: 0.09, delay: 0, gain: 0.06 },
    { freq: 784, dur: 0.14, delay: 0.09, gain: 0.06 },
  ],
  camera: [
    { freq: 920, dur: 0.08, delay: 0, gain: 0.07 },
    { freq: 920, dur: 0.08, delay: 0.12, gain: 0.07 },
    { freq: 1175, dur: 0.14, delay: 0.24, gain: 0.07 },
  ],
  toll: [
    { freq: 659, dur: 0.1, delay: 0, gain: 0.06 },
    { freq: 988, dur: 0.16, delay: 0.1, gain: 0.06 },
  ],
  overspeed: [
    { freq: 880, dur: 0.12, delay: 0, gain: 0.09 },
    { freq: 660, dur: 0.18, delay: 0.13, gain: 0.09 },
  ],
  arrive: [
    { freq: 523, dur: 0.1, delay: 0, gain: 0.07 },
    { freq: 659, dur: 0.1, delay: 0.1, gain: 0.07 },
    { freq: 784, dur: 0.22, delay: 0.2, gain: 0.07 },
  ],
  reroute: [
    { freq: 520, dur: 0.1, delay: 0, gain: 0.06 },
    { freq: 440, dur: 0.16, delay: 0.11, gain: 0.06 },
  ],
  hazard: [
    { freq: 740, dur: 0.11, delay: 0, gain: 0.08 },
    { freq: 554, dur: 0.14, delay: 0.12, gain: 0.08 },
  ],
};

export function playNavChime(kind: NavChimeKind): void {
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
    const notes = CHIME_PATTERNS[kind];
    const startAt = ctx.currentTime;
    for (const note of notes) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = kind === 'overspeed' || kind === 'camera' ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(note.freq, startAt + note.delay);
      const peak = note.gain ?? 0.07;
      gain.gain.setValueAtTime(0.001, startAt + note.delay);
      gain.gain.linearRampToValueAtTime(peak, startAt + note.delay + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, startAt + note.delay + note.dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(startAt + note.delay);
      osc.stop(startAt + note.delay + note.dur + 0.02);
    }
  } catch {
    // Ignore Web Audio autoplay restrictions gracefully
  }
}

export function hasVietnameseVoice(): boolean {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return false;
  try {
    return window.speechSynthesis.getVoices().some((v) => /^vi($|[-_])/i.test(v.lang));
  } catch {
    return false;
  }
}

export function speakVietnamese(text: string, fallbackChime?: NavChimeKind): void {
  const canSpeak = typeof window !== 'undefined' && 'speechSynthesis' in window;
  if (!canSpeak) {
    if (fallbackChime) playNavChime(fallbackChime);
    return;
  }
  try {
    const voices = window.speechSynthesis.getVoices();
    const viVoice = voices.find((v) => /^vi($|[-_])/i.test(v.lang));
    if (!viVoice && fallbackChime) {
      playNavChime(fallbackChime);
      return;
    }
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = 'vi-VN';
    if (viVoice) utter.voice = viVoice;
    utter.rate = 1.04;
    window.speechSynthesis.speak(utter);
  } catch {
    if (fallbackChime) playNavChime(fallbackChime);
  }
}
