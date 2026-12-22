import { randomUUID } from 'node:crypto';
import {
  clampToField, dissolvesStacks, findClearSpot, imageHashes, IMAGES_PER_BOARD, NOTE_SIZE, NOTES_PER_BOARD, NOTES_PER_REGION, notesRevealed, regionAccess, reviewingActions, stackOffset, tidyCell,
  type NoteAction, type NoteRefusal, type NoteRequest as Request, type Phase, type Placement, type Region, type ServerMessages, type Spotlight,
} from '@retroquack/shared';
import { log } from './log.ts';
import { viewOf } from './noteViews.ts';
import { hashOwnerKey, matchesOwnerKey } from './ownerKey.ts';
import type { NotePlacement, NoteRecord } from './storage/NoteStore.ts';
import { currentStorage, type Storage, type StorageSource } from './storage/Storage.ts';

/** What the board needs of the room: who is in it, how to write to one of them, and who facilitates. */
export interface NoteLink {
  sessions(): string[];
  send<K extends 'notes' | 'spotlight' | 'noteAnswer'>(session: string, type: K, payload: ServerMessages[K]): void;
  isFacilitator(session: string): boolean;
  /** Whether a note is an option of the vote that is open, which keeps it in place until the vote ends. */
  inOpenVote(id: string): boolean;
}

/** The retro that notes belong to now. */
export interface NoteContext {
  retroId(): string;
  phase(): Phase | undefined;
}

/** What the board needs to know of the stored images: whether a file is there. */
export interface ImageLookup {
  has(hash: string): boolean;
}

/** Who proved, in the request being answered, that they hold the key of a note. It lives for the duration of that call. */
interface Proof {
  session: string;
  id: string;
}

/**
 * The notes of the open retro. It decides who may create, move, edit, delete, stack and spotlight, keeps them in the storage, and tells the room's clients about every change through `viewOf`, which is the only thing that turns a note into a message. It never keeps which connection wrote a note: a key is checked against a hash while a request is answered, and forgotten.
 */
export class NoteBoard {
  private readonly source: StorageSource;
  private readonly context: NoteContext;
  private readonly link: NoteLink;
  private readonly images: ImageLookup | undefined;
  private spotlighted: Spotlight | null = null;

  constructor(storage: StorageSource, context: NoteContext, link: NoteLink, images?: ImageLookup) {
    this.source = storage;
    this.context = context;
    this.link = link;
    this.images = images;
  }

  private get storage(): Storage | undefined {
    return currentStorage(this.source);
  }

  /** The reason why a document may not be saved because of its images, or nothing. Every image must be in the store, and a board holds only so many. `own` is the note being edited, whose image does not count twice. */
  private imageProblem(storage: Storage, retroId: string, content: unknown, own?: string): NoteRefusal | undefined {
    const hashes = imageHashes(content);
    if (hashes.length === 0) {return undefined;}
    const { images } = this;
    if (!images || !hashes.every((hash) => images.has(hash))) {return 'imageMissing';}
    const others = storage.notes.list(retroId).filter((note) => note.id !== own && imageHashes(note.content).length > 0).length;
    return others >= IMAGES_PER_BOARD ? 'limitImages' : undefined;
  }

  /** Tells one client the notes that it may read now. The keys that it holds are how an author reads their own text during private writing. */
  request(session: string, keys: readonly string[]): void {
    const { storage } = this;
    const phase = this.context.phase();
    const hashes = new Set(keys.map(hashOwnerKey));
    const notes = storage && phase ? storage.notes.list(this.context.retroId()).map((note) => viewOf(note, phase, hashes.has(note.ownerKeyHash))) : [];
    this.link.send(session, 'notes', { replace: true, notes, removed: [] });
    this.link.send(session, 'spotlight', this.spotlighted);
  }

  /** Starts over for everybody: the retro or its phase changed, so what each person may read changed too. */
  reset(): void {
    this.spotlighted = null;
    this.dissolveStacks();
    for (const session of this.link.sessions()) {this.request(session, []);}
  }

  /** Answers a request that the room turned down before it reached the board. */
  refuse(session: string, action: NoteAction, reason: NoteRefusal, id?: string): void {
    this.link.send(session, 'noteAnswer', id === undefined ? { action, ok: false, reason } : { action, id, ok: false, reason });
  }

  /** Whether the request made a note, which the room counts against the person's limit. */
  create(session: string, { id, key, region, content, x, y }: Request<'createNote'>): boolean {
    const open = this.open(session, 'create', id);
    if (!open) {return false;}
    const { storage, retroId, phase } = open;
    if (regionAccess(phase, region) !== 'open') {return this.refused(session, 'create', 'closed', id);}
    if (storage.notes.has(id)) {return this.refused(session, 'create', 'invalid', id);}
    if (storage.notes.count(retroId) >= NOTES_PER_BOARD) {return this.refused(session, 'create', 'limitBoard', id);}
    if (storage.notes.count(retroId, region) >= NOTES_PER_REGION) {return this.refused(session, 'create', 'limitRegion', id);}
    const imageProblem = this.imageProblem(storage, retroId, content);
    if (imageProblem) {return this.refused(session, 'create', imageProblem, id);}
    const spot = findClearSpot({ x, y }, storage.notes.list(retroId).filter((note) => note.region === region));
    if (!spot) {return this.refused(session, 'create', 'noSpace', id);}
    return this.attempt(session, 'create', id, () => {
      const note = storage.notes.create({ id, retroId, region, content, ownerKeyHash: hashOwnerKey(key), ...spot });
      this.publish([note], { session, id });
      this.answer(session, 'create', id);
      return true;
    });
  }

  /** Moves a note. Dropping it `onto` another stacks them as similar, and moving a stacked note takes it out of its stack. */
  move(session: string, { id, x, y, key, onto }: Request<'moveNote'>): void {
    const open = this.open(session, 'move', id);
    if (!open) {return;}
    const { storage, retroId, phase } = open;
    const note = this.mine(storage, retroId, id);
    if (!note) {return void this.refuse(session, 'move', 'absent', id);}
    const proof = this.proof(session, note, key);
    // Before the reveal a note is somebody's private writing, so only its author may touch it.
    if (!notesRevealed(phase) && !proof) {return void this.refuse(session, 'move', 'foreign', id);}
    this.attempt(session, 'move', id, () => {
      const all = storage.notes.list(retroId);
      const changes = onto === undefined ? this.drop(note, { x, y }, all) : this.stack(note, onto, all, phase);
      if (typeof changes === 'string') {this.refuse(session, 'move', changes, id);}
      // The client moved the note on its own screen, so a move that changes nothing, or that is refused, tells it where the note really is.
      if (typeof changes === 'string' || changes.length === 0) {
        this.sendTo(session, [note], proof);
        return;
      }
      this.apply(storage, changes, proof);
    });
  }

  /** Tells one client where a note is, after a request about it that was not carried out. The key is checked like in any other request. */
  restore(session: string, id: string, key: string | undefined): void {
    const { storage } = this;
    if (!storage || !this.context.phase()) {return;}
    const note = this.mine(storage, this.context.retroId(), id);
    if (note) {this.sendTo(session, [note], key === undefined ? undefined : this.proof(session, note, key));}
  }

  /** Changes the text of a note. Only the key of its author, or the facilitator, may. */
  edit(session: string, { id, content, key }: Request<'editNote'>): void {
    const open = this.open(session, 'edit', id);
    if (!open) {return;}
    const { storage, retroId, phase } = open;
    const note = this.mine(storage, retroId, id);
    if (!note) {return void this.refuse(session, 'edit', 'absent', id);}
    const proof = this.proof(session, note, key);
    if (!proof && !this.link.isFacilitator(session)) {return void this.refuse(session, 'edit', 'foreign', id);}
    const imageProblem = this.imageProblem(storage, retroId, content, id);
    if (imageProblem) {return void this.refuse(session, 'edit', imageProblem, id);}
    this.attempt(session, 'edit', id, () => {
      storage.notes.setContent(id, content);
      const changed = this.reread(storage, id);
      // Before the reveal an edit is nobody else's business, and telling everybody that it happened would say that somebody is writing.
      if (notesRevealed(phase)) {this.publish([changed], proof);}
      else {this.sendTo(session, [changed], proof);}
      this.answer(session, 'edit', id);
    });
  }

  /** Deletes a note. Only the key of its author, or the facilitator, may. */
  remove(session: string, { id, key }: Request<'deleteNote'>): void {
    const open = this.open(session, 'delete', id);
    if (!open) {return;}
    const { storage, retroId } = open;
    const note = this.mine(storage, retroId, id);
    if (!note) {return void this.refuse(session, 'delete', 'absent', id);}
    if (!this.proof(session, note, key) && !this.link.isFacilitator(session)) {return void this.refuse(session, 'delete', 'foreign', id);}
    if (this.link.inOpenVote(id)) {return void this.refuse(session, 'delete', 'inVote', id);}
    this.attempt(session, 'delete', id, () => {
      const lonely = this.lonely(storage.notes.list(retroId), note.stackId, id, null);
      // One step: a failure between the two writes would leave a stack of one, which nothing else expects.
      storage.transaction(() => {
        storage.notes.remove(id);
        if (lonely.length > 0) {storage.notes.place(lonely);}
      });
      this.publish(lonely.map((placement) => this.reread(storage, placement.id)), undefined, [id]);
      if (this.spotlighted?.id === id) {this.spotlight(session, { id: null, ask: false }, true);}
      this.answer(session, 'delete', id);
    });
  }

  /**
   * Names who is responsible for an action, or takes the name away. Whoever may edit the text may name the owner, which is the key of its author or the facilitator: the author knows what was agreed, the facilitator runs the meeting, and nobody else gets to put a name on somebody else's action. An action that was carried over has no author key, so only the facilitator does. Naming an owner says nothing about who wrote the action, because the owner is any name that the author or the facilitator types.
   */
  setOwner(session: string, { id, owner, key }: Request<'setActionOwner'>): void {
    const open = this.open(session, 'owner', id);
    if (!open) {return;}
    const { storage, retroId, phase } = open;
    const note = this.mine(storage, retroId, id);
    if (!note) {return void this.refuse(session, 'owner', 'absent', id);}
    if (note.region !== 'actions') {return void this.refuse(session, 'owner', 'invalid', id);}
    if (regionAccess(phase, note.region) !== 'open') {return void this.refuse(session, 'owner', 'closed', id);}
    const proof = this.proof(session, note, key);
    if (!proof && !this.link.isFacilitator(session)) {return void this.refuse(session, 'owner', 'foreign', id);}
    this.attempt(session, 'owner', id, () => {
      storage.notes.setResponsible(id, owner);
      this.publish([this.reread(storage, id)], proof);
      this.answer(session, 'owner', id);
    });
  }

  /** The closing review: the facilitator keeps an action for the next retro or drops it. */
  review(session: string, { id, status }: Request<'reviewAction'>): void {
    const open = this.open(session, 'review', id);
    if (!open) {return;}
    const { storage, retroId, phase } = open;
    if (!this.link.isFacilitator(session)) {return void this.refuse(session, 'review', 'notFacilitator', id);}
    const note = this.mine(storage, retroId, id);
    if (!note) {return void this.refuse(session, 'review', 'absent', id);}
    if (note.region !== 'actions') {return void this.refuse(session, 'review', 'invalid', id);}
    if (!reviewingActions(phase)) {return void this.refuse(session, 'review', 'closed', id);}
    this.attempt(session, 'review', id, () => {
      storage.notes.setReview(id, status);
      this.publish([this.reread(storage, id)]);
      this.answer(session, 'review', id);
    });
  }

  /** Takes a note out of its stack, after the reveal. */
  unstack(session: string, { id }: Request<'unstackNote'>): void {
    const open = this.open(session, 'unstack', id);
    if (!open) {return;}
    const { storage, retroId, phase } = open;
    const note = this.mine(storage, retroId, id);
    if (!note) {return void this.refuse(session, 'unstack', 'absent', id);}
    if (!notesRevealed(phase)) {return void this.refuse(session, 'unstack', 'early', id);}
    if (note.stackId === null) {return;}
    this.attempt(session, 'unstack', id, () => {
      const all = storage.notes.list(retroId);
      const others = all.filter((other) => other.region === note.region && other.id !== id);
      const spot = findClearSpot(note, others) ?? { x: note.x, y: note.y };
      this.apply(storage, [{ id, ...spot, stackId: null }, ...this.lonely(all, note.stackId, id, null)]);
    });
  }

  /** Arranges the notes of a region in a grid, with each stack in one cell. Only the facilitator may. */
  tidy(session: string, region: Region): void {
    const open = this.open(session, 'tidy');
    if (!open) {return;}
    const { storage, retroId } = open;
    if (!this.link.isFacilitator(session)) {return void this.refuse(session, 'tidy', 'notFacilitator');}
    this.attempt(session, 'tidy', undefined, () => {
      const notes = storage.notes.list(retroId).filter((note) => note.region === region);
      const units: NoteRecord[][] = [];
      const stacks = new Map<string, NoteRecord[]>();
      for (const note of notes) {
        const stack = note.stackId === null ? undefined : stacks.get(note.stackId);
        if (stack) {stack.push(note);}
        else {
          const unit = [note];
          units.push(unit);
          if (note.stackId !== null) {stacks.set(note.stackId, unit);}
        }
      }
      const band = NOTE_SIZE.height / 2;
      const rank = (unit: readonly NoteRecord[]) => ({ row: Math.floor(Math.min(...unit.map((note) => note.y)) / band), x: Math.min(...unit.map((note) => note.x)) });
      units.sort((a, b) => rank(a).row - rank(b).row || rank(a).x - rank(b).x);
      const placements: NotePlacement[] = [];
      for (const [cell, unit] of units.entries()) {
        const origin = tidyCell(cell);
        for (const [index, note] of [...unit].sort((a, b) => a.x + a.y - (b.x + b.y)).entries()) {
          const offset = stackOffset(index);
          placements.push({ id: note.id, x: origin.x + offset.x, y: origin.y + offset.y, stackId: note.stackId });
        }
      }
      this.apply(storage, placements);
    });
  }

  /** Puts a note in front of everybody, or takes it away. It is a view of the room: nothing about it is stored. */
  spotlight(session: string, { id, ask }: Request<'spotlightNote'>, quiet = false): void {
    if (!quiet) {
      const open = this.open(session, 'spotlight', id ?? undefined);
      if (!open) {return;}
      if (!this.link.isFacilitator(session)) {return void this.refuse(session, 'spotlight', 'notFacilitator');}
      if (id !== null) {
        if (!notesRevealed(open.phase)) {return void this.refuse(session, 'spotlight', 'early', id);}
        if (!this.mine(open.storage, open.retroId, id)) {return void this.refuse(session, 'spotlight', 'absent', id);}
      }
    }
    this.spotlighted = id === null ? null : { id, ask };
    for (const other of this.link.sessions()) {this.link.send(other, 'spotlight', this.spotlighted);}
  }

  /** The retro and its storage, or an answer that there is none. */
  private open(session: string, action: NoteAction, id?: string): { storage: Storage; retroId: string; phase: Phase } | undefined {
    const { storage } = this;
    const phase = this.context.phase();
    if (!storage || !phase) {
      this.refuse(session, action, storage ? 'closed' : 'unavailable', id);
      return undefined;
    }
    return { storage, retroId: this.context.retroId(), phase };
  }

  private refused(session: string, action: NoteAction, reason: NoteRefusal, id: string): false {
    this.refuse(session, action, reason, id);
    return false;
  }

  /** Runs a change to the storage, and turns its failure into an answer that does not touch what the clients hold. */
  private attempt<T>(session: string, action: NoteAction, id: string | undefined, change: () => T): T | false {
    try {
      return change();
    } catch (error) {
      log.error('A note could not be saved', error);
      this.refuse(session, action, 'unavailable', id);
      return false;
    }
  }

  /** A note that was just written, read back. It throws when it is missing, which the surrounding `attempt` turns into an answer that the note could not be saved. */
  private reread(storage: Storage, id: string): NoteRecord {
    const note = storage.notes.find(id);
    if (!note) {throw new Error(`The note ${id} is not in the storage`);}
    return note;
  }

  /** A note of the open retro, or nothing. A note of another retro is not found from here. */
  private mine(storage: Storage, retroId: string, id: string): NoteRecord | undefined {
    const note = storage.notes.find(id);
    return note?.retroId === retroId ? note : undefined;
  }

  private proof(session: string, note: NoteRecord, key: string | undefined): Proof | undefined {
    return key !== undefined && matchesOwnerKey(key, note.ownerKeyHash) ? { session, id: note.id } : undefined;
  }

  /** The placements for a note that is dropped in free space, or the reason why it cannot be. */
  private drop(note: NoteRecord, wanted: Placement, all: readonly NoteRecord[]): NotePlacement[] | NoteRefusal {
    const others = all.filter((other) => other.region === note.region && other.id !== note.id);
    const spot = findClearSpot(wanted, others);
    if (!spot) {return 'noSpace';}
    if (spot.x === note.x && spot.y === note.y && note.stackId === null) {return [];}
    return [{ id: note.id, ...spot, stackId: null }, ...this.lonely(all, note.stackId, note.id, null)];
  }

  /** The placements for a note that is dropped onto another one, or the reason why it cannot be. */
  private stack(note: NoteRecord, ontoId: string, all: readonly NoteRecord[], phase: Phase): NotePlacement[] | NoteRefusal {
    if (!notesRevealed(phase)) {return 'early';}
    const target = all.find((other) => other.id === ontoId);
    if (!target || target.id === note.id || target.region !== note.region) {return 'invalid';}
    const stackId = target.stackId ?? randomUUID();
    if (note.stackId === stackId) {return [];}
    const members = target.stackId === null ? [target] : all.filter((other) => other.stackId === stackId);
    const base = members.reduce((first, member) => (member.x + member.y < first.x + first.y ? member : first), members[0] ?? target);
    const offset = stackOffset(members.length);
    const at = clampToField({ x: base.x + offset.x, y: base.y + offset.y });
    const placements: NotePlacement[] = [{ id: note.id, ...at, stackId }];
    if (target.stackId === null) {placements.push({ id: target.id, x: target.x, y: target.y, stackId });}
    return [...placements, ...this.lonely(all, note.stackId, note.id, stackId)];
  }

  /**
   * Before the reveal no note may be told to belong to a stack, and the offsets that a stack gives its notes would show a cluster just the same. When the retro is in a phase before the reveal, every stack is taken apart and its notes are set where they are clear of each other.
   */
  private dissolveStacks(): void {
    const { storage } = this;
    const phase = this.context.phase();
    if (!storage || !phase || !dissolvesStacks(phase)) {return;}
    this.attempt('', 'unstack', undefined, () => {
      const all = storage.notes.list(this.context.retroId());
      const settled = all.filter((note) => note.stackId === null).map(({ id, region, x, y }) => ({ id, region, x, y }));
      const placements: NotePlacement[] = [];
      for (const note of all.filter((other) => other.stackId !== null)) {
        const spot = findClearSpot(note, settled.filter((other) => other.region === note.region)) ?? { x: note.x, y: note.y };
        settled.push({ id: note.id, region: note.region, ...spot });
        placements.push({ id: note.id, ...spot, stackId: null });
      }
      if (placements.length > 0) {storage.notes.place(placements);}
    });
  }

  /** What is left of the stack that a note leaves: a stack of one is no stack, so its last note goes free. */
  private lonely(all: readonly NoteRecord[], leftStack: string | null, leaving: string, joining: string | null): NotePlacement[] {
    if (leftStack === null || leftStack === joining) {return [];}
    const rest = all.filter((other) => other.stackId === leftStack && other.id !== leaving);
    const [only] = rest;
    return rest.length === 1 && only ? [{ id: only.id, x: only.x, y: only.y, stackId: null }] : [];
  }

  /** Saves placements and tells everybody what they changed. */
  private apply(storage: Storage, placements: readonly NotePlacement[], proof?: Proof): void {
    if (placements.length === 0) {return;}
    storage.notes.place(placements);
    this.publish(placements.map(({ id }) => this.reread(storage, id)), proof);
  }

  /** Tells every client about notes that changed, each with what that client may read. */
  private publish(notes: readonly NoteRecord[], proof?: Proof, removed: string[] = []): void {
    for (const session of this.link.sessions()) {this.sendTo(session, notes, proof, removed);}
  }

  private sendTo(session: string, notes: readonly NoteRecord[], proof?: Proof, removed: string[] = []): void {
    const phase = this.context.phase();
    const views = notes.map((note) => viewOf(note, phase, proof?.session === session && proof.id === note.id));
    this.link.send(session, 'notes', { replace: false, notes: views, removed });
  }

  private answer(session: string, action: NoteAction, id: string): void {
    this.link.send(session, 'noteAnswer', { action, id, ok: true });
  }
}
