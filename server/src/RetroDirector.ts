import { documentText, hasVisibleText, isPhase, neighbourPhase, REFUSAL, SPRINT_MAX, type OfficeRoomState, type Phase, type ReadyMark, type Region, type RichDocument } from '@retroquack/shared';
import type { RetroRecord, Storage } from './storage/Storage.ts';

const MINUTE_MS = 60_000;

export interface NewRetroRequest {
  title: RichDocument;
  /** A subtitle without any text is no subtitle. */
  subtitle?: RichDocument | undefined;
  sprint?: number | undefined;
}

/**
 * Runs the lifecycle of the open retro: its phases, its timer and the marks of the people. The database is written first, and the shared state follows, so what everybody sees is never ahead of what survives a restart. Every method answers with the code of the refusal, or `undefined` when it worked. Who may call them is the business of the room.
 */
export class RetroDirector {
  private readonly state: OfficeRoomState;
  private readonly storage: Storage | undefined;
  private readonly now: () => number;
  private readonly onMarks: () => void;
  /** Who said what, by session id. It never enters the shared state: everybody sees the counts, and only the facilitator is told the names. */
  private readonly marks = new Map<string, ReadyMark>();

  constructor(state: OfficeRoomState, storage: Storage | undefined, now: () => number = Date.now, onMarks: () => void = () => {}) {
    this.state = state;
    this.storage = storage;
    this.now = now;
    this.onMarks = onMarks;
  }

  /** Picks up the retro that a previous run left open, in the phase and with the timer that it had. */
  load(): void {
    const { storage } = this;
    if (!storage) return;
    const record = storage.retros.open();
    if (record) this.show(record);
    else this.showNone();
  }

  /** Whether a retro is open. */
  get isOpen(): boolean {
    return this.state.retro.id !== '';
  }

  /** The phase of the open retro, if any. */
  get phase(): Phase | undefined {
    const { phase } = this.state.retro;
    return isPhase(phase) ? phase : undefined;
  }

  create({ title, subtitle, sprint }: NewRetroRequest): number | undefined {
    const { storage } = this;
    if (!storage) return REFUSAL.unavailable;
    if (this.isOpen) return REFUSAL.conflict;
    // The database allows one open retro, so a request that lost a race against another one is a conflict and not a failure.
    return this.persist(() => {
      // Copying the actions that the last retro kept belongs here, once notes and the closing review exist (tasks 5 and 9).
      const record = storage.retros.create({ title, subtitle: subtitle && hasVisibleText(documentText(subtitle)) ? subtitle : null, sprint: sprint ?? storage.retros.nextSprint() });
      this.show(record);
    }, true);
  }

  /** Moves one phase. `from` must be the phase that the facilitator sees, so that a double click or a late screen never moves twice. */
  move(from: Phase, direction: 'next' | 'back'): number | undefined {
    const { storage } = this;
    if (!storage) return REFUSAL.unavailable;
    const current = this.phase;
    if (!current) return REFUSAL.absent;
    const target = neighbourPhase(current, direction);
    if (from !== current || !target) return REFUSAL.conflict;
    return this.persist(() => {
      storage.retros.setPhase(this.state.retro.id, target);
      this.state.retro.phase = target;
      this.state.retro.timerEndsAt = 0;
      this.state.retro.expanded = '';
      this.clearMarks();
    });
  }

  /** Closes the retro, which turns it read-only, and leaves the office ready for the next one. */
  close(): number | undefined {
    const { storage } = this;
    if (!storage) return REFUSAL.unavailable;
    if (!this.isOpen) return REFUSAL.absent;
    if (this.phase !== 'closing') return REFUSAL.conflict;
    return this.persist(() => {
      storage.retros.close(this.state.retro.id);
      this.showNone();
    });
  }

  /**
   * Expands a region to full screen for everybody, or collapses it with `null`. It is a view shared by the room, so it is neither stored nor tied to a phase by the database: a move, a closed retro or a restart clears it, because a region expanded for one moment of the meeting should not keep everyone's view when the facilitator turns to the next.
   */
  expand(region: Region | null): number | undefined {
    if (!this.isOpen) return REFUSAL.absent;
    this.state.retro.expanded = region ?? '';
    return undefined;
  }

  /** Puts the whole board back in view, whatever region was expanded. */
  collapse(): void {
    this.state.retro.expanded = '';
  }

  /** Starts the timer, or starts it again from now. */
  startTimer(minutes: number): number | undefined {
    return this.timer(() => this.now() + minutes * MINUTE_MS);
  }

  /** Adds time to the timer, from its end or from now when it already ended. */
  addTime(minutes: number): number | undefined {
    const { timerEndsAt } = this.state.retro;
    if (timerEndsAt === 0) return this.isOpen ? REFUSAL.conflict : REFUSAL.absent;
    return this.timer(() => Math.max(timerEndsAt, this.now()) + minutes * MINUTE_MS);
  }

  /** Stops the timer. Without one it does nothing. */
  stopTimer(): number | undefined {
    return this.timer(() => null);
  }

  /** The mark of a person. It matters only while people write, and it never depends on the timer. */
  mark(id: string, mark: ReadyMark | 'none'): void {
    if (this.phase !== 'writing' || !this.state.people.has(id)) return;
    if (mark === 'none') this.marks.delete(id);
    else this.marks.set(id, mark);
    this.recount();
    this.onMarks();
  }

  /** The mark of a person, or null when they have not said anything. */
  markOf(id: string): ReadyMark | null {
    return this.marks.get(id) ?? null;
  }

  /** The session ids behind each count. Only the facilitator may be told these. */
  whoMarked(): { ready: string[]; more: string[] } {
    const who: { ready: string[]; more: string[] } = { ready: [], more: [] };
    this.marks.forEach((mark, id) => who[mark].push(id));
    return who;
  }

  /** Drops the mark of a person who left the room. */
  forget(id: string): void {
    if (!this.marks.delete(id)) return;
    this.recount();
    this.onMarks();
  }

  /** Counts the marks of the people who are online, which is what everybody sees. It runs again when somebody loses or recovers their connection. */
  recount(): void {
    let ready = 0;
    let more = 0;
    this.marks.forEach((mark, id) => {
      if (!this.state.people.get(id)?.online) return;
      if (mark === 'ready') ready += 1;
      else more += 1;
    });
    this.state.retro.readyCount = ready;
    this.state.retro.moreCount = more;
  }

  private timer(endsAt: () => number | null): number | undefined {
    const { storage } = this;
    if (!storage) return REFUSAL.unavailable;
    if (!this.isOpen) return REFUSAL.absent;
    if (this.phase !== 'writing') return REFUSAL.conflict;
    return this.persist(() => {
      const end = endsAt();
      storage.retros.setTimer(this.state.retro.id, end);
      this.state.retro.timerEndsAt = end ?? 0;
    });
  }

  /** Runs a change that writes to the database, and turns its failure into a refusal that does not touch the shared state. */
  private persist(change: () => void, uniqueIsConflict = false): number | undefined {
    try {
      change();
      return undefined;
    } catch (error) {
      if (uniqueIsConflict && isUniqueViolation(error)) return REFUSAL.conflict;
      console.error('The retro could not be saved', error);
      return REFUSAL.unavailable;
    }
  }

  private show(record: RetroRecord): void {
    const { retro } = this.state;
    retro.id = record.id;
    retro.title = documentText(record.title);
    retro.subtitle = documentText(record.subtitle);
    retro.titleDoc = JSON.stringify(record.title);
    retro.subtitleDoc = record.subtitle === null ? '' : JSON.stringify(record.subtitle);
    retro.sprint = record.sprint ?? 0;
    retro.nextSprint = Math.min((record.sprint ?? 0) + 1, SPRINT_MAX);
    retro.phase = isPhase(record.phase) ? record.phase : 'preparation';
    retro.timerEndsAt = record.timerEndsAt ?? 0;
    retro.expanded = '';
    this.clearMarks();
  }

  private showNone(): void {
    const { retro } = this.state;
    retro.id = '';
    retro.title = '';
    retro.subtitle = '';
    retro.titleDoc = '';
    retro.subtitleDoc = '';
    retro.sprint = 0;
    retro.nextSprint = Math.min(this.storage?.retros.nextSprint() ?? 1, SPRINT_MAX);
    retro.phase = '';
    retro.timerEndsAt = 0;
    retro.expanded = '';
    this.clearMarks();
  }

  private clearMarks(): void {
    const had = this.marks.size > 0;
    this.marks.clear();
    this.recount();
    if (had) this.onMarks();
  }
}

/** SQLite reports a constraint with the primary code 19 in the low byte of the extended code, and node adds the text of the failure. */
function isUniqueViolation(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const { errcode } = error as { errcode?: unknown };
  return (typeof errcode === 'number' && (errcode & 0xff) === 19 && /UNIQUE/i.test(error.message)) || /UNIQUE constraint failed/i.test(error.message);
}
