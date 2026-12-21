import { REGIONS, type Region, type RetroAnswer } from '@retroquack/shared';
import { Dialog } from 'radix-ui';
import type { CSSProperties, ReactNode } from 'react';
import type { ScreenRect } from '../bridge/officeBridge.ts';
import type { RetroView } from '../net/useRetro.ts';
import { BoardRegion } from './BoardRegion.tsx';
import { CloseTab } from './CloseTab.tsx';
import { es } from './es.ts';
import { OfficeWindow } from './OfficeWindow.tsx';
import { RichText } from './RichText.tsx';
import { useRequest } from './useRequest.ts';
import { useViewportHeight } from './useViewportHeight.ts';

const MAX_WIDTH = 1180;
/** An expanded region takes the whole width that the viewport allows. */
const EXPANDED_WIDTH = 4000;
/** Room above the window for its close tab, which stands 34px over the top edge. It also keeps that tab under the controls that sit in the top corners of the screen. */
const TOP_SPACE = 120;
/** On a window shorter than this, as a large screen at 200% zoom is, the room above is cut to the tab and a small margin so that the board keeps its height. */
const SHORT_WINDOW = 640;
const SHORT_TOP_SPACE = 64;

/** The room above the board for the window of the screen that this is. */
const topSpaceFor = (height: number) => (height <= SHORT_WINDOW ? SHORT_TOP_SPACE : TOP_SPACE);

interface Props {
  open: boolean;
  /** Where the board is on screen, which is where the window comes from. */
  board: ScreenRect | undefined;
  retro: RetroView;
  /** Whether this person facilitates, who is the only one that expands regions. */
  facilitating: boolean;
  onExpand: (region: Region | null) => Promise<RetroAnswer>;
  /** The notes of a region. This is the seam where the notes of a retro enter the board. */
  renderNotes?: (region: Region) => ReactNode;
  /** A hint that sits on the board, when there is one to show. */
  hint?: ReactNode;
  /** What sits over the whole board: the note in the spotlight, and the notices about notes. */
  overlay?: ReactNode;
  onClose: () => void;
  onFiled: () => void;
}

/** The retro board, as a large window that comes out of the board on the wall. The office stays visible around its edge. */
export function BoardWindow({ open, board, retro, facilitating, onExpand, renderNotes, hint, overlay, onClose, onFiled }: Props) {
  const viewportHeight = useViewportHeight();
  const { run, pending: busy, message } = useRequest(es.board.problems);
  const { phase, expanded } = retro;
  const hasRetro = phase !== null;

  const toggle = (region: Region) => run(() => onExpand(expanded === region ? null : region));

  const shown = expanded ? [expanded] : REGIONS;
  return (
    <OfficeWindow open={open} from={board} maxWidth={expanded ? EXPANDED_WIDTH : MAX_WIDTH} topSpace={topSpaceFor(viewportHeight)} description={es.board.description} onClose={onClose} onFiled={onFiled}>
      <div className="board-frame" data-expanded={expanded ?? undefined}>
        <header className="board-header">
          {/* The title holds blocks, so it is a heading by role and not by element: a heading element may not hold a paragraph. */}
          <Dialog.Title asChild>
            <div role="heading" aria-level={2} aria-label={hasRetro ? retro.title : undefined} className="board-title font-display text-2xl leading-tight font-semibold text-balance">
              {hasRetro ? retro.titleDoc ? <RichText document={retro.titleDoc} /> : retro.title : es.board.title}
            </div>
          </Dialog.Title>
          {hasRetro && retro.subtitle && <div className="board-subtitle">{retro.subtitleDoc ? <RichText document={retro.subtitleDoc} /> : retro.subtitle}</div>}
          {hasRetro && (
            <p className="board-chips">
              {retro.sprint > 0 && <span>{es.retro.sprint(retro.sprint)}</span>}
              <span>{es.retro.phases[phase]}</span>
            </p>
          )}
        </header>
        {hasRetro ? (
          <>
            <p role="status" className={expanded && !facilitating ? 'board-notice' : 'sr-only'}>
              {expanded && !facilitating ? es.board.expandedFor : ''}
            </p>
            <div className="board-grid" data-expanded={expanded ?? undefined} style={{ '--rows-narrow': shown.length, '--rows-wide': Math.ceil(shown.length / (expanded ? 1 : 2)) } as CSSProperties}>
              {shown.map((region) => (
                // The key is the region alone, so that expanding or collapsing keeps the toggle that holds the focus.
                <div key={region} className="board-cell">
                  <BoardRegion region={region} phase={phase} expanded={expanded === region} canExpand={facilitating} busy={busy} onToggle={() => void toggle(region)}>
                    {renderNotes?.(region)}
                  </BoardRegion>
                </div>
              ))}
            </div>
            {message && (
              <p role="alert" className="problem board-problem">
                {message}
              </p>
            )}
          </>
        ) : (
          <div className="board-none">
            <p className="font-display text-xl font-semibold">{es.board.noRetro}</p>
            <p className="mt-1 text-[#4b556b]">{es.board.noRetroHelp}</p>
          </div>
        )}
        {hint}
        {overlay}
      </div>
      <CloseTab>{es.board.close}</CloseTab>
    </OfficeWindow>
  );
}
