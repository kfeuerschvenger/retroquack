/** The part of an `AudioContext` that the gong needs, so that a test can give its own. */
export type GongContext = Pick<AudioContext, 'state' | 'currentTime' | 'destination' | 'resume' | 'createGain' | 'createOscillator' | 'createDynamicsCompressor'>;

/**
 * The waves of the gong. The frequencies are not multiples of each other, which is what makes it sound like struck metal and not like a note. The higher waves of the body rise later, which is the bloom of a large gong, and the decay ends far below hearing, so the body is heard for some six seconds. The last wave is the knock of the beater. The waves above 100 Hz carry the sound on small speakers, which barely play the lowest one.
 */
export const GONG_PARTIALS = [
  { type: 'sine', frequency: 82, gain: 0.4, attackSeconds: 0.03, decaySeconds: 9 },
  { type: 'sine', frequency: 123, gain: 0.3, attackSeconds: 0.08, decaySeconds: 8.5 },
  { type: 'sine', frequency: 167, gain: 0.25, attackSeconds: 0.18, decaySeconds: 7.5 },
  { type: 'sine', frequency: 238, gain: 0.18, attackSeconds: 0.3, decaySeconds: 6 },
  { type: 'sine', frequency: 321, gain: 0.12, attackSeconds: 0.45, decaySeconds: 4.5 },
  { type: 'sine', frequency: 457, gain: 0.08, attackSeconds: 0.6, decaySeconds: 3.5 },
  { type: 'triangle', frequency: 690, gain: 0.3, attackSeconds: 0.002, decaySeconds: 0.12 },
] as const;

/** An exponential ramp cannot reach zero, and this is too quiet to hear. */
const SILENCE = 0.0001;
/** Loud enough for a noisy room. The waves together can pass full scale, which the limiter after this gain holds back. */
export const OUTPUT_GAIN = 0.85;
/** A compressor set as a limiter, which keeps the peaks from clipping. */
export const LIMITER = { threshold: -6, knee: 0, ratio: 20, attack: 0.003, release: 0.25 } as const;
const STORAGE_KEY = 'retroquack.soundMuted';

/** Sound is on unless this browser muted it. A browser that refuses storage starts with sound. */
export function recallMuted(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

/** Saves the choice. Without storage it lasts as long as the page. */
export function rememberMuted(muted: boolean): void {
  try {
    localStorage.setItem(STORAGE_KEY, String(muted));
  } catch {
    // The toggle works without it.
  }
}

/** A context of the browser, or `null` where there is no Web Audio. */
export function browserContext(): GongContext | null {
  return typeof AudioContext === 'undefined' ? null : new AudioContext();
}

/**
 * The only sound of the office: a synthesised gong, and whether this browser muted it. Nothing here throws, because a browser without sound must work the same.
 */
export class GongSound {
  private readonly createContext: () => GongContext | null;
  private context: GongContext | null = null;
  private output: GainNode | null = null;
  private muted = recallMuted();
  private readonly listeners = new Set<() => void>();

  constructor(createContext: () => GongContext | null = browserContext) {
    this.createContext = createContext;
  }

  getMuted = (): boolean => this.muted;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /** Mutes or unmutes, which also silences a gong that is still ringing. */
  setMuted(muted: boolean): void {
    this.muted = muted;
    rememberMuted(muted);
    if (this.output) {this.output.gain.value = muted ? 0 : OUTPUT_GAIN;}
    for (const listener of this.listeners) {
      listener();
    }
  }

  /** Browsers only let a page sound after a gesture of the person, so this runs from one. It creates the single context and resumes it whenever it is not running, which covers a suspended one and the interrupted one of Safari. */
  unlock(): void {
    try {
      this.context ??= this.createContext();
      if (this.context && this.context.state !== 'running') {
        this.context.resume().catch(() => {});
      }
    } catch {
      // Without sound the gong is silent.
    }
  }

  /** Rings the gong once, unless it is muted or the browser does not let the page sound. A strike that cannot be heard now is dropped, not played later. */
  strike(): void {
    const { context } = this;
    if (this.muted || context?.state !== 'running') {return;}
    try {
      if (!this.output) {
        this.output = context.createGain();
        this.output.gain.value = OUTPUT_GAIN;
        const limiter = context.createDynamicsCompressor();
        for (const [name, value] of Object.entries(LIMITER)) {
          limiter[name as keyof typeof LIMITER].value = value;
        }
        this.output.connect(limiter);
        limiter.connect(context.destination);
      }
      const start = context.currentTime;
      for (const { type, frequency, gain, attackSeconds, decaySeconds } of GONG_PARTIALS) {
        const oscillator = context.createOscillator();
        const envelope = context.createGain();
        oscillator.type = type;
        oscillator.frequency.value = frequency;
        envelope.gain.setValueAtTime(SILENCE, start);
        envelope.gain.linearRampToValueAtTime(gain, start + attackSeconds);
        envelope.gain.exponentialRampToValueAtTime(SILENCE, start + decaySeconds);
        oscillator.connect(envelope);
        envelope.connect(this.output);
        oscillator.start(start);
        oscillator.stop(start + decaySeconds);
      }
    } catch {
      // Without sound the gong is silent.
    }
  }
}

/** The gong of this page. */
export const gongSound = new GongSound();

/** Unlocks the sound on clicks and keys, and returns how to stop. It listens before the page can stop the event, and stays, because not every key counts as a gesture for the browser. */
export function unlockOnGesture(sound: GongSound, target: EventTarget): () => void {
  const unlock = () => sound.unlock();
  // A touch only counts as a gesture when the finger lifts.
  const events = ['pointerdown', 'pointerup', 'keydown'];
  for (const type of events) {
    target.addEventListener(type, unlock, true);
  }
  return () => {
    for (const type of events) {
      target.removeEventListener(type, unlock, true);
    }
  };
}
