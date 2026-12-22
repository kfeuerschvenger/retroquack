import { PHASES, regionAccess, type Phase, type Region } from '@retroquack/shared';
import type { ReactNode } from 'react';
import { es } from './es.ts';
import { REGION_TONES } from './regionTones.ts';

/** A closed region either has not opened yet or has already taken its notes, and the phases ahead tell which. */
function opensLater(phase: Phase, region: Region): boolean {
  return PHASES.slice(PHASES.indexOf(phase) + 1).some((later) => regionAccess(later, region) === 'open');
}

interface Props {
  region: Region;
  /** The phase of the open retro, which decides whether the region takes notes. */
  phase: Phase;
  /** Whether the facilitator has expanded this region for everybody. */
  expanded: boolean;
  /** Whether this person may expand and collapse regions. */
  canExpand: boolean;
  /** Whether a request to expand or collapse is on its way. */
  busy: boolean;
  /** Asks to expand this region, or to collapse it when it is the expanded one. It is told which region is asking. */
  onToggle: (region: Region) => void;
  /** Where the notes of the region go. Without any, an open region shows that it has none yet. */
  children?: ReactNode;
}

/** What the access pill says. A closed region says whether it is still to come or already over. */
function pillText(access: ReturnType<typeof regionAccess>, later: boolean): string {
  if (access !== 'closed') {return es.board.access[access];}
  return later ? es.board.access.notYet : es.board.access.over;
}

/** One region of the live board: a sheet of paper taped to the cork, with its title, its guiding questions and a place for notes. */
export function BoardRegion({ region, phase, expanded, canExpand, busy, onToggle, children }: Readonly<Props>) {
  const { title, questions } = es.regions[region];
  const access = regionAccess(phase, region);
  const label = es.board.expand(title);
  const later = access === 'closed' && opensLater(phase, region);
  const pill = pillText(access, later);

  return (
    <section aria-label={title} data-region={region} data-access={access} data-opens-later={later || undefined} className="board-region">
      <header className={`board-region-head ${REGION_TONES[region].header}`}>
        <h3 className="font-display text-lg font-semibold">{title}</h3>
        <span className="access-pill" data-access={access}>
          {pill}
        </span>
        {canExpand && (
          <button type="button" className="board-expand" aria-label={label} title={label} aria-pressed={expanded} aria-disabled={busy} onClick={() => !busy && onToggle(region)}>
            <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden>
              <path d={expanded ? 'M6 2v4H2M10 2v4h4M6 14v-4H2M10 14v-4h4' : 'M2 6V2h4M14 6V2h-4M2 10v4h4M14 10v4h-4'} />
            </svg>
          </button>
        )}
      </header>
      <p className="px-4 pt-3 text-sm text-[#4b556b]">{questions}</p>
      <div className="board-notes" data-seam="notes">
        {children ?? (access !== 'closed' && <p className="board-empty">{es.board.empty}</p>)}
      </div>
    </section>
  );
}
