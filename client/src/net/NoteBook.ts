import { documentText, imageHashes, type NoteAction, type NoteAnswer, type NoteRefusal, type NotesUpdate, type NoteView, type Region, type ReviewStatus, type RichDocument, type Spotlight } from '@retroquack/shared';
import { newNoteId, newOwnerKey, recallNoteKeys, rememberNoteKey, forgetNoteKey, type NoteKeys } from './noteKeys.ts';
import { request } from './request.ts';
import type { Send } from './send.ts';

/** A note as the interface draws it. It has no author, because nothing that reaches the browser names one. */
export interface NoteItem {
  id: string;
  region: Region;
  x: number;
  y: number;
  stackId: string | null;
  /** The text cannot be read by this person now, so the note is drawn as the incognito duck. */
  hidden: boolean;
  /** The plain text of the note, for labels. It is empty while the note is hidden. */
  text: string;
  /** The formatted note, or null while it is hidden. */
  content: RichDocument | null;
  /** This browser holds the key of the note, so it may edit and delete it. */
  mine: boolean;
  /** Who is responsible for the action, when it has an owner. */
  owner: string | null;
  /** How many retros the action has been carried through. A carried action has no author, so only the facilitator changes it. */
  carried: number;
  /** What the closing review decided about the action. */
  review: ReviewStatus | null;
}

/** A refusal that nobody was waiting for, shown until the person dismisses it. `count` makes a repeated refusal a new one. */
export interface NoteProblem {
  action: NoteAction;
  reason: NoteRefusal;
  count: number;
}

export interface NoteState {
  notes: NoteItem[];
  spotlight: Spotlight | null;
  problem: NoteProblem | null;
}

interface PublishedItem {
  view: NoteView;
  mine: boolean;
  item: NoteItem;
}

/** The description of the image of a note, or a plain word for it when it has none. */
function imageLabel(content: RichDocument): string {
  const image = content.content.find((node) => node.type === 'image');
  const alt = image?.attrs?.alt;
  return typeof alt === 'string' && alt !== '' ? alt : 'Imagen';
}

/** What a note says in words. A note that is only an image is read by its description, or just as an image. */
function textOf(content: RichDocument): string {
  const text = documentText(content);
  if (text) {
    return text;
  }
  return imageHashes(content).length > 0 ? imageLabel(content) : '';
}

const NO_NOTES: NoteState = { notes: [], spotlight: null, problem: null };

/**
 * The notes that this browser holds: what the server sent, with the keys that this browser keeps for its own. It is the other end of the note messages, and it applies them the same way that the server's tests do.
 */
export class NoteBook {
  private readonly send: Send;
  private views = new Map<string, NoteView>();
  /** The item that each note was last published as, with what it was made from. */
  private items = new Map<string, PublishedItem>();
  private spotlighted: Spotlight | null = null;
  private problem: NoteProblem | null = null;
  private problems = 0;
  private retroId = '';
  private phase: string | null = null;
  private keys: NoteKeys = {};
  private readonly listeners = new Set<() => void>();
  private readonly waiting = new Map<string, (answer: NoteAnswer) => void>();
  /** The answers that were made here because the server said nothing in time. */
  private readonly timedOut = new WeakSet<NoteAnswer>();
  private snapshot: NoteState = NO_NOTES;
  private ticket: string | null = null;
  private ticketRequest: Promise<string> | null = null;
  private ticketWaiter: ((ticket: string) => void) | null = null;

  constructor(send: Send) {
    this.send = send;
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = (): NoteState => this.snapshot;

  /** Asks the server for the notes that this person may read now. The keys are what lets an author read their own text during private writing. */
  request(): void {
    this.send('requestNotes', { keys: Object.values(this.keys) });
  }

  /** Follows the retro: another retro or another phase changes what the server tells us, so the notes are asked for again. */
  follow(retroId: string, phase: string | null): void {
    if (retroId === this.retroId && phase === this.phase) {return;}
    if (retroId !== this.retroId) {
      this.retroId = retroId;
      this.keys = retroId === '' ? {} : recallNoteKeys(retroId);
      this.views = new Map();
      this.spotlighted = null;
      this.publish();
    }
    this.phase = phase;
    this.request();
  }

  applyNotes({ replace, notes, removed }: NotesUpdate): void {
    if (replace) {
      this.views = new Map();
      this.forgetMissing(notes);
    }
    for (const id of removed) {
      this.views.delete(id);
    }
    for (const note of notes) {
      const before = this.views.get(note.id);
      // A note that this browser wrote keeps its text when a move or a tidy up arrives without it.
      const keptLocally = note.hidden && !replace && note.id in this.keys;
      this.views.set(note.id, keptLocally && before && !before.hidden ? { ...before, x: note.x, y: note.y } : note);
    }
    this.publish();
  }

  /** The ticket that lets this connection send images, asked for when the first one is sent and kept for as long as the connection lasts. */
  imageTicket(): Promise<string> {
    if (this.ticket) {return Promise.resolve(this.ticket);}
    this.ticketRequest ??= request<string | null>({
      listen: (settle) => {
        this.ticketWaiter = settle;
        return () => (this.ticketWaiter = null);
      },
      send: () => this.send('requestImageTicket', {}),
      silence: () => null,
    }).then((ticket) => {
      if (ticket !== null) {return ticket;}
      this.ticketRequest = null;
      throw new Error('The server did not send a ticket');
    });
    return this.ticketRequest;
  }

  applyTicket(ticket: string): void {
    this.ticket = ticket;
    this.ticketWaiter?.(ticket);
    this.ticketWaiter = null;
  }

  applySpotlight(spotlight: Spotlight | null): void {
    this.spotlighted = spotlight;
    this.publish();
  }

  applyAnswer(answer: NoteAnswer): void {
    const waiter = this.waiting.get(this.waitKey(answer.action, answer.id));
    if (waiter) {return waiter(answer);}
    this.report(answer);
  }

  /** Shows a refusal that nobody else is going to show, until the person dismisses it. */
  report(answer: NoteAnswer): void {
    if (answer.ok) {return;}
    this.problems += 1;
    this.problem = { action: answer.action, reason: answer.reason, count: this.problems };
    this.publish();
  }

  dismissProblem(): void {
    this.problem = null;
    this.publish();
  }

  /** Writes a note, and answers with what the server said. */
  create(region: Region, content: RichDocument, at: { x: number; y: number }): Promise<NoteAnswer> {
    const id = newNoteId();
    const key = newOwnerKey();
    // The key is kept before the note exists, so that a note that was made can never be left without its key.
    this.keys[id] = key;
    rememberNoteKey(this.retroId, id, key);
    return this.ask('create', id, () => this.send('createNote', { id, key, region, content, ...at })).then((answer) => {
      // Only the server's refusal means that the note does not exist. After a timeout it may have been made, and its key is the only way to edit it later.
      if (!answer.ok && !this.timedOut.has(answer)) {this.drop(id);}
      return answer;
    });
  }

  edit(id: string, content: RichDocument): Promise<NoteAnswer> {
    return this.ask('edit', id, () => this.send('editNote', { id, content, ...this.proof(id) }));
  }

  remove(id: string): Promise<NoteAnswer> {
    return this.ask('delete', id, () => this.send('deleteNote', { id, ...this.proof(id) })).then((answer) => {
      if (answer.ok) {this.drop(id);}
      return answer;
    });
  }

  /** Names who is responsible for an action, or takes the name away with `null`. */
  setOwner(id: string, owner: string | null): Promise<NoteAnswer> {
    return this.ask('owner', id, () => this.send('setActionOwner', { id, owner, ...this.proof(id) }));
  }

  /** The facilitator keeps an action for the next retro or drops it. */
  review(id: string, status: ReviewStatus | null): Promise<NoteAnswer> {
    return this.ask('review', id, () => this.send('reviewAction', { id, status }));
  }

  /** Moves a note on this screen at once and tells the server, which has the last word. */
  move(id: string, x: number, y: number): void {
    const view = this.views.get(id);
    if (view) {this.views.set(id, { ...view, x, y });}
    this.publish();
    this.send('moveNote', { id, x, y, ...this.proof(id) });
  }

  /** Drops a note on another one, which stacks them as similar. */
  stack(id: string, onto: string): void {
    this.send('moveNote', { id, x: 0, y: 0, onto, ...this.proof(id) });
  }

  unstack(id: string): void {
    this.send('unstackNote', { id });
  }

  tidy(region: Region): void {
    this.send('tidyRegion', { region });
  }

  spotlight(id: string | null, ask: boolean): void {
    this.send('spotlightNote', { id, ask });
  }

  private proof(id: string): { key?: string } {
    const key = this.keys[id];
    return key === undefined ? {} : { key };
  }

  /** The keys of notes that the server no longer has are dropped when it sends the whole list, except for a note that is still being made. */
  private forgetMissing(notes: readonly NoteView[]): void {
    const present = new Set(notes.map(({ id }) => id));
    for (const id of Object.keys(this.keys)) {
      if (!present.has(id) && !this.waiting.has(this.waitKey('create', id))) {this.drop(id);}
    }
  }

  private drop(id: string): void {
    delete this.keys[id];
    forgetNoteKey(this.retroId, id);
  }

  private waitKey(action: NoteAction, id: string | undefined): string {
    return `${action}:${id ?? ''}`;
  }

  /** Sends a request and waits for its answer. Without one in time, the answer is that the server is not available. */
  private ask(action: NoteAction, id: string, send: () => void): Promise<NoteAnswer> {
    const key = this.waitKey(action, id);
    return request<NoteAnswer>({
      listen: (settle) => {
        this.waiting.set(key, settle);
        return () => this.waiting.delete(key);
      },
      send,
      silence: () => {
        const silence: NoteAnswer = { action, id, ok: false, reason: 'unavailable' };
        this.timedOut.add(silence);
        return silence;
      },
    });
  }

  private publish(): void {
    const items = new Map<string, PublishedItem>();
    const notes = [...this.views.values()].map((view) => {
      const mine = view.id in this.keys;
      const before = this.items.get(view.id);
      // A note that did not change keeps its object, so that what shows it can tell that there is nothing to draw again.
      const item = before && before.view === view && before.mine === mine ? before.item : this.itemOf(view, mine);
      items.set(view.id, { view, mine, item });
      return item;
    });
    this.items = items;
    this.snapshot = { notes, spotlight: this.spotlighted, problem: this.problem };
    for (const listener of this.listeners) {
      listener();
    }
  }

  private itemOf(view: NoteView, mine: boolean): NoteItem {
    return {
      id: view.id,
      region: view.region,
      x: view.x,
      y: view.y,
      stackId: view.hidden ? null : view.stackId,
      hidden: view.hidden,
      text: view.hidden ? '' : textOf(view.content),
      content: view.hidden ? null : view.content,
      mine,
      owner: view.hidden ? null : view.owner,
      carried: view.hidden ? 0 : view.carried,
      review: view.hidden ? null : view.review,
    };
  }
}
