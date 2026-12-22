import { clampToField, NOTE_SIZE, NUDGE, NUDGE_FAR, type Region } from '@retroquack/shared';
import { memo, useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react';
import { assetUrl } from '../assetUrl.ts';
import type { NoteItem } from '../net/NoteBook.ts';
import { es } from './es.ts';
import { NOTE_SHORTCUTS, noteKeyHintId, noteKeySet } from './noteKeySets.ts';
import { REGION_TONES } from './regionTones.ts';
import { RichText } from './RichText.tsx';

/** How far the pointer moves before a press becomes a drag, in screen pixels. A plain click selects. */
const DRAG_THRESHOLD = 5;
/** A held arrow key sends one move after this pause, so that the server sees one step and not thirty. */
const NUDGE_SETTLE_MS = 160;
const INCOGNITO_DUCK = assetUrl('office/incognito-duck.png');
const TILTS = ['-0.8deg', '0.6deg', '-0.3deg', '1deg'];
/** How near the middle of another note a drop has to land to stack onto it, as a fraction of that note's size. */
const STACK_REACH = 0.3;
/** How many trailing characters of the note id pick its tilt, read as hexadecimal. */
const TILT_SEED_LENGTH = 2;
/** The layer of a note while it is being dragged, above every note at rest. */
const DRAGGING_LAYER = 5000;

interface Props {
  note: NoteItem;
  region: Region;
  /** The size of one unit of the field on screen. */
  scale: number;
  /** How many notes share its stack, which a screen reader is told. */
  stackSize: number;
  selected: boolean;
  /** The note may be moved by this person now. */
  movable: boolean;
  /** The note may be edited by this person now. */
  editable: boolean;
  spotlit: boolean;
  /** The base id of the hints about the keys of a note, which every note of the layer shares. */
  keysId: string;
  /** The notes of the board are turning over from the duck to their text. It is the same for every note, so it says nothing about who wrote which. */
  turning?: boolean;
  /** What the last vote about this note came to, such as "3 votos", while its results are on show. */
  tally?: string;
  /** What the closing review decided about the action is shown, which it is from that review on. */
  showReview?: boolean;
  onSelect: (id: string) => void;
  onMove: (id: string, x: number, y: number) => void;
  /** The note was dropped on the middle of another one. */
  onStack: (id: string, onto: string) => void;
  onEdit: (id: string) => void;
  onDelete: (id: string) => void;
  onEscape: () => void;
}

/** The note that is under the pointer, when the pointer is near its middle, which is what a drop to stack means. */
function noteUnder(x: number, y: number, except: string): string | null {
  for (const element of document.elementsFromPoint?.(x, y) ?? []) {
    const id = (element as HTMLElement).dataset?.noteId;
    if (!id || id === except) {continue;}
    const box = element.getBoundingClientRect();
    const near = Math.abs(x - (box.left + box.width / 2)) < box.width * STACK_REACH && Math.abs(y - (box.top + box.height / 2)) < box.height * STACK_REACH;
    return near ? id : null;
  }
  return null;
}

/** Where a press started, and where the note was then. `moved` turns true once the pointer has gone past the drag threshold. */
interface Origin {
  pointerX: number;
  pointerY: number;
  x: number;
  y: number;
  moved: boolean;
}

/** The place that a drag has taken the note to, or null while the pointer is still within the threshold of the press. The first call past the threshold marks the origin as moved. */
function pulledTo(origin: Origin, event: PointerEvent<HTMLDivElement>, scale: number): { x: number; y: number } | null {
  const dx = event.clientX - origin.pointerX;
  const dy = event.clientY - origin.pointerY;
  if (!origin.moved && Math.hypot(dx, dy) < DRAG_THRESHOLD) {return null;}
  origin.moved = true;
  return clampToField({ x: origin.x + dx / scale, y: origin.y + dy / scale });
}

/** The move that an arrow key asks for, or undefined for any other key. */
function arrowOffset(key: string, step: number): [number, number] | undefined {
  const arrows: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
  return arrows[key];
}

/** What a key that is not an arrow can ask of the note. */
type KeyAction = 'edit' | 'delete' | 'escape';

/** What a key that is not an arrow asks of the note. Editing and deleting are for the people who may edit it. */
function keyAction(key: string, editable: boolean): KeyAction | null {
  if (key === 'Escape') {return 'escape';}
  if (!editable) {return null;}
  if (key === 'Enter') {return 'edit';}
  return key === 'Delete' || key === 'Backspace' ? 'delete' : null;
}

interface KeyContext {
  id: string;
  movable: boolean;
  editable: boolean;
  nudge: (arrow: readonly [number, number]) => void;
  onEdit: (id: string) => void;
  onDelete: (id: string) => void;
  onEscape: () => void;
}

/** The keyboard of a note: the arrows move it, Enter edits it, Delete and Backspace remove it, and Escape lets go of it. Keys that reach it from inside it are not its own. */
function noteKey(event: KeyboardEvent<HTMLDivElement>, { id, movable, editable, nudge, onEdit, onDelete, onEscape }: KeyContext) {
  if (event.target !== event.currentTarget) {return;}
  const arrow = arrowOffset(event.key, event.shiftKey ? NUDGE_FAR : NUDGE);
  if (arrow) {
    event.preventDefault();
    if (movable) {nudge(arrow);}
    return;
  }
  const action = keyAction(event.key, editable);
  if (action === 'escape') {
    onEscape();
  } else if (action) {
    event.preventDefault();
    if (action === 'edit') {onEdit(id);}
    else {onDelete(id);}
  }
}

interface GestureInput {
  id: string;
  x: number;
  y: number;
  scale: number;
  movable: boolean;
  onSelect: (id: string) => void;
  onMove: (id: string, x: number, y: number) => void;
  onStack: (id: string, onto: string) => void;
}

/**
 * The moves of a note: dragging it with the pointer and nudging it with the arrow keys. `draft` is where the note is while a gesture is under way, and null when it is where the server says.
 *
 * Between gestures the note follows the server. Within one, the handlers keep the place that the gesture reached.
 */
function useNoteGestures({ id, x, y, scale, movable, onSelect, onMove, onStack }: GestureInput) {
  const [draft, setDraft] = useState<{ x: number; y: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  const start = useRef<Origin | null>(null);
  const settle = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef({ x, y });
  useEffect(() => {
    if (!start.current && !settle.current) {latest.current = { x, y };}
  }, [x, y]);
  useEffect(
    () => () => {
      if (settle.current !== null) {clearTimeout(settle.current);}
    },
    [],
  );

  const press = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) {return;}
    onSelect(id);
    if (!movable) {return;}
    event.currentTarget.setPointerCapture?.(event.pointerId);
    start.current = { pointerX: event.clientX, pointerY: event.clientY, x, y, moved: false };
  };
  const drag = (event: PointerEvent<HTMLDivElement>) => {
    const origin = start.current;
    if (!origin) {return;}
    const next = pulledTo(origin, event, scale);
    if (!next) {return;}
    setDragging(true);
    latest.current = next;
    setDraft(next);
  };
  const release = (event: PointerEvent<HTMLDivElement>) => {
    const origin = start.current;
    start.current = null;
    setDragging(false);
    if (!origin?.moved) {return;}
    const onto = noteUnder(event.clientX, event.clientY, id);
    const end = latest.current;
    setDraft(null);
    if (onto) {onStack(id, onto);}
    else {onMove(id, end.x, end.y);}
  };
  const nudge = (arrow: readonly [number, number]) => {
    const next = clampToField({ x: latest.current.x + arrow[0], y: latest.current.y + arrow[1] });
    latest.current = next;
    setDraft(next);
    if (settle.current !== null) {clearTimeout(settle.current);}
    settle.current = setTimeout(() => {
      settle.current = null;
      onMove(id, latest.current.x, latest.current.y);
      setDraft(null);
    }, NUDGE_SETTLE_MS);
  };

  return { draft, dragging, press, drag, release, nudge };
}

/** What the action shows besides its text: who owns it, how long it has been carried, and what the review decided. Nothing while the note is hidden. */
function noteFacts(note: NoteItem, review: NoteItem['review']): string[] {
  if (note.hidden) {return [];}
  return [note.owner ? es.notes.action.owner(note.owner) : null, note.carried > 0 ? es.notes.action.carried(note.carried) : null, review ? es.notes.action.review[review] : null].filter((fact): fact is string => fact !== null);
}

/** What a screen reader says of the note: its text and the size of its stack, then the tally and the facts. A hidden note says only where it is. */
function noteLabel(note: NoteItem, region: Region, stackSize: number, tally: string | undefined, facts: readonly string[]): string {
  if (note.hidden) {return es.notes.hidden(es.regions[region].title);}
  const shown = es.notes.shown(note.text, stackSize);
  const counted = tally ? `${shown} ${es.vote.tally.aria(tally)}` : shown;
  return facts.length > 0 ? `${counted}. ${facts.join('. ')}` : counted;
}

interface DataInput {
  hidden: boolean;
  selected: boolean;
  dragging: boolean;
  spotlit: boolean;
  turning: boolean | undefined;
  carried: boolean;
  review: NoteItem['review'];
}

/** The `data-*` attributes that the styles and the tests of a note read. A state that is off leaves its attribute out. */
function noteData({ hidden, selected, dragging, spotlit, turning, carried, review }: DataInput) {
  return {
    'data-hidden': hidden || undefined,
    'data-selected': selected || undefined,
    'data-dragging': dragging || undefined,
    'data-spotlit': spotlit || undefined,
    'data-turning': turning || undefined,
    'data-carried': (!hidden && carried) || undefined,
    'data-review': review ?? undefined,
  };
}

/** The face of the note: its text, or the duck while it is hidden. */
function NoteBody({ note }: Readonly<{ note: NoteItem }>) {
  if (note.hidden) {return <img className="incognito" src={INCOGNITO_DUCK} alt="" draggable={false} />;}
  if (!note.content) {return null;}
  return <RichText className="note-text" document={note.content} />;
}

/** The marks over the face of the note: the duck that the notes turn to and the tally of the last vote. Neither shows on a hidden note. */
function NoteMarks({ hidden, turning, tally }: Readonly<{ hidden: boolean; turning: boolean | undefined; tally: string | undefined }>) {
  return (
    <>
      {turning && !hidden && (
        <span className="note-turn-duck" aria-hidden>
          <img className="incognito" src={INCOGNITO_DUCK} alt="" draggable={false} />
        </span>
      )}
      {tally && !hidden && (
        <span className="note-tally" aria-hidden>
          {tally}
        </span>
      )}
    </>
  );
}

/** The facts of the action as short chips, for the eyes: a screen reader has them in the label of the note. */
function NoteFacts({ note, review, facts }: Readonly<{ note: NoteItem; review: NoteItem['review']; facts: readonly string[] }>) {
  if (facts.length === 0) {return null;}
  return (
    <span className="note-facts" aria-hidden>
      {note.owner && <span className="note-fact">{note.owner}</span>}
      {note.carried > 0 && <span className="note-fact">{es.notes.action.carriedShort(note.carried)}</span>}
      {review && (
        <span className="note-fact" data-kind={review}>
          {es.notes.action.review[review]}
        </span>
      )}
    </span>
  );
}

/**
 * One post-it on the board. It shows its text, or the incognito duck when the text is not for this person yet. It never shows who wrote it.
 *
 * It renders again only when one of its own props changes, so a change to one note leaves the others alone. That holds as long as the callbacks it receives are stable and the note keeps its identity while it is unchanged.
 */
function NoteCardView({ note, region, scale, stackSize, selected, movable, editable, spotlit, keysId, turning, tally, showReview = false, onSelect, onMove, onStack, onEdit, onDelete, onEscape }: Readonly<Props>) {
  const { id, x, y, hidden } = note;
  const { draft, dragging, press, drag, release, nudge } = useNoteGestures({ id, x, y, scale, movable, onSelect, onMove, onStack });

  const at = draft ?? { x, y };
  const tilt = TILTS[Number.parseInt(id.slice(-TILT_SEED_LENGTH), 16) % TILTS.length];

  const review = showReview ? note.review : null;
  const facts = noteFacts(note, review);
  const label = noteLabel(note, region, stackSize, tally, facts);
  const keySet = noteKeySet(movable, editable);
  return (
    <div
      role="option"
      tabIndex={0}
      aria-label={label}
      aria-selected={selected}
      aria-describedby={keySet ? noteKeyHintId(keysId, keySet) : undefined}
      aria-keyshortcuts={keySet ? NOTE_SHORTCUTS[keySet] : undefined}
      data-note-id={id}
      {...noteData({ hidden, selected, dragging, spotlit, turning, carried: note.carried > 0, review })}
      className={`note-card ${REGION_TONES[region].note}`}
      style={{ left: at.x * scale, top: at.y * scale, width: NOTE_SIZE.width * scale, '--note-height': `${NOTE_SIZE.height * scale}px`, '--note-layer': dragging ? DRAGGING_LAYER : Math.round(at.x + at.y), rotate: tilt } as CSSProperties}
      onPointerDown={press}
      onPointerMove={drag}
      onPointerUp={release}
      onPointerCancel={release}
      onFocus={() => onSelect(id)}
      onKeyDown={(event) => noteKey(event, { id, movable, editable, nudge, onEdit, onDelete, onEscape })}
    >
      <NoteBody note={note} />
      <NoteMarks hidden={hidden} turning={turning} tally={tally} />
      <NoteFacts note={note} review={review} facts={facts} />
      {stackSize > 1 && (
        <span className="note-stack" aria-hidden>
          {stackSize}
        </span>
      )}
    </div>
  );
}

export const NoteCard = memo(NoteCardView);
