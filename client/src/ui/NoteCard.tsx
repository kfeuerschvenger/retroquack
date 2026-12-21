import { clampToField, NOTE_SIZE, NUDGE, NUDGE_FAR, type Region } from '@retroquack/shared';
import { memo, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { assetUrl } from '../assetUrl.ts';
import type { NoteItem } from '../net/NoteBook.ts';
import { es } from './es.ts';
import { REGION_TONES } from './regionTones.ts';
import { RichText } from './RichText.tsx';

/** How far the pointer moves before a press becomes a drag, in screen pixels. A plain click selects. */
const DRAG_THRESHOLD = 5;
/** A held arrow key sends one move after this pause, so that the server sees one step and not thirty. */
const NUDGE_SETTLE_MS = 160;
const INCOGNITO_DUCK = assetUrl('office/incognito-duck.png');
const TILTS = ['-0.8deg', '0.6deg', '-0.3deg', '1deg'];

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
  /** The notes of the board are turning over from the duck to their text. It is the same for every note, so it says nothing about who wrote which. */
  turning?: boolean;
  /** What the last vote about this note came to, such as "3 votos", while its results are on show. */
  tally?: string | undefined;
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
    if (!id || id === except) continue;
    const box = element.getBoundingClientRect();
    const near = Math.abs(x - (box.left + box.width / 2)) < box.width * 0.3 && Math.abs(y - (box.top + box.height / 2)) < box.height * 0.3;
    return near ? id : null;
  }
  return null;
}

/**
 * One post-it on the board. It shows its text, or the incognito duck when the text is not for this person yet. It never shows who wrote it.
 *
 * It renders again only when one of its own props changes, so a change to one note leaves the others alone. That holds as long as the callbacks it receives are stable and the note keeps its identity while it is unchanged.
 */
export const NoteCard = memo(function NoteCard({ note, region, scale, stackSize, selected, movable, editable, spotlit, turning, tally, showReview = false, onSelect, onMove, onStack, onEdit, onDelete, onEscape }: Props) {
  const { id, x, y, hidden } = note;
  const [draft, setDraft] = useState<{ x: number; y: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  const start = useRef<{ pointerX: number; pointerY: number; x: number; y: number; moved: boolean } | null>(null);
  const settle = useRef<ReturnType<typeof setTimeout>>(undefined);
  const latest = useRef({ x, y });
  // Between gestures, the note is where the server says. Within one, the handlers below keep the place that the gesture reached.
  useEffect(() => {
    if (!start.current && !settle.current) latest.current = { x, y };
  }, [x, y]);
  useEffect(() => () => clearTimeout(settle.current), []);

  const at = draft ?? { x, y };
  const tilt = TILTS[Number.parseInt(id.slice(-2), 16) % TILTS.length];

  const press = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    onSelect(id);
    if (!movable) return;
    event.currentTarget.setPointerCapture?.(event.pointerId);
    start.current = { pointerX: event.clientX, pointerY: event.clientY, x, y, moved: false };
  };
  const drag = (event: PointerEvent<HTMLDivElement>) => {
    const origin = start.current;
    if (!origin) return;
    const dx = event.clientX - origin.pointerX;
    const dy = event.clientY - origin.pointerY;
    if (!origin.moved && Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
    origin.moved = true;
    setDragging(true);
    const next = clampToField({ x: origin.x + dx / scale, y: origin.y + dy / scale });
    latest.current = next;
    setDraft(next);
  };
  const release = (event: PointerEvent<HTMLDivElement>) => {
    const origin = start.current;
    start.current = null;
    setDragging(false);
    if (!origin?.moved) return;
    const onto = noteUnder(event.clientX, event.clientY, id);
    const end = latest.current;
    setDraft(null);
    if (onto) onStack(id, onto);
    else onMove(id, end.x, end.y);
  };

  const key = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget) return;
    const step = event.shiftKey ? NUDGE_FAR : NUDGE;
    const arrows: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    const arrow = arrows[event.key];
    if (arrow) {
      event.preventDefault();
      if (!movable) return;
      const next = clampToField({ x: latest.current.x + arrow[0], y: latest.current.y + arrow[1] });
      latest.current = next;
      setDraft(next);
      clearTimeout(settle.current);
      settle.current = setTimeout(() => {
        settle.current = undefined;
        onMove(id, latest.current.x, latest.current.y);
        setDraft(null);
      }, NUDGE_SETTLE_MS);
    } else if (event.key === 'Enter' && editable) {
      event.preventDefault();
      onEdit(id);
    } else if ((event.key === 'Delete' || event.key === 'Backspace') && editable) {
      event.preventDefault();
      onDelete(id);
    } else if (event.key === 'Escape') {
      onEscape();
    }
  };

  const review = showReview ? note.review : null;
  const facts = hidden ? [] : [note.owner ? es.notes.action.owner(note.owner) : null, note.carried > 0 ? es.notes.action.carried(note.carried) : null, review ? es.notes.action.review[review] : null].filter((fact): fact is string => fact !== null);
  const label = hidden ? es.notes.hidden(es.regions[region].title) : `${es.notes.shown(note.text, stackSize)}${tally ? ` ${es.vote.tally.aria(tally)}` : ''}${facts.length > 0 ? `. ${facts.join('. ')}` : ''}`;
  return (
    <div
      role="group"
      tabIndex={0}
      aria-label={label}
      aria-description={movable || editable ? es.notes.keys : undefined}
      data-note-id={id}
      data-hidden={hidden || undefined}
      data-selected={selected || undefined}
      data-dragging={dragging || undefined}
      data-spotlit={spotlit || undefined}
      data-turning={turning || undefined}
      data-carried={(!hidden && note.carried > 0) || undefined}
      data-review={review ?? undefined}
      className={`note-card ${REGION_TONES[region].note}`}
      style={{ left: at.x * scale, top: at.y * scale, width: NOTE_SIZE.width * scale, height: NOTE_SIZE.height * scale, zIndex: dragging ? 5000 : Math.round(at.x + at.y), rotate: tilt }}
      onPointerDown={press}
      onPointerMove={drag}
      onPointerUp={release}
      onPointerCancel={release}
      onFocus={() => onSelect(id)}
      onKeyDown={key}
    >
      {hidden ? <img className="incognito" src={INCOGNITO_DUCK} alt="" draggable={false} /> : note.content && <RichText className="note-text" document={note.content} />}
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
      {facts.length > 0 && (
        <span className="note-facts" aria-hidden>
          {note.owner && <span className="note-fact">{note.owner}</span>}
          {note.carried > 0 && <span className="note-fact">{es.notes.action.carriedShort(note.carried)}</span>}
          {review && (
            <span className="note-fact" data-kind={review}>
              {es.notes.action.review[review]}
            </span>
          )}
        </span>
      )}
      {stackSize > 1 && (
        <span className="note-stack" aria-hidden>
          {stackSize}
        </span>
      )}
    </div>
  );
});
