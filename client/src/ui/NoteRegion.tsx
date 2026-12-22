import { readingUnits, type ArchivedNote, type Region } from '@retroquack/shared';
import { AnimatePresence, motion } from 'motion/react';
import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { es } from './es.ts';
import { REGION_TONES } from './regionTones.ts';
import { RichText } from './RichText.tsx';

const TILTS = ['-rotate-1', 'rotate-1', '-rotate-2'];
/** The width of a note and the gap after it, in CSS pixels. They match the `.note` and `.notes` styles. */
const NOTE = 132;
const GAP = 12;
/** How many notes a row shows until its width is measured. */
const FIRST_PER_PAGE = 3;
/** The width of a row, in CSS pixels, where it has none to measure. */
const FIRST_ROW_WIDTH = 432;

/** A note of a closed board in the order that it is read, and the pile that it belongs to, counted in its region from 1. */
interface Entry {
  note: ArchivedNote;
  pile: { index: number; size: number } | null;
}

/** The notes of a region as the row reads them: stacks stay together, and each stack is told apart by its number. */
function entriesOf(notes: readonly ArchivedNote[]): Entry[] {
  let piles = 0;
  return readingUnits(notes).flatMap((unit): Entry[] => {
    const [only] = unit;
    if (unit.length === 1 && only) {return [{ note: only, pile: null }];}
    piles += 1;
    return unit.map((note) => ({ note, pile: { index: piles, size: unit.length } }));
  });
}

interface Props {
  id: Region;
  notes: readonly ArchivedNote[];
  /** What the votes about each note came to, by note id. */
  tallies?: ReadonlyMap<string, string>;
}

/** One region of a closed board: a single row of notes, and the arrows that turn to the next ones when they do not all fit. Nothing in it can be changed. */
export function NoteRegion({ id, notes, tallies }: Readonly<Props>) {
  const row = useRef<HTMLDivElement>(null);
  const [perPage, setPerPage] = useState(FIRST_PER_PAGE);
  const [first, setFirst] = useState(0);
  const [direction, setDirection] = useState(1);
  const { title, questions } = es.regions[id];
  const entries = entriesOf(notes);

  useLayoutEffect(() => {
    const element = row.current;
    if (!element) {return undefined;}
    const measure = () => setPerPage(Math.max(1, Math.floor(((element.clientWidth || FIRST_ROW_WIDTH) + GAP) / (NOTE + GAP))));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const pages = Math.max(1, Math.ceil(entries.length / perPage));
  // The first visible note is kept instead of the page number, so a resize does not jump to other notes.
  const page = Math.min(pages - 1, Math.floor(first / perPage));
  const turn = useCallback(
    (step: number) => {
      const next = page + step;
      if (next < 0 || next >= pages) {return;}
      setDirection(step);
      setFirst(next * perPage);
    },
    [page, pages, perPage],
  );

  return (
    <section aria-label={title} data-region={id} className="min-w-0 border border-[#cdd6e2] bg-[#f2f5f8]">
      <header className={`flex min-h-11 items-center justify-between gap-3 px-4 py-1.5 text-white ${REGION_TONES[id].header}`}>
        <h3 className="font-display text-lg font-semibold">{title}</h3>
        {pages > 1 && (
          <div className="flex shrink-0 items-center gap-1">
            <PageButton label={es.folder.previousNotes(title)} disabled={page === 0} step={-1} onTurn={turn} path="M10 3 5 8l5 5" />
            <span aria-live="polite" className="min-w-12 text-center text-sm tabular-nums">
              {es.folder.page(page + 1, pages)}
            </span>
            <PageButton label={es.folder.nextNotes(title)} disabled={page === pages - 1} step={1} onTurn={turn} path="m6 3 5 5-5 5" />
          </div>
        )}
      </header>
      <p className="px-4 pt-2 text-sm text-[#4b556b]">{questions}</p>
      <div ref={row} className="notes-window">
        {entries.length === 0 ? (
          <p className="board-empty">{es.folder.noNotes}</p>
        ) : (
          <AnimatePresence mode="popLayout" initial={false} custom={direction}>
            <motion.ul
              key={page}
              className="notes"
              custom={direction}
              variants={{
                enter: (side: number) => ({ x: side * 120, opacity: 0 }),
                shown: { x: 0, opacity: 1 },
                leave: (side: number) => ({ x: side * -120, opacity: 0 }),
              }}
              initial="enter"
              animate="shown"
              exit="leave"
              transition={{ duration: 0.24, ease: 'easeOut' }}
            >
              {entries.slice(page * perPage, (page + 1) * perPage).map(({ note, pile }, index) => (
                <ArchivedNoteCard key={note.id} note={note} pile={pile} tally={tallies?.get(note.id)} tone={REGION_TONES[id].note} tilt={TILTS[index % TILTS.length]} />
              ))}
            </motion.ul>
          </AnimatePresence>
        )}
      </div>
    </section>
  );
}

function ArchivedNoteCard({ note, pile, tally, tone, tilt }: Readonly<{ note: ArchivedNote; pile: Entry['pile']; tally: string | undefined; tone: string; tilt: string }>) {
  const facts = [note.owner ? es.notes.action.owner(note.owner) : null, note.carried > 0 ? es.notes.action.carried(note.carried) : null].filter((fact): fact is string => fact !== null);
  const hasFacts = facts.length > 0 || Boolean(pile || tally || note.review);
  return (
    <li className={`note ${tone} ${tilt}`} data-note-id={note.id} data-stack={pile?.index}>
      <RichText document={note.content} />
      {hasFacts && (
        <p className="note-facts">
          {pile && <span className="note-fact">{es.folder.stack(pile.index)}</span>}
          {tally && <span className="note-fact" data-kind="tally">{tally}</span>}
          {facts.map((fact) => (
            <span key={fact} className="note-fact">
              {fact}
            </span>
          ))}
          {note.review && (
            <span className="note-fact" data-kind={note.review}>
              {es.notes.action.review[note.review]}
            </span>
          )}
        </p>
      )}
    </li>
  );
}

interface PageButtonProps {
  label: string;
  disabled: boolean;
  /** How many pages the arrow turns by, and to which side. */
  step: number;
  onTurn: (step: number) => void;
  path: string;
}

/** An arrow of the carousel. It stays focusable at the ends, because a disabled button would drop the keyboard focus. */
function PageButton({ label, disabled, step, onTurn, path }: Readonly<PageButtonProps>) {
  return (
    <button type="button" aria-label={label} aria-disabled={disabled} onClick={() => onTurn(step)} className="page-button">
      <svg viewBox="0 0 16 16" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden>
        <path d={path} />
      </svg>
    </button>
  );
}
