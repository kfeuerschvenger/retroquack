import { DEFAULT_TITLE, documentText, hasVisibleText, isPhase, isPrivateWriting, neighbourPhase, PHASES, REFUSAL, retroEditable, reviewingActions, SPRINT_MAX, textDocument, type OfficeRoomState, type Phase, type ReadyMark, type Region, type RichDocument } from '@retroquack/shared';
import { log } from './log.ts';
import { currentStorage, type RetroRecord, type Storage, type StorageSource } from './storage/Storage.ts';

const MINUTE_MS = 60_000;
const FIRST_PHASE = PHASES[0];
/** The extended error code of SQLite keeps its primary code in the low byte, and the primary code of a constraint failure is 19. */
const SQLITE_LOW_BYTE = 0xff;
const SQLITE_CONSTRAINT = 19;

/**
 * A change that tells everybody what they may read again: a retro was opened, moved to another phase, thrown away or closed. `from` is the phase before it and `to` the phase after it, and either is `undefined` while no retro is open.
 */
export type PhaseChangeReason = 'opened' | 'moved' | 'discarded' | 'closed';

export interface PhaseChange {
  reason: PhaseChangeReason;
  from: Phase | undefined;
  to: Phase | undefined;
}

export interface NewRetroRequest {
  title: RichDocument;
  /** A subtitle without any text is no subtitle. */
  subtitle?: RichDocument | null;
  sprint?: number;
}

/**
 * Runs the lifecycle of the open retro: its phases, its timer and the marks of the people. The database is written first, and the shared state follows, so what everybody sees is never ahead of what survives a restart. Every method answers with the code of the refusal, or `undefined` when it worked. Who may call them is the business of the room.
 */
export class RetroDirector {
  private readonly state: OfficeRoomState;
  private readonly source: StorageSource;
  private readonly now: () => number;
  private readonly onMarks: () => void;
  private readonly onPhaseChanged: (change: PhaseChange) => void;
  /** Who said what, by session id. It never enters the shared state: everybody sees the counts, and only the facilitator is told the names. */
  private readonly marks = new Map<string, ReadyMark>();

  constructor(state: OfficeRoomState, storage: StorageSource, now: () => number = Date.now, onMarks: () => void = () => {}, onPhaseChanged: (change: PhaseChange) => void = () => {}) {
    this.state = state;
    this.source = storage;
    this.now = now;
    this.onMarks = onMarks;
    this.onPhaseChanged = onPhaseChanged;
  }

  private get storage(): Storage | undefined {
    return currentStorage(this.source);
  }

  /** Picks up the retro that a previous run left open, in the phase and with the timer that it had. */
  load(): void {
    const { storage } = this;
    if (!storage) {return;}
    const record = storage.retros.open();
    if (record && record.phase === FIRST_PHASE) {
      // A retro that a crash left without its carried actions gets them now. The copy does nothing when the retro already has notes.
      try {
        storage.notes.carryActions(record.id);
      } catch (error) {
        log.error('The actions could not be carried into the open retro', error);
      }
    }
    if (record) {this.show(record);}
    else {this.showNone();}
  }

  /** Whether the retro can close now, which is when it is in its last phase and every action was decided about. */
  get closable(): boolean {
    const { storage } = this;
    return !!storage && this.isOpen && reviewingActions(this.phase) && storage.notes.countUnreviewed(this.state.retro.id) === 0;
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

  /** Opens a retro in its waiting phase. Without a request it has the default title and the sprint that follows the last retro, which the facilitator edits while it waits. */
  create({ title = textDocument(DEFAULT_TITLE), subtitle, sprint }: Partial<NewRetroRequest> = {}): number | undefined {
    const { storage } = this;
    if (!storage) {return REFUSAL.unavailable;}
    if (this.isOpen) {return REFUSAL.conflict;}
    // The database allows one open retro, so a request that lost a race against another one is a conflict and not a failure.
    const code = this.persist(() => {
      // The retro and its actions are one step: a retro that opened without the actions it should have would lose them for good once it was closed, so a failure keeps neither. The actions come from the last closed retro and not from a discarded one, so a retro that was thrown away never loses them.
      const record = storage.transaction(() => {
        const created = storage.retros.create({ title, subtitle: tidySubtitle(subtitle), sprint: Math.min(sprint ?? storage.retros.nextSprint(), SPRINT_MAX) });
        storage.notes.carryActions(created.id);
        return created;
      });
      this.show(record);
    }, true);
    return this.changed(code, 'opened', undefined);
  }

  /** Changes the title, the subtitle and the sprint. They are open to change only while the retro waits, because from the writing on, the board shows them to a room that already works on it. */
  edit({ title, subtitle, sprint }: NewRetroRequest & { sprint: number }): number | undefined {
    const { storage } = this;
    if (!storage) {return REFUSAL.unavailable;}
    if (!this.isOpen) {return REFUSAL.absent;}
    if (!retroEditable(this.phase)) {return REFUSAL.conflict;}
    return this.persist(() => {
      this.fill(storage.retros.update(this.state.retro.id, { title, subtitle: tidySubtitle(subtitle), sprint }));
    });
  }

  /** Moves one phase. `from` must be the phase that the facilitator sees, so that a double click or a late screen never moves twice. */
  move(from: Phase, direction: 'next' | 'back'): number | undefined {
    const { storage } = this;
    if (!storage) {return REFUSAL.unavailable;}
    const current = this.phase;
    if (!current) {return REFUSAL.absent;}
    const target = neighbourPhase(current, direction);
    if (from !== current || !target) {return REFUSAL.conflict;}
    const code = this.persist(() => {
      storage.retros.setPhase(this.state.retro.id, target);
      this.state.retro.phase = target;
      this.state.retro.timerEndsAt = 0;
      this.state.retro.expanded = '';
      this.clearMarks();
    });
    return this.changed(code, 'moved', current);
  }

  /** Throws away a retro that is still waiting and has no notes of its own, which leaves no trace in the history and in the sprint that comes next. The actions that it received are not notes of its own: they go with it and come back with the next retro. */
  discard(): number | undefined {
    const { storage } = this;
    if (!storage) {return REFUSAL.unavailable;}
    if (!this.isOpen) {return REFUSAL.absent;}
    const { id } = this.state.retro;
    if (!retroEditable(this.phase) || storage.notes.countWritten(id) > 0) {return REFUSAL.conflict;}
    const from = this.phase;
    const code = this.persist(() => {
      storage.retros.discard(id);
      this.showNone();
    });
    return this.changed(code, 'discarded', from);
  }

  /** Closes the retro, which turns it read-only, and leaves the office ready for the next one. The closing review has to decide about every action first, because an action that nobody decided about would either be lost or be carried by chance. */
  close(): number | undefined {
    const { storage } = this;
    if (!storage) {return REFUSAL.unavailable;}
    if (!this.isOpen) {return REFUSAL.absent;}
    if (!reviewingActions(this.phase) || storage.notes.countUnreviewed(this.state.retro.id) > 0) {return REFUSAL.conflict;}
    const from = this.phase;
    const code = this.persist(() => {
      storage.retros.close(this.state.retro.id);
      this.showNone();
    });
    return this.changed(code, 'closed', from);
  }

  /**
   * Expands a region to full screen for everybody, or collapses it with `null`. It is a view shared by the room, so it is neither stored nor tied to a phase by the database: a move, a closed retro or a restart clears it, because a region expanded for one moment of the meeting should not keep everyone's view when the facilitator turns to the next.
   */
  expand(region: Region | null): number | undefined {
    if (!this.isOpen) {return REFUSAL.absent;}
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
    if (timerEndsAt === 0) {return this.isOpen ? REFUSAL.conflict : REFUSAL.absent;}
    return this.timer(() => Math.max(timerEndsAt, this.now()) + minutes * MINUTE_MS);
  }

  /** Stops the timer. Without one it does nothing. */
  stopTimer(): number | undefined {
    return this.timer(() => null);
  }

  /** The mark of a person. It matters only while people write, and it never depends on the timer. */
  mark(id: string, mark: ReadyMark | 'none'): void {
    if (!isPrivateWriting(this.phase) || !this.state.people.has(id)) {return;}
    if (mark === 'none') {this.marks.delete(id);}
    else {this.marks.set(id, mark);}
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
    for (const [id, mark] of this.marks) {who[mark].push(id);}
    return who;
  }

  /** Drops the mark of a person who left the room. */
  forget(id: string): void {
    if (!this.marks.delete(id)) {return;}
    this.recount();
    this.onMarks();
  }

  /** Counts the marks of the people who are online, which is what everybody sees. It runs again when somebody loses or recovers their connection. */
  recount(): void {
    let ready = 0;
    let more = 0;
    for (const [id, mark] of this.marks) {
      if (!this.state.people.get(id)?.online) {continue;}
      if (mark === 'ready') {ready += 1;}
      else {more += 1;}
    }
    this.state.retro.readyCount = ready;
    this.state.retro.moreCount = more;
  }

  private timer(endsAt: () => number | null): number | undefined {
    const { storage } = this;
    if (!storage) {return REFUSAL.unavailable;}
    if (!this.isOpen) {return REFUSAL.absent;}
    if (!isPrivateWriting(this.phase)) {return REFUSAL.conflict;}
    return this.persist(() => {
      const end = endsAt();
      storage.retros.setTimer(this.state.retro.id, end);
      this.state.retro.timerEndsAt = end ?? 0;
    });
  }

  /** Tells the room that the retro or its phase changed, once the change has been saved and shown. A refusal passes through untouched and tells nobody. */
  private changed(code: number | undefined, reason: PhaseChangeReason, from: Phase | undefined): number | undefined {
    if (code === undefined) {this.onPhaseChanged({ reason, from, to: this.phase });}
    return code;
  }

  /** Runs a change that writes to the database, and turns its failure into a refusal that does not touch the shared state. */
  private persist(change: () => void, uniqueIsConflict = false): number | undefined {
    try {
      change();
      return undefined;
    } catch (error) {
      if (uniqueIsConflict && isUniqueViolation(error)) {return REFUSAL.conflict;}
      log.error('The retro could not be saved', error);
      return REFUSAL.unavailable;
    }
  }

  /** The words of the retro, which are the part of it that the facilitator edits. */
  private fill(record: RetroRecord): void {
    const { retro } = this.state;
    retro.title = documentText(record.title);
    retro.subtitle = documentText(record.subtitle);
    retro.titleDoc = JSON.stringify(record.title);
    retro.subtitleDoc = record.subtitle === null ? '' : JSON.stringify(record.subtitle);
    retro.sprint = record.sprint ?? 0;
    retro.nextSprint = Math.min((record.sprint ?? 0) + 1, SPRINT_MAX);
  }

  private show(record: RetroRecord): void {
    const { retro } = this.state;
    retro.id = record.id;
    this.fill(record);
    retro.phase = isPhase(record.phase) ? record.phase : FIRST_PHASE;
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
    if (had) {this.onMarks();}
  }
}

/** A subtitle without any text is no subtitle. */
function tidySubtitle(subtitle: RichDocument | null | undefined): RichDocument | null {
  return subtitle && hasVisibleText(documentText(subtitle)) ? subtitle : null;
}

/** SQLite reports a constraint failure with its primary code in the low byte of the extended code, and node adds the text of the failure. */
function isUniqueViolation(error: unknown): boolean {
  if (!(error instanceof Error)) {return false;}
  const { errcode } = error as { errcode?: unknown };
  return (typeof errcode === 'number' && (errcode & SQLITE_LOW_BYTE) === SQLITE_CONSTRAINT && /UNIQUE/i.test(error.message)) || /UNIQUE constraint failed/i.test(error.message);
}
