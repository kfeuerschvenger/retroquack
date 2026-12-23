import { isPrivateWriting, type OfficeRoomState, type Phase } from '@retroquack/shared';

/** What an element asks to do. A new element adds its kind here. */
export type ChaosKind = 'redButton' | 'throwable' | 'duckRelease' | 'coffee' | 'chair' | 'show';

/** The kinds that are refused while people write privately, so that nothing distracts from it. */
const QUIET_WHILE_WRITING: ReadonlySet<ChaosKind> = new Set(['redButton', 'throwable', 'duckRelease']);

/** The shortest time between two changes of focus mode for the whole room, so that a role passed around cannot make it flicker. */
const ROOM_FOCUS_GAP_MS = 500;

/**
 * The switches that all the office chaos obeys. It holds focus mode, which lives in the room state only, so a restart starts without it. Every element asks `allowed` before it acts, and registers with `onQuiet` how to stop what it already started.
 */
export class ChaosDesk {
  private readonly state: OfficeRoomState;
  private readonly phase: () => Phase | undefined;
  private readonly now: () => number;
  private readonly quietHooks: (() => void)[] = [];
  private openAt = 0;

  constructor(state: OfficeRoomState, phase: () => Phase | undefined, now: () => number) {
    this.state = state;
    this.phase = phase;
    this.now = now;
  }

  /** Whether an element may act now: never in focus mode, and some kinds not during private writing either. */
  allowed(kind: ChaosKind): boolean {
    if (this.state.chaos.focus) {return false;}
    return !(QUIET_WHILE_WRITING.has(kind) && isPrivateWriting(this.phase() ?? null));
  }

  /** Registers how one element stops at once. It runs each time focus mode turns on. */
  onQuiet(quiet: () => void): void {
    this.quietHooks.push(quiet);
  }

  /** A request to turn focus mode on or off, which the room-wide gap may refuse. Asking for what is already so changes nothing. It answers whether focus mode changed. */
  setFocus(focus: boolean): boolean {
    if (this.state.chaos.focus === focus || this.now() < this.openAt) {return false;}
    this.openAt = this.now() + ROOM_FOCUS_GAP_MS;
    this.apply(focus);
    return true;
  }

  /** Ends focus mode at once, whatever the gap, for when nobody is left who could end it. */
  endFocus(): void {
    if (this.state.chaos.focus) {this.apply(false);}
  }

  /** The hooks run in the same tick as the change, so one patch carries focus mode together with everything that it stopped. */
  private apply(focus: boolean): void {
    this.state.chaos.focus = focus;
    if (!focus) {return;}
    for (const quiet of this.quietHooks) {
      quiet();
    }
  }
}
