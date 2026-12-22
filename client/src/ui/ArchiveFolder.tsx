import { REGIONS, type ArchivedBoard, type ArchiveList, type ArchivedVote } from '@retroquack/shared';
import { motion } from 'motion/react';
import { Dialog, Tabs } from 'radix-ui';
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import type { ScreenRect } from '../bridge/officeBridge.ts';
import type { ArchiveBook, ArchiveFailure, ArchiveState } from '../net/ArchiveBook.ts';
import { CloseTab } from './CloseTab.tsx';
import { downloadMarkdown } from './exportBoard.ts';
import { es } from './es.ts';
import { NoteRegion } from './NoteRegion.tsx';
import { OfficeWindow } from './OfficeWindow.tsx';
import { RichText } from './RichText.tsx';
import { archivedTallies, ZONE_SWATCHES } from './voteTallies.ts';

const MAX_WIDTH = 1040;
const TABS_HEIGHT = 36;
const NO_RETROS: ArchiveList['retros'] = [];
/** How many folder tabs show at once. The rest are reached with the arrows at either end, which turn the strip by this many. */
export const TABS_PER_PAGE = 5;

interface Props {
  open: boolean;
  cabinet: ScreenRect | undefined;
  book: ArchiveBook;
  onClose: () => void;
  onFiled: () => void;
}

/** The date of a closing as a person reads it, in the language of the interface. */
function readableDate(closedAt: string): string {
  const date = new Date(closedAt);
  return Number.isNaN(date.getTime()) ? closedAt.slice(0, 10) : date.toLocaleDateString('es', { dateStyle: 'long' });
}

/** The closed retros, one tab each, in a folder that comes out of the filing cabinet and goes back into it. Everything in it is read-only. */
export function ArchiveFolder({ open, cabinet, book, onClose, onFiled }: Readonly<Props>) {
  const state = useSyncExternalStore(book.subscribe, book.getSnapshot);
  const [chosen, setChosen] = useState<string | null>(null);
  const [first, setFirst] = useState(0);
  const retros = state.list?.retros ?? NO_RETROS;
  const selected = selectedId(retros, chosen);
  /** Turns the strip to another page and opens its first tab, so that a tab of the page that is on view is always the selected one. */
  const turn = useCallback(
    (start: number) => {
      setFirst(start);
      setChosen(retros[start]?.id ?? null);
    },
    [retros],
  );

  // A retro may have closed since the folder was last open, so every opening asks again.
  useEffect(() => {
    if (open) {book.refresh();}
  }, [open, book]);
  useEffect(() => {
    if (open && selected) {book.open(selected);}
  }, [open, selected, book]);

  return (
    <OfficeWindow open={open} from={cabinet} maxWidth={MAX_WIDTH} topSpace={TABS_HEIGHT} description={es.folder.description} cover onClose={onClose} onFiled={onFiled}>
      <Tabs.Root value={selected ?? ''} onValueChange={setChosen}>
        {retros.length > 0 && <FolderTabs retros={retros} first={first} total={state.list?.total ?? retros.length} onTurn={turn} />}
        <FolderSheet state={state} selected={selected} book={book} />
      </Tabs.Root>
      <CloseTab>{es.folder.close}</CloseTab>
    </OfficeWindow>
  );
}

/** The sheet of the folder: the board of the selected retro when it is here, and what is known about it when it is not. */
function FolderSheet({ state, selected, book }: Readonly<{ state: ArchiveState; selected: string | null; book: ArchiveBook }>) {
  const board = selected ? state.boards[selected] : undefined;
  const failure = selected ? state.failures[selected] : undefined;
  return (
    <div className="folder-back">
      <Tabs.Content value={selected ?? ''} forceMount asChild>
      <motion.div key={selected ?? 'none'} className="sheet" initial={{ y: 36, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ duration: 0.25, ease: 'easeOut' }}>
        {board ? <Sheet board={board} /> : <Unopened state={state} selected={selected} failure={failure} book={book} />}
      </motion.div>
      </Tabs.Content>
    </div>
  );
}

/** The retro that is open: the chosen one while it is still in the list, and the first of the list otherwise. */
function selectedId(retros: ArchiveList['retros'], chosen: string | null): string | null {
  return retros.find((retro) => retro.id === chosen)?.id ?? retros[0]?.id ?? null;
}

/** The strip of tabs, with the arrows that turn it when the retros do not fit in one page. */
function FolderTabs({ retros, first, total, onTurn }: Readonly<{ retros: ArchiveList['retros']; first: number; total: number; onTurn: (start: number) => void }>) {
  const shown = retros.slice(first, first + TABS_PER_PAGE);
  const paged = retros.length > TABS_PER_PAGE;
  const newer = useCallback(() => onTurn(Math.max(0, first - TABS_PER_PAGE)), [onTurn, first]);
  const older = useCallback(() => onTurn(first + TABS_PER_PAGE), [onTurn, first]);
  return (
    <div className="folder-tabs">
      {paged && <TabsArrow label={es.folder.newerTabs} disabled={first === 0} onClick={newer} path="M10 3 5 8l5 5" />}
      <Tabs.List className="folder-tablist" aria-label={es.folder.archive}>
        {shown.map((retro) => (
          <Tabs.Trigger key={retro.id} value={retro.id} className="folder-tab">
            {es.folder.tab(retro.sprint, retro.title)}
          </Tabs.Trigger>
        ))}
      </Tabs.List>
      {paged && <TabsArrow label={es.folder.olderTabs} disabled={first + TABS_PER_PAGE >= retros.length} onClick={older} path="m6 3 5 5-5 5" />}
      {paged && (
        <span className="sr-only" aria-live="polite">
          {es.folder.tabsShown(first + 1, Math.min(first + TABS_PER_PAGE, retros.length), total)}
        </span>
      )}
    </div>
  );
}

/** What the folder says while no board is on its sheet: the state of the list, then the state of the selected retro. */
function Unopened({ state, selected, failure, book }: Readonly<{ state: ArchiveState; selected: string | null; failure: ArchiveFailure | undefined; book: ArchiveBook }>) {
  const refresh = useCallback(() => book.refresh(), [book]);
  const retry = useCallback((id: string) => book.retry(id), [book]);
  return (
    <>
      <header className="relative mb-5 pr-40">
        <Dialog.Title className="font-display text-3xl leading-tight font-bold text-balance">{es.folder.archive}</Dialog.Title>
      </header>
      <ListNotice state={state} onRetry={refresh} />
      <SelectedNotice selected={selected} failure={failure} onRetry={retry} />
    </>
  );
}

/** The notice about the list of retros: it is on its way, it failed, or it is empty. */
function ListNotice({ state, onRetry }: Readonly<{ state: ArchiveState; onRetry: () => void }>) {
  const loading = state.list === null && !state.listFailed;
  const empty = state.list !== null && state.list.retros.length === 0;
  return (
    <>
      {loading && <output className="block">{es.folder.loading}</output>}
      {state.listFailed && (
        <div role="alert" className="folder-message">
          <p>{es.folder.failed}</p>
          <button type="button" className="small-button" onClick={onRetry}>
            {es.folder.retry}
          </button>
        </div>
      )}
      {empty && (
        <div className="board-none">
          <p className="font-display text-xl font-semibold">{es.folder.empty}</p>
          <p className="mt-1 text-[#4b556b]">{es.folder.emptyHelp}</p>
        </div>
      )}
    </>
  );
}

/** The notice about the selected retro: its board is on its way, or it could not be had. */
function SelectedNotice({ selected, failure, onRetry }: Readonly<{ selected: string | null; failure: ArchiveFailure | undefined; onRetry: (id: string) => void }>) {
  if (!selected) {return null;}
  if (!failure) {return <output className="block">{es.folder.loading}</output>;}
  return (
    <div role="alert" className="folder-message">
      <p>{failure === 'absent' ? es.folder.absent : es.folder.failed}</p>
      {failure === 'unavailable' && (
        <button type="button" className="small-button" onClick={() => onRetry(selected)}>
          {es.folder.retry}
        </button>
      )}
    </div>
  );
}

/** An arrow at the end of the strip of tabs. It stays focusable at the ends, like the arrows of a region. */
function TabsArrow({ label, disabled, onClick, path }: Readonly<{ label: string; disabled: boolean; onClick: () => void; path: string }>) {
  return (
    <button type="button" className="folder-tab folder-tab-arrow" aria-label={label} title={label} aria-disabled={disabled} onClick={() => !disabled && onClick()}>
      <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden>
        <path d={path} />
      </svg>
    </button>
  );
}

/** The board of one closed retro, as it was closed. */
function Sheet({ board }: Readonly<{ board: ArchivedBoard }>) {
  const tallies = archivedTallies(board.votes);
  return (
    <>
      <header className="relative mb-5 pr-40">
        <Dialog.Title asChild>
          <h2 className="font-display text-3xl leading-tight font-bold text-balance">
            <RichText document={board.title} inline />
          </h2>
        </Dialog.Title>
        {board.subtitle && (
          <div className="mt-1 text-[#4b556b]">
            <RichText document={board.subtitle} />
          </div>
        )}
        <p className="board-chips folder-chips">
          {board.sprint !== null && <span>{es.folder.sprint(board.sprint)}</span>}
          <span>{es.folder.closedOn(readableDate(board.closedAt))}</span>
          <span>{es.folder.readOnly}</span>
        </p>
        <span className="stamp">{es.folder.archived}</span>
      </header>
      <div className="folder-tools">
        <button type="button" className="small-button" onClick={() => downloadMarkdown(board)}>
          {es.folder.export.button}
        </button>
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        {REGIONS.map((id) => (
          <NoteRegion key={id} id={id} notes={board.notes.filter((note) => note.region === id)} tallies={tallies} />
        ))}
      </div>
      {board.votes.length > 0 && <Votes votes={board.votes} />}
    </>
  );
}

/** What each vote of the retro came to. A split that was never kept is not made up: only how many people answered. */
function Votes({ votes }: Readonly<{ votes: readonly ArchivedVote[] }>) {
  return (
    <section aria-label={es.folder.votes} className="folder-votes">
      <h3 className="font-display text-lg font-semibold">{es.folder.votes}</h3>
      <ul>
        {votes.map((vote) => {
          const most = Math.max(1, ...(vote.totals ?? [0]));
          return (
            <li key={vote.id}>
              <p className="font-semibold">{vote.question}</p>
              <p className="text-sm text-[#4b556b]">{vote.mode === 'zones' ? es.folder.vote.zones : es.folder.vote.anonymous}</p>
              {vote.totals ? (
                <>
                  <ul className="archive-results">
                    {vote.options.map((option, index) => (
                      <li key={option}>
                        <span className="archive-swatch" style={{ background: ZONE_SWATCHES[index] }} aria-hidden />
                        <span>{option}</span>
                        <span className="archive-bar" aria-hidden>
                          <span style={{ width: `${((vote.totals?.[index] ?? 0) / most) * 100}%`, background: ZONE_SWATCHES[index] }} />
                        </span>
                        <span className="tabular-nums">{es.folder.vote.count(vote.totals?.[index] ?? 0)}</span>
                      </li>
                    ))}
                  </ul>
                  <p className="text-sm text-[#4b556b]">{es.folder.vote.answered(vote.answered, vote.eligible)}</p>
                </>
              ) : (
                <p className="text-sm text-[#4b556b]">{es.folder.vote.hidden(vote.answered)}</p>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
