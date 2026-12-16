import { AnimatePresence, motion } from 'motion/react';
import { useLayoutEffect, useRef, useState } from 'react';
import { es } from './es.ts';
import type { RegionId } from './pastRetros.ts';

const TONES: Record<RegionId, { header: string; note: string }> = {
  well: { header: 'bg-[#2c5e3a]', note: 'bg-[#cfe6a0]' },
  badly: { header: 'bg-[#9c2a35]', note: 'bg-[#f7b9a8]' },
  ideas: { header: 'bg-[#8a4a12]', note: 'bg-[#ffe98f]' },
  actions: { header: 'bg-[#2f4f8f]', note: 'bg-[#c8e8fa]' },
};
const TILTS = ['-rotate-1', 'rotate-1', '-rotate-2'];
/** The width of a note and the gap after it, in CSS pixels. They match the `.note` and `.notes` styles. */
const NOTE = 132;
const GAP = 12;

/** One region of a board. Notes that do not fit in a row go to further pages, reached with the arrows. */
export function NoteRegion({ id, notes }: { id: RegionId; notes: readonly string[] }) {
  const row = useRef<HTMLDivElement>(null);
  const [perPage, setPerPage] = useState(3);
  const [first, setFirst] = useState(0);
  const [direction, setDirection] = useState(1);
  const { title, questions } = es.regions[id];

  useLayoutEffect(() => {
    const measure = () => setPerPage(Math.max(1, Math.floor(((row.current?.clientWidth || 432) + GAP) / (NOTE + GAP))));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(row.current!);
    return () => observer.disconnect();
  }, []);

  const pages = Math.max(1, Math.ceil(notes.length / perPage));
  // The first visible note is kept instead of the page number, so a resize does not jump to other notes.
  const page = Math.min(pages - 1, Math.floor(first / perPage));
  const turn = (step: number) => {
    const next = page + step;
    if (next < 0 || next >= pages) return;
    setDirection(step);
    setFirst(next * perPage);
  };

  return (
    <section aria-label={title} className="min-w-0 border border-[#cdd6e2] bg-[#f2f5f8]">
      <header className={`flex min-h-11 items-center justify-between gap-3 px-4 py-1.5 text-white ${TONES[id].header}`}>
        <h3 className="font-display text-lg font-semibold">{title}</h3>
        {pages > 1 && (
          <div className="flex shrink-0 items-center gap-1">
            <PageButton label={es.folder.previousNotes(title)} disabled={page === 0} onClick={() => turn(-1)} path="M10 3 5 8l5 5" />
            <span aria-live="polite" className="min-w-12 text-center text-sm tabular-nums">
              {es.folder.page(page + 1, pages)}
            </span>
            <PageButton label={es.folder.nextNotes(title)} disabled={page === pages - 1} onClick={() => turn(1)} path="m6 3 5 5-5 5" />
          </div>
        )}
      </header>
      <p className="px-4 pt-2 text-sm text-[#4b556b]">{questions}</p>
      <div ref={row} className="notes-window">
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
            {notes.slice(page * perPage, (page + 1) * perPage).map((note, index) => (
              <li key={note} className={`note ${TONES[id].note} ${TILTS[index % TILTS.length]}`}>
                {note}
              </li>
            ))}
          </motion.ul>
        </AnimatePresence>
      </div>
    </section>
  );
}

interface PageButtonProps {
  label: string;
  disabled: boolean;
  onClick: () => void;
  path: string;
}

/** An arrow of the carousel. It stays focusable at the ends, because a disabled button would drop the keyboard focus. */
function PageButton({ label, disabled, onClick, path }: PageButtonProps) {
  return (
    <button type="button" aria-label={label} aria-disabled={disabled} onClick={onClick} className="page-button">
      <svg viewBox="0 0 16 16" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden>
        <path d={path} />
      </svg>
    </button>
  );
}
