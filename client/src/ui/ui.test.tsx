import { CHANGELOG, readDocument, textDocument, type ArchivedBoard, type ArchivedNote, type Region } from '@retroquack/shared';
import { act, cleanup, render, renderHook, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { OfficeBridge } from '../bridge/officeBridge.ts';
import { ArchiveBook } from '../net/ArchiveBook.ts';
import { isNewerVersion, useAppVersion } from '../net/appVersion.ts';
import { formatClock, type RetroView } from '../net/useRetro.ts';
import { ArchiveFolder } from './ArchiveFolder.tsx';
import { EmoteBar } from './EmoteBar.tsx';
import { FacilitatorControl } from './FacilitatorControl.tsx';
import { es } from './es.ts';
import { NewsBoard } from './NewsBoard.tsx';
import { NewVersionNotice } from './NewVersionNotice.tsx';
import { RetroBar } from './RetroBar.tsx';
import { RetroControls } from './RetroControls.tsx';
import { needsSpotlightNotice } from './noticeRules.ts';
import { SpotlightNotice } from './SpotlightNotice.tsx';
import { useNews } from './useNews.ts';
import { flightOrigin } from './windowMotion.ts';

// The test browser has no layout, so regions keep their default of three notes per page.
vi.stubGlobal(
  'ResizeObserver',
  class {
    observe() {}
    unobserve() {}
    disconnect() {}
  },
);
afterEach(cleanup);

const cabinet = { x: 1000, y: 100, width: 100, height: 200 };

describe('flightOrigin', () => {
  it('points from the centre of the window to the top drawer', () => {
    const origin = flightOrigin(cabinet, { width: 1200, height: 800 }, 1000);
    expect(origin.x).toBe(450);
    expect(origin.y).toBeCloseTo(-252);
    expect(origin.scale).toBeCloseTo(0.07);
  });
});

/** A retro of the archive. The notes of its regions are the texts given, in the order of the region. */
function closedBoard(sprint: number, notes: Partial<Record<Region, (string | Partial<ArchivedNote> & { text: string })[]>> = {}, extra: Partial<ArchivedBoard> = {}): ArchivedBoard {
  let count = 0;
  const made = (Object.keys(notes) as Region[]).flatMap((region) =>
    (notes[region] ?? []).map((entry): ArchivedNote => {
      count += 1;
      const { text, ...rest } = typeof entry === 'string' ? { text: entry } : entry;
      return { id: (sprint * 1000 + count).toString(16).padStart(24, '0'), region, x: 20, y: 20 + count * 130, stackId: null, content: textDocument(text) as never, owner: null, carried: 0, review: null, ...rest };
    }),
  );
  return { id: `00000000-0000-4000-8000-${String(sprint).padStart(12, '0')}`, title: textDocument(`Retro del sprint ${sprint}`) as never, subtitle: null, sprint, createdAt: '2026-12-01T10:00:00.000Z', closedAt: '2026-12-14T15:00:00.000Z', notes: made, votes: [], ...extra };
}
const entryOf = (board: ArchivedBoard) => ({ id: board.id, sprint: board.sprint, title: `Retro del sprint ${board.sprint}`, closedAt: board.closedAt });

/** A filing cabinet whose office answers from memory. */
function cabinetOf(boards: ArchivedBoard[], total = boards.length) {
  const send = vi.fn();
  const book = new ArchiveBook(send);
  const answerList = () => book.applyList({ retros: boards.map(entryOf), total });
  const answerBoard = (id: string) => {
    const board = boards.find((candidate) => candidate.id === id);
    book.applyBoard(board ? { ok: true, board } : { ok: false, id, reason: 'absent' });
  };
  return { book, send, answerList, answerBoard };
}

describe('ArchiveFolder', () => {
  const props = { cabinet, onClose: () => {}, onFiled: () => {} };
  const latest = closedBoard(41, {
    well: ['Uno', 'Dos', 'Tres', 'Cuatro', 'Cinco', 'Seis', 'Siete'],
    actions: ['Alertas', 'Tapa para el botón'],
  });

  it('asks the office for the closed retros when it opens, and then for the one on top', async () => {
    const { book, send, answerList } = cabinetOf([latest, closedBoard(40)]);
    render(<ArchiveFolder open book={book} {...props} />);
    expect(send).toHaveBeenCalledWith('requestArchive', {});
    expect(screen.getByRole('status').textContent).toBe(es.folder.loading);
    act(answerList);
    await waitFor(() => expect(send).toHaveBeenCalledWith('requestArchivedBoard', { id: latest.id }));
    expect(send).not.toHaveBeenCalledWith('requestArchivedBoard', { id: closedBoard(40).id });
  });

  it('shows the board as it was closed and asks to close on Escape', async () => {
    const onClose = vi.fn();
    const { book, answerList, answerBoard } = cabinetOf([latest]);
    render(<ArchiveFolder open book={book} {...props} onClose={onClose} />);
    act(() => {
      answerList();
      answerBoard(latest.id);
    });
    expect(screen.getByRole('dialog').textContent).toContain('¿Cómo deberíamos actuar?');
    expect(screen.getByRole('heading', { level: 2 }).textContent).toContain('Retro del sprint 41');
    expect(screen.getByText(es.folder.archived)).toBeTruthy();
    await userEvent.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('opens the latest retro and switches to another with its tab', async () => {
    const boards = [latest, closedBoard(40), closedBoard(39)];
    const { book, send, answerList, answerBoard } = cabinetOf(boards);
    render(<ArchiveFolder open book={book} {...props} />);
    act(() => {
      answerList();
      answerBoard(latest.id);
    });
    expect(screen.getByRole('tab', { name: 'Sprint 41' }).getAttribute('aria-selected')).toBe('true');
    await userEvent.click(screen.getByRole('tab', { name: 'Sprint 39' }));
    expect(send).toHaveBeenCalledWith('requestArchivedBoard', { id: boards[2]!.id });
    expect(screen.getByRole('status').textContent).toBe(es.folder.loading);
    act(() => answerBoard(boards[2]!.id));
    expect(screen.getByRole('heading', { level: 2 }).textContent).toContain('Retro del sprint 39');
  });

  it('does not ask again for a board that it already has', async () => {
    const boards = [latest, closedBoard(40)];
    const { book, send, answerList, answerBoard } = cabinetOf(boards);
    render(<ArchiveFolder open book={book} {...props} />);
    act(() => {
      answerList();
      answerBoard(latest.id);
    });
    await userEvent.click(screen.getByRole('tab', { name: 'Sprint 40' }));
    act(() => answerBoard(boards[1]!.id));
    send.mockClear();
    await userEvent.click(screen.getByRole('tab', { name: 'Sprint 41' }));
    expect(send).not.toHaveBeenCalledWith('requestArchivedBoard', expect.anything());
    expect(screen.getByRole('heading', { level: 2 }).textContent).toContain('Retro del sprint 41');
  });

  it('shows a bounded number of tabs, and reaches the older ones with the arrow', async () => {
    const boards = Array.from({ length: 12 }, (_, index) => closedBoard(50 - index));
    const { book, answerList, answerBoard } = cabinetOf(boards, 40);
    render(<ArchiveFolder open book={book} {...props} />);
    act(() => {
      answerList();
      answerBoard(boards[0]!.id);
    });
    const tabs = () => screen.getAllByRole('tab').map((tab) => tab.textContent);
    expect(tabs()).toEqual(['Sprint 50', 'Sprint 49', 'Sprint 48', 'Sprint 47', 'Sprint 46']);
    const older = screen.getByRole('button', { name: es.folder.olderTabs });
    const newer = screen.getByRole('button', { name: es.folder.newerTabs });
    expect(newer.getAttribute('aria-disabled')).toBe('true');
    const selectedTab = () => screen.getAllByRole('tab').filter((tab) => tab.getAttribute('aria-selected') === 'true').map((tab) => tab.textContent);
    expect(selectedTab()).toEqual(['Sprint 50']);
    await userEvent.click(older);
    expect(tabs()).toEqual(['Sprint 45', 'Sprint 44', 'Sprint 43', 'Sprint 42', 'Sprint 41']);
    // Turning the page opens its first tab, so that the page on view always has a selected tab.
    expect(selectedTab()).toEqual(['Sprint 45']);
    await userEvent.click(older);
    expect(tabs()).toEqual(['Sprint 40', 'Sprint 39']);
    expect(selectedTab()).toEqual(['Sprint 40']);
    expect(older.getAttribute('aria-disabled')).toBe('true');
    await userEvent.click(newer);
    expect(tabs()).toHaveLength(5);
    expect(selectedTab()).toEqual(['Sprint 45']);
  });

  it('has no arrows on the tabs when they all fit', () => {
    const { book, answerList } = cabinetOf([latest, closedBoard(40)]);
    render(<ArchiveFolder open book={book} {...props} />);
    act(answerList);
    expect(screen.queryByRole('button', { name: es.folder.olderTabs })).toBeNull();
  });

  it('turns the pages of a region and stops at both ends', async () => {
    const { book, answerList, answerBoard } = cabinetOf([latest]);
    render(<ArchiveFolder open book={book} {...props} />);
    act(() => {
      answerList();
      answerBoard(latest.id);
    });
    const region = within(screen.getByRole('region', { name: es.regions.well.title }));
    const next = region.getByRole('button', { name: es.folder.nextNotes(es.regions.well.title) });
    expect(region.getByText('1 de 3')).toBeTruthy();
    for (let click = 0; click < 4; click += 1) {await userEvent.click(next);}
    expect(region.getByText('3 de 3')).toBeTruthy();
    expect(region.getByText('Siete')).toBeTruthy();
    expect(next.getAttribute('aria-disabled')).toBe('true');
  });

  it('shows no arrows when every note fits', () => {
    const { book, answerList, answerBoard } = cabinetOf([latest]);
    render(<ArchiveFolder open book={book} {...props} />);
    act(() => {
      answerList();
      answerBoard(latest.id);
    });
    expect(within(screen.getByRole('region', { name: es.regions.actions.title })).queryByRole('button')).toBeNull();
  });

  it('draws the rich text and the images of a note, the stacks, the owners of actions and the votes, as they were closed', () => {
    const hash = 'cd'.repeat(32);
    const board = closedBoard(
      12,
      {
        ideas: [
          { text: 'x', content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Con negrita', marks: [{ type: 'bold' }] }] }, { type: 'image', attrs: { hash, alt: 'Un pato' } }] } },
          { text: 'pila uno', stackId: 's' },
          { text: 'pila dos', stackId: 's' },
          'suelta',
        ],
        actions: [{ text: 'Alertas', owner: 'Ana', carried: 2, review: 'keep' }],
        well: [{ text: 'Una idea con voto' }],
      },
      {},
    );
    const about = board.notes.find((note) => note.region === 'well')!;
    board.votes = [
      { id: 'a', question: '¿La hacemos?', mode: 'zones', options: ['Sí', 'No'], noteIds: [about.id], totals: [4, 1], answered: 5, eligible: 6 },
      { id: 'b', question: '¿Cómo estamos?', mode: 'anonymous', options: ['Bien', 'Mal'], noteIds: [], totals: null, answered: 2, eligible: 6 },
    ];
    const { book, answerList, answerBoard } = cabinetOf([board]);
    render(<ArchiveFolder open book={book} {...props} />);
    act(() => {
      answerList();
      answerBoard(board.id);
    });
    const ideas = within(screen.getByRole('region', { name: es.regions.ideas.title }));
    expect(ideas.getByText('Con negrita').tagName).toBe('STRONG');
    expect(ideas.getByAltText('Un pato').getAttribute('src')).toBe(`/images/${hash}.webp`);
    expect(ideas.getAllByText(es.folder.stack(1))).toHaveLength(2);
    const actions = within(screen.getByRole('region', { name: es.regions.actions.title }));
    expect(actions.getByText(es.notes.action.owner('Ana'))).toBeTruthy();
    expect(actions.getByText(es.notes.action.carried(2))).toBeTruthy();
    expect(actions.getByText(es.notes.action.review.keep)).toBeTruthy();
    expect(within(screen.getByRole('region', { name: es.regions.well.title })).getByText('Sí 4 · No 1')).toBeTruthy();
    const votes = within(screen.getByRole('region', { name: es.folder.votes }));
    expect(votes.getByText('¿La hacemos?')).toBeTruthy();
    expect(votes.getByText(es.folder.vote.count(4))).toBeTruthy();
    expect(votes.getByText(es.folder.vote.answered(5, 6))).toBeTruthy();
    expect(votes.getByText(es.folder.vote.hidden(2))).toBeTruthy();
    expect(votes.queryByText('Bien')).toBeNull();
  });

  it('offers nothing to change: no way to add, edit, move or review anything', () => {
    const { book, answerList, answerBoard } = cabinetOf([latest]);
    render(<ArchiveFolder open book={book} {...props} />);
    act(() => {
      answerList();
      answerBoard(latest.id);
    });
    const dialog = within(screen.getByRole('dialog'));
    for (const name of [es.notes.add, es.notes.tidy, es.notes.selection.edit, es.notes.selection.delete, es.notes.action.keep, es.notes.action.drop, es.notes.action.setOwner]) {expect(dialog.queryByRole('button', { name })).toBeNull();}
    expect(dialog.queryAllByRole('textbox')).toHaveLength(0);
    expect(screen.queryByText(es.folder.readOnly) ?? screen.getByText(es.folder.readOnly)).toBeTruthy();
  });

  it('says that there are no closed retros yet', () => {
    const { book, answerList } = cabinetOf([]);
    render(<ArchiveFolder open book={book} {...props} />);
    act(answerList);
    expect(screen.getByText(es.folder.empty)).toBeTruthy();
    expect(screen.queryAllByRole('tab')).toHaveLength(0);
  });

  it('says when a board cannot be opened, and tries again when asked', async () => {
    const { book, send, answerList } = cabinetOf([latest]);
    render(<ArchiveFolder open book={book} {...props} />);
    act(answerList);
    act(() => book.applyBoard({ ok: false, id: latest.id, reason: 'unavailable' }));
    expect(screen.getByRole('alert').textContent).toContain(es.folder.failed);
    send.mockClear();
    await userEvent.click(screen.getByRole('button', { name: es.folder.retry }));
    expect(send).toHaveBeenCalledWith('requestArchivedBoard', { id: latest.id });
  });

  it('asks once more for a board that was refused for coming too soon, and shows no failure for it', () => {
    vi.useFakeTimers();
    try {
      const { book, send, answerList } = cabinetOf([latest]);
      render(<ArchiveFolder open book={book} {...props} />);
      act(answerList);
      send.mockClear();
      act(() => book.applyBoard({ ok: false, id: latest.id, reason: 'throttled' }));
      expect(screen.queryByRole('alert')).toBeNull();
      act(() => void vi.advanceTimersByTime(200));
      expect(send).toHaveBeenCalledWith('requestArchivedBoard', { id: latest.id });
      act(() => book.applyBoard({ ok: false, id: latest.id, reason: 'throttled' }));
      expect(screen.getByRole('alert').textContent).toContain(es.folder.failed);
    } finally {
      vi.useRealTimers();
    }
  });

  it('asks again for the list when the first request is dropped, and forgets a board that closed at another moment', () => {
    vi.useFakeTimers();
    try {
      const { book, send, answerList, answerBoard } = cabinetOf([latest]);
      book.refresh();
      act(() => void vi.advanceTimersByTime(200));
      expect(send.mock.calls.filter(([type]) => type === 'requestArchive')).toHaveLength(2);
      act(() => {
        answerList();
        answerBoard(latest.id);
      });
      expect(book.getSnapshot().boards[latest.id]).toBeDefined();
      book.applyList({ retros: [{ ...entryOf(latest), closedAt: '2027-01-01T00:00:00.000Z' }], total: 1 });
      expect(book.getSnapshot().boards[latest.id]).toBeUndefined();
    } finally {
      vi.useRealTimers();
    }
  });

  it('downloads the board as a Markdown file with underline as <u> and nobody named as its author', async () => {
    const underlined = closedBoard(7, { well: [{ text: 'x', content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'subrayado', marks: [{ type: 'underline' }] }] }] } }] });
    const { book, answerList, answerBoard } = cabinetOf([underlined]);
    const created: Blob[] = [];
    const clicked: HTMLAnchorElement[] = [];
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: (blob: Blob) => (created.push(blob), 'blob:test'), revokeObjectURL: () => {} }));
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      clicked.push(this);
    });
    try {
      render(<ArchiveFolder open book={book} {...props} />);
      act(() => {
        answerList();
        answerBoard(underlined.id);
      });
      await userEvent.click(screen.getByRole('button', { name: es.folder.export.button }));
      expect(click).toHaveBeenCalledOnce();
      expect(clicked[0]!.download).toBe('retro-sprint-7.md');
      const markdown = await created[0]!.text();
      expect(markdown).toContain('# Retro del sprint 7');
      expect(markdown).toContain('<u>subrayado</u>');
      expect(markdown).toContain(`## ${es.regions.well.title}`);
    } finally {
      click.mockRestore();
    }
  });

  it('gives the focus back to where it was', async () => {
    const { book } = cabinetOf([]);
    const folder = { cabinet, book, onClose: () => {}, onFiled: () => {} };
    const { rerender } = render(
      <>
        <button>origin</button>
        <ArchiveFolder open={false} {...folder} />
      </>,
    );
    const button = screen.getByText('origin');
    button.focus();
    const show = (open: boolean) =>
      rerender(
        <>
          <button>origin</button>
          <ArchiveFolder open={open} {...folder} />
        </>,
      );
    show(true);
    expect(document.activeElement).toBe(screen.getByRole('dialog'));
    show(false);
    await waitFor(() => expect(document.activeElement).toBe(button), { timeout: 3000 });
  });

  it('reports when the folder is back in the drawer', async () => {
    const onFiled = vi.fn();
    const { book } = cabinetOf([]);
    const folder = { cabinet, book, onClose: () => {}, onFiled };
    const { rerender } = render(<ArchiveFolder open {...folder} />);
    rerender(<ArchiveFolder open={false} {...folder} />);
    await waitFor(() => expect(onFiled).toHaveBeenCalledOnce(), { timeout: 3000 });
    expect(screen.queryByText(es.folder.archived)).toBeNull();
  });
});

describe('OfficeBridge', () => {
  it('notifies only when something is different', () => {
    const bridge = new OfficeBridge();
    const listener = vi.fn();
    bridge.subscribe(listener);
    bridge.update({ objects: { cabinet } });
    bridge.update({ objects: { cabinet: { ...cabinet } } });
    expect(listener).toHaveBeenCalledOnce();
  });

  it('stops sending messages after unsubscribing', () => {
    const bridge = new OfficeBridge();
    const listener = vi.fn();
    const stop = bridge.on('open', listener);
    bridge.emit('open', 'wardrobe');
    stop();
    bridge.emit('open', 'wardrobe');
    expect(listener.mock.calls).toEqual([['wardrobe']]);
  });
});

describe('EmoteBar', () => {
  it('reacts to clicks and number keys, except while a window is open', async () => {
    const bridge = new OfficeBridge();
    const onEmote = vi.fn();
    render(<EmoteBar bridge={bridge} onEmote={onEmote} />);
    await userEvent.click(screen.getByRole('button', { name: es.emotes.heart }));
    await userEvent.keyboard('19');
    bridge.lockInput(true);
    await userEvent.keyboard('3');
    expect(onEmote.mock.calls).toEqual([['heart'], ['wave']]);
  });
});

describe('NewsBoard', () => {
  const entries = [
    { version: '0.2.0', date: '2026-12-17', items: ['Algo nuevo.'] },
    { version: '0.1.0', date: '2026-12-16', items: ['Algo viejo.'] },
  ];
  const board = (since: string | null) => <NewsBoard open news={{ x: 900, y: 40, width: 40, height: 80 }} entries={entries} since={since} onClose={() => {}} onFiled={() => {}} />;

  it('lists the versions, newest first, with their items', () => {
    render(board('0.2.0'));
    const versions = screen.getAllByRole('heading', { level: 3 }).map((heading) => heading.textContent);
    expect(versions[0]).toContain('Versión 0.2.0');
    expect(versions[1]).toContain('Versión 0.1.0');
    expect(screen.getByText('Algo viejo.')).toBeTruthy();
  });

  it('marks only the versions that the browser had not been shown', () => {
    render(board('0.1.0'));
    expect(screen.getAllByText(es.news.fresh)).toHaveLength(1);
    expect(screen.getByRole('heading', { level: 3, name: /0\.2\.0/ }).textContent).toContain(es.news.fresh);
  });

  it('marks every version for a browser that had seen none', () => {
    render(board(null));
    expect(screen.getAllByText(es.news.fresh)).toHaveLength(2);
  });
});

describe('useNews', () => {
  afterEach(() => localStorage.clear());

  it('is unseen until the board is opened, and then remembers the newest version', () => {
    const { result } = renderHook(() => useNews());
    expect(result.current.unseen).toBe(true);
    act(() => result.current.markSeen());
    expect(result.current.unseen).toBe(false);
    expect(result.current.since).toBeNull();
    expect(localStorage.getItem('retroquack.newsSeen')).toBe(CHANGELOG[0]!.version);
    expect(renderHook(() => useNews()).result.current.unseen).toBe(false);
  });

  it('keeps what it had shown before, so that the window can mark what is new', () => {
    localStorage.setItem('retroquack.newsSeen', '0.1.0');
    const { result } = renderHook(() => useNews());
    expect(result.current.unseen).toBe(true);
    act(() => result.current.markSeen());
    expect(result.current.since).toBe('0.1.0');
  });
});

describe('FacilitatorControl', () => {
  const people = [
    { id: 'a', name: 'Ana', online: true },
    { id: 'b', name: 'Luis', online: true },
    { id: 'c', name: 'Eva', online: false },
  ];
  const ok = { action: 'claim', ok: true } as const;
  const handlers = () => ({ onClaim: vi.fn(async () => ok), onHandOver: vi.fn(async () => ({ action: 'handOver', ok: true }) as const), onDrop: vi.fn(async () => ({ action: 'drop', ok: true }) as const), onBusy: vi.fn() });

  it('offers the role while it is vacant, and asks for the key in a dialog', async () => {
    const props = handlers();
    render(<FacilitatorControl roster={{ facilitator: '', people }} myId="a" {...props} />);
    await userEvent.click(screen.getByRole('button', { name: es.facilitator.claim }));
    expect(props.onBusy).toHaveBeenLastCalledWith(true);
    await userEvent.type(screen.getByLabelText(es.facilitator.key), 'capitan{Enter}');
    expect(props.onClaim).toHaveBeenCalledWith('capitan');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(props.onBusy).toHaveBeenLastCalledWith(false);
  });

  it('keeps the dialog open and explains a refused key', async () => {
    const props = { ...handlers(), onClaim: vi.fn(async () => ({ action: 'claim', ok: false, code: 401 }) as const) };
    render(<FacilitatorControl roster={{ facilitator: '', people }} myId="a" {...props} />);
    await userEvent.click(screen.getByRole('button', { name: es.facilitator.claim }));
    await userEvent.type(screen.getByLabelText(es.facilitator.key), 'ganso{Enter}');
    expect((await screen.findByRole('alert')).textContent).toBe(es.facilitator.problems.wrongKey);
    expect(screen.getByRole('dialog')).toBeTruthy();
  });

  it('does not ask for the key when it is empty', async () => {
    const props = handlers();
    render(<FacilitatorControl roster={{ facilitator: '', people }} myId="a" {...props} />);
    await userEvent.click(screen.getByRole('button', { name: es.facilitator.claim }));
    await userEvent.click(screen.getByRole('button', { name: es.facilitator.submit }));
    expect(props.onClaim).not.toHaveBeenCalled();
    expect(screen.getByRole('alert').textContent).toBe(es.facilitator.problems.noKey);
  });

  it('shows who facilitates to everybody else, with nothing to press', () => {
    render(<FacilitatorControl roster={{ facilitator: 'b', people }} myId="a" {...handlers()} />);
    expect(screen.getByRole('status').textContent).toBe(es.facilitator.current('Luis'));
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('lets the facilitator pass the role to someone who is present, and not to someone who is not', async () => {
    const props = handlers();
    render(<FacilitatorControl roster={{ facilitator: 'a', people }} myId="a" {...props} />);
    await userEvent.click(screen.getByRole('button', { name: new RegExp(es.facilitator.you) }));
    expect(screen.getByRole('button', { name: 'Luis' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Eva' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Ana' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Luis' }));
    expect(props.onHandOver).toHaveBeenCalledWith('b');
  });

  it('lets the facilitator drop the role', async () => {
    const props = handlers();
    render(<FacilitatorControl roster={{ facilitator: 'a', people }} myId="a" {...props} />);
    await userEvent.click(screen.getByRole('button', { name: new RegExp(es.facilitator.you) }));
    await userEvent.click(screen.getByRole('button', { name: es.facilitator.drop }));
    expect(props.onDrop).toHaveBeenCalledOnce();
  });
});

describe('RetroBar', () => {
  const names = { ready: ['Ana'], more: ['Luis'], waiting: ['Eva'] };
  const retro = (patch: Partial<RetroView> = {}): RetroView => ({ id: 'r', title: 'Retro del estanque', subtitle: 'Patos', titleDoc: null, subtitleDoc: null, sprint: 12, nextSprint: 13, phase: 'writing', timerEndsAt: 0, readyCount: 1, moreCount: 1, expanded: null, vote: null, mine: null, names: null, ...patch });
  const bar = (view: RetroView, extra: Partial<React.ComponentProps<typeof RetroBar>> = {}) => (
    <RetroBar retro={view} now={() => 1_000_000} onMark={() => {}} facilitating={false} {...extra} />
  );

  it('names the phase in Spanish for everybody, with its step and the title', () => {
    render(bar(retro({ phase: 'discussion' })));
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('Discutir ideas y escribir acciones');
    expect(screen.getByText(es.retro.step(4, 5), { selector: '.retro-step span' })).toBeTruthy();
    expect(screen.getByText('Retro del estanque', { exact: false })).toBeTruthy();
  });

  it('counts five phases, from waiting to the closing review', () => {
    const { rerender } = render(bar(retro({ phase: 'waiting' })));
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('En espera');
    expect(screen.getByText('Fase 1 de 5', { selector: '.retro-step span' })).toBeTruthy();
    rerender(bar(retro({ phase: 'closing' })));
    expect(screen.getByText('Fase 5 de 5', { selector: '.retro-step span' })).toBeTruthy();
  });

  it('shows no ready marks while the retro waits', () => {
    render(bar(retro({ phase: 'waiting' })));
    expect(screen.queryByRole('group', { name: es.retro.marks.label })).toBeNull();
  });

  it('shows nothing without a retro, unless there are controls to show', () => {
    const { container, rerender } = render(bar(retro({ phase: null })));
    expect(container.textContent).toBe('');
    expect(screen.queryByRole('region')).toBeNull();
    rerender(bar(retro({ phase: null }), { children: <p>controles</p> }));
    expect(screen.getByText('controles')).toBeTruthy();
  });

  it('counts the marks of people who are online, and lets a person mark themselves and take it back', async () => {
    const onMark = vi.fn();
    const { rerender } = render(bar(retro(), { onMark }));
    expect(screen.getByText(es.retro.marks.readyCount(1))).toBeTruthy();
    expect(screen.getByText(es.retro.marks.moreCount(1))).toBeTruthy();
    expect(screen.queryByText(es.retro.marks.who)).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: es.retro.marks.ready }));
    expect(onMark).toHaveBeenLastCalledWith('ready');
    rerender(bar(retro({ mine: 'more' }), { onMark }));
    const more = screen.getByRole('button', { name: es.retro.marks.more });
    expect(more.getAttribute('aria-pressed')).toBe('true');
    await userEvent.click(more);
    expect(onMark).toHaveBeenLastCalledWith('none');
  });

  it('shows the facilitator who is in which state, by name', () => {
    render(bar(retro({ names }), { facilitating: true }));
    const who = within(screen.getByText(es.retro.marks.who).closest('details')!);
    expect(who.getByText(es.retro.marks.readyList, { exact: false }).parentElement?.textContent).toContain('Ana');
    expect(who.getByText(es.retro.marks.moreList, { exact: false }).parentElement?.textContent).toContain('Luis');
    expect(who.getByText(es.retro.marks.waitingList, { exact: false }).parentElement?.textContent).toContain('Eva');
  });

  it('shows no names without them, even to someone who facilitates', () => {
    render(bar(retro(), { facilitating: true }));
    expect(screen.queryByText(es.retro.marks.who)).toBeNull();
  });

  it('keeps the counts out of the live regions, and announces the phase once', () => {
    const { rerender } = render(bar(retro({ phase: 'waiting' })));
    const live = () => screen.getAllByRole('status');
    const texts = () => live().map((region) => region.textContent).filter(Boolean);
    expect(texts()).toEqual([`${es.retro.step(1, 5)}: ${es.retro.phases.waiting}`]);
    rerender(bar(retro()));
    expect(texts()).toEqual([`${es.retro.step(2, 5)}: ${es.retro.phases.writing}`]);
    rerender(bar(retro({ readyCount: 5, moreCount: 2 })));
    expect(live().every((region) => !region.textContent?.includes(es.retro.marks.readyCount(5)))).toBe(true);
    expect(screen.getByText(es.retro.marks.readyCount(5)).closest('output')).toBeNull();
  });

  it('draws the countdown from the time it is given, and warns without blocking when it is over', () => {
    const { rerender } = render(bar(retro({ timerEndsAt: 1_000_000 + 125_000 })));
    expect(screen.getByRole('timer').textContent).toBe('02:05');
    rerender(bar(retro({ timerEndsAt: 1_000_000 - 1000 })));
    expect(screen.getByRole('timer').textContent).toBe('00:00');
    expect(screen.getByText(es.retro.timer.over, { selector: '.retro-over' })).toBeTruthy();
    expect(screen.getByText(es.retro.timer.over, { selector: 'output' })).toBeTruthy();
    expect(screen.getByRole('button', { name: es.retro.marks.ready }).getAttribute('aria-disabled')).toBeNull();
  });

  describe('minimising', () => {
    const KEY = 'retroquack.retroBarCollapsed';
    const toggle = () => screen.getByRole('button', { name: es.retro.panel.toggle });
    afterEach(() => localStorage.clear());

    it('starts expanded, with an accessible toggle that reports its state', async () => {
      render(bar(retro()));
      expect(toggle().getAttribute('aria-expanded')).toBe('true');
      expect(screen.getByRole('heading', { level: 2 })).toBeTruthy();
      expect(screen.queryByText(es.retro.panel.noRetro)).toBeNull();
    });

    it('collapses to a pill with the phase and the running timer, and expands again, keeping the focus on the button', async () => {
      render(bar(retro({ timerEndsAt: 1_000_000 + 125_000 })));
      toggle().focus();
      await userEvent.keyboard('{Enter}');
      expect(toggle().getAttribute('aria-expanded')).toBe('false');
      expect(document.activeElement).toBe(toggle());
      expect(screen.queryByRole('heading', { level: 2 })).toBeNull();
      expect(screen.queryByRole('button', { name: es.retro.marks.ready })).toBeNull();
      const pill = document.querySelector('.retro-pill')!;
      expect(pill.textContent).toContain(es.retro.phases.writing);
      expect(pill.textContent).toContain('02:05');
      await userEvent.keyboard(' ');
      expect(toggle().getAttribute('aria-expanded')).toBe('true');
      expect(document.activeElement).toBe(toggle());
      expect(screen.getByRole('heading', { level: 2 })).toBeTruthy();
      expect(document.querySelector('.retro-pill')).toBeNull();
    });

    it('remembers the choice for the next visit', async () => {
      const first = render(bar(retro()));
      await userEvent.click(toggle());
      expect(localStorage.getItem(KEY)).toBe('true');
      first.unmount();
      render(bar(retro()));
      expect(toggle().getAttribute('aria-expanded')).toBe('false');
      await userEvent.click(toggle());
      expect(localStorage.getItem(KEY)).toBe('false');
    });

    it.each(['yes', '1', '{"collapsed":true}', ''])('opens expanded when the stored value is %j', (value) => {
      localStorage.setItem(KEY, value);
      render(bar(retro()));
      expect(toggle().getAttribute('aria-expanded')).toBe('true');
    });

    it('works when the browser refuses storage', async () => {
      const get = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
        throw new Error('blocked');
      });
      const set = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
        throw new Error('blocked');
      });
      try {
        render(bar(retro()));
        expect(toggle().getAttribute('aria-expanded')).toBe('true');
        await userEvent.click(toggle());
        expect(toggle().getAttribute('aria-expanded')).toBe('false');
      } finally {
        get.mockRestore();
        set.mockRestore();
      }
    });

    it('keeps announcing the phase and the end of the timer while collapsed, without expanding', () => {
      localStorage.setItem(KEY, 'true');
      const { rerender } = render(bar(retro({ phase: 'waiting' })));
      const live = () => screen.getAllByRole('status').map((region) => region.textContent);
      expect(live()).toContain(`${es.retro.step(1, 5)}: ${es.retro.phases.waiting}`);
      rerender(bar(retro({ timerEndsAt: 1_000_000 + 5000 })));
      expect(live()).toContain(`${es.retro.step(2, 5)}: ${es.retro.phases.writing}`);
      expect(toggle().getAttribute('aria-expanded')).toBe('false');
      expect(document.querySelector('.retro-pill')!.textContent).toContain(es.retro.phases.writing);
      rerender(bar(retro({ timerEndsAt: 1_000_000 - 1000 })));
      expect(live()).toContain(es.retro.timer.over);
    });

    it('does not change the live regions when the card is folded while the time is over', async () => {
      render(bar(retro({ timerEndsAt: 1_000_000 - 1000 })));
      const before = screen.getAllByRole('status').map((region) => region.textContent);
      const regions = screen.getAllByRole('status');
      expect(before).toContain(es.retro.timer.over);
      await userEvent.click(toggle());
      expect(screen.getAllByRole('status')).toEqual(regions);
      expect(screen.getAllByRole('status').map((region) => region.textContent)).toEqual(before);
      expect(screen.getAllByText(es.retro.timer.over, { selector: 'output' })).toHaveLength(1);
    });

    it('highlights the pill only when the phase changes, and drops the highlight after a few seconds', () => {
      vi.useFakeTimers();
      try {
        localStorage.setItem(KEY, 'true');
        const { rerender } = render(bar(retro({ phase: 'waiting' })));
        const pill = () => document.querySelector('.retro-pill')!;
        expect(pill().hasAttribute('data-changed')).toBe(false);
        rerender(bar(retro({ phase: 'waiting', readyCount: 4 })));
        expect(pill().hasAttribute('data-changed')).toBe(false);
        rerender(bar(retro()));
        expect(pill().hasAttribute('data-changed')).toBe(true);
        act(() => {
          vi.advanceTimersByTime(5000);
        });
        expect(pill().hasAttribute('data-changed')).toBe(false);
      } finally {
        vi.useRealTimers();
      }
    });

    it('does not highlight the pill when it appears by folding the card', async () => {
      render(bar(retro()));
      await userEvent.click(toggle());
      expect(document.querySelector('.retro-pill')!.hasAttribute('data-changed')).toBe(false);
    });

    it('collapses the controls of the facilitator when there is no retro', async () => {
      render(bar(retro({ phase: null }), { children: <p>controles</p> }));
      await userEvent.click(toggle());
      expect(screen.getByText('controles').closest('[hidden]')).not.toBeNull();
      expect(document.querySelector('.retro-pill')!.textContent).toBe(es.retro.panel.noRetro);
    });
  });

  it('hides the timer and the marks outside private writing', () => {
    render(bar(retro({ phase: 'reveal', timerEndsAt: 5 })));
    expect(screen.queryByRole('timer')).toBeNull();
    expect(screen.queryByRole('button', { name: es.retro.marks.ready })).toBeNull();
  });
});

describe('formatClock', () => {
  it('rounds up and never goes below zero', () => {
    expect([0, -500, 1, 999, 1000, 61_000, 3_600_000].map(formatClock)).toEqual(['00:00', '00:00', '00:01', '00:01', '00:01', '01:01', '60:00']);
  });
});

describe('RetroControls', () => {
  const ok = { action: 'move', ok: true } as const;
  const handlers = () => ({
    onBusy: vi.fn(),
    focus: false,
    onSetFocus: vi.fn(),
    onCreate: vi.fn(async () => ({ action: 'create', ok: true }) as const),
    onEdit: vi.fn(async () => ({ action: 'edit', ok: true }) as const),
    onDiscard: vi.fn(async () => ({ action: 'discard', ok: true }) as const),
    onMove: vi.fn(async () => ok),
    onClose: vi.fn(async () => ({ action: 'close', ok: true }) as const),
    onStartTimer: vi.fn(async () => ({ action: 'timer', ok: true }) as const),
    onAddTime: vi.fn(async () => ({ action: 'timer', ok: true }) as const),
    onStopTimer: vi.fn(async () => ({ action: 'timer', ok: true }) as const),
    onStartVote: vi.fn(async () => ({ action: 'vote', ok: true }) as const),
  });
  const view = (patch: Partial<RetroView> = {}): RetroView => ({ id: 'r', title: 'T', subtitle: '', titleDoc: null, subtitleDoc: null, sprint: 12, nextSprint: 13, phase: 'waiting', timerEndsAt: 0, readyCount: 0, moreCount: 0, expanded: null, vote: null, mine: null, names: null, ...patch });

  it('opens the next retro with one click, with no form in between', async () => {
    const props = handlers();
    render(<RetroControls retro={view({ id: '', phase: null, sprint: 0, nextSprint: 42 })} {...props} />);
    await userEvent.click(screen.getByRole('button', { name: es.retro.controls.create }));
    expect(props.onCreate).toHaveBeenCalledOnce();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('edits the title, the subtitle and the sprint of a retro that waits, starting from what it has', async () => {
    const props = handlers();
    render(<RetroControls retro={view({ title: 'Retro', titleDoc: textDocument('Retro'), sprint: 42 })} {...props} />);
    await userEvent.click(screen.getByRole('button', { name: es.retro.controls.edit }));
    expect(props.onBusy).toHaveBeenLastCalledWith(true);
    expect((screen.getByLabelText(es.retro.edit.sprintField) as HTMLInputElement).value).toBe('42');
    await userEvent.type(await screen.findByRole('textbox', { name: es.retro.edit.titleField }), 'Nueva ');
    await userEvent.type(screen.getByRole('textbox', { name: es.retro.edit.subtitleField }), 'Patos');
    await userEvent.clear(screen.getByLabelText(es.retro.edit.sprintField));
    await userEvent.type(screen.getByLabelText(es.retro.edit.sprintField), '7');
    await userEvent.click(screen.getByRole('button', { name: es.retro.edit.submit }));
    expect(props.onEdit).toHaveBeenCalledOnce();
    const [title, subtitle, sprint] = props.onEdit.mock.calls[0] as unknown as unknown[];
    // What the editor writes may carry attributes at their default, which the server drops.
    expect(readDocument(title, 'title')).toEqual(textDocument('Nueva Retro'));
    expect(readDocument(subtitle, 'title')).toEqual(textDocument('Patos'));
    expect(sprint).toBe(7);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(props.onBusy).toHaveBeenLastCalledWith(false);
  });

  it('refuses an edit without a title or with a sprint out of bounds', async () => {
    const props = handlers();
    render(<RetroControls retro={view()} {...props} />);
    await userEvent.click(screen.getByRole('button', { name: es.retro.controls.edit }));
    await userEvent.click(screen.getByRole('button', { name: es.retro.edit.submit }));
    expect(screen.getByRole('alert').textContent).toBe(es.retro.problems.noTitle);
    await userEvent.type(await screen.findByRole('textbox', { name: es.retro.edit.titleField }), 'Algo');
    await userEvent.clear(screen.getByLabelText(es.retro.edit.sprintField));
    await userEvent.click(screen.getByRole('button', { name: es.retro.edit.submit }));
    expect(screen.getByRole('alert').textContent).toBe(es.retro.problems.badSprint);
    expect(props.onEdit).not.toHaveBeenCalled();
  });

  it('discards a waiting retro only after a confirmation, and offers it in no other phase', async () => {
    const props = handlers();
    const { rerender } = render(<RetroControls retro={view({ phase: 'writing' })} {...props} />);
    expect(screen.queryByRole('button', { name: es.retro.controls.discard })).toBeNull();
    rerender(<RetroControls retro={view({ phase: 'waiting' })} {...props} />);
    await userEvent.click(screen.getByRole('button', { name: es.retro.controls.discard }));
    await userEvent.click(screen.getByRole('button', { name: es.retro.confirmDiscard.cancel }));
    expect(props.onDiscard).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: es.retro.controls.discard }));
    await userEvent.click(screen.getByRole('button', { name: es.retro.confirmDiscard.confirm }));
    expect(props.onDiscard).toHaveBeenCalledOnce();
  });

  it('says that the retro did not open when taking the role failed, until the next one opens', () => {
    const props = handlers();
    const { rerender } = render(<RetroControls retro={view({ id: '', phase: null })} openFailed {...props} />);
    expect(screen.getByText(es.retro.controls.openFailed).getAttribute('role')).toBe('alert');
    expect(screen.getByRole('button', { name: es.retro.controls.create })).toBeTruthy();
    rerender(<RetroControls retro={view({ id: '', phase: null })} {...props} />);
    expect(screen.queryByText(es.retro.controls.openFailed)).toBeNull();
    expect(screen.getByText(es.retro.controls.none)).toBeTruthy();
  });

  it('offers the editing only while the retro waits', () => {
    const props = handlers();
    const { rerender } = render(<RetroControls retro={view({ phase: 'writing' })} {...props} />);
    expect(screen.queryByRole('button', { name: es.retro.controls.edit })).toBeNull();
    rerender(<RetroControls retro={view({ phase: 'waiting' })} {...props} />);
    expect(screen.getByRole('button', { name: es.retro.controls.edit })).toBeTruthy();
  });

  it('releases the lock on the office when it unmounts with a dialog open', async () => {
    const props = handlers();
    const { unmount } = render(<RetroControls retro={view()} {...props} />);
    await userEvent.click(screen.getByRole('button', { name: es.retro.controls.edit }));
    expect(props.onBusy).toHaveBeenLastCalledWith(true);
    unmount();
    expect(props.onBusy).toHaveBeenLastCalledWith(false);
  });

  it('offers the next phase and the previous one, never a way back before the first', async () => {
    const props = handlers();
    const { rerender } = render(<RetroControls retro={view({ phase: 'writing' })} {...props} />);
    await userEvent.click(screen.getByRole('button', { name: es.retro.controls.next(es.retro.phases.reveal) }));
    expect(props.onMove).toHaveBeenLastCalledWith('writing', 'next');
    await userEvent.click(screen.getByRole('button', { name: es.retro.controls.back(es.retro.phases.waiting) }));
    expect(props.onMove).toHaveBeenLastCalledWith('writing', 'back');
    rerender(<RetroControls retro={view({ phase: 'waiting' })} {...props} />);
    await userEvent.click(screen.getByRole('button', { name: es.retro.controls.next(es.retro.phases.writing) }));
    expect(props.onMove).toHaveBeenLastCalledWith('waiting', 'next');
    expect(screen.queryByRole('button', { name: new RegExp(es.retro.controls.back('')) })).toBeNull();
  });

  it('explains a refusal of the server', async () => {
    const props = { ...handlers(), onMove: vi.fn(async () => ({ action: 'move', ok: false, code: 409 }) as const) };
    render(<RetroControls retro={view()} {...props} />);
    await userEvent.click(screen.getByRole('button', { name: es.retro.controls.next(es.retro.phases.writing) }));
    expect((await screen.findByRole('alert')).textContent).toBe(es.retro.problems.conflict);
  });

  it('starts the timer from a preset or from a custom number, and rejects one out of bounds', async () => {
    const props = handlers();
    render(<RetroControls retro={view({ phase: 'writing' })} {...props} />);
    await userEvent.click(screen.getByRole('button', { name: es.retro.timerDialog.open }));
    await userEvent.click(screen.getByRole('button', { name: es.retro.timerDialog.preset(10) }));
    expect(props.onStartTimer).toHaveBeenLastCalledWith(10);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await userEvent.click(screen.getByRole('button', { name: es.retro.timerDialog.open }));
    await userEvent.type(screen.getByLabelText(es.retro.timerDialog.custom), '500{Enter}');
    expect(screen.getByRole('alert').textContent).toBe(es.retro.problems.badMinutes);
    await userEvent.clear(screen.getByLabelText(es.retro.timerDialog.custom));
    await userEvent.type(screen.getByLabelText(es.retro.timerDialog.custom), '7{Enter}');
    expect(props.onStartTimer).toHaveBeenLastCalledWith(7);
  });

  it('adds time and stops a timer that runs', async () => {
    const props = handlers();
    render(<RetroControls retro={view({ phase: 'writing', timerEndsAt: 99 })} {...props} />);
    await userEvent.click(screen.getByRole('button', { name: es.retro.timerDialog.add(5) }));
    expect(props.onAddTime).toHaveBeenCalledWith(5);
    await userEvent.click(screen.getByRole('button', { name: es.retro.timerDialog.stop }));
    expect(props.onStopTimer).toHaveBeenCalledOnce();
  });

  it('closes the retro only after a confirmation', async () => {
    const props = handlers();
    render(<RetroControls retro={view({ phase: 'closing' })} {...props} />);
    expect(screen.queryByRole('button', { name: new RegExp(es.retro.controls.next('')) })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: es.retro.controls.close }));
    await userEvent.click(screen.getByRole('button', { name: es.retro.confirmClose.cancel }));
    expect(props.onClose).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: es.retro.controls.close }));
    await userEvent.click(screen.getByRole('button', { name: es.retro.confirmClose.confirm }));
    expect(props.onClose).toHaveBeenCalledOnce();
  });
});

describe('the spotlight notice', () => {
  it('tells somebody with the board closed that a note is on show, offers the board, and names no one', async () => {
    const open = vi.fn();
    const { container } = render(<SpotlightNotice active boardOpen={false} onOpen={open} />);
    expect(screen.getByRole('status').textContent).toBe(es.notes.spotlight.notice);
    await userEvent.setup().click(screen.getByRole('button', { name: es.notes.spotlight.noticeAction }));
    expect(open).toHaveBeenCalledTimes(1);
    expect(container.textContent).not.toMatch(/autor|escribió/i);
    expect(es.notes.spotlight.notice).toBe('Quien facilita destacó un post-it.');
    expect(es.notes.spotlight.noticeAction).toBe('Ver el tablero');
  });

  it('says nothing while the board is open, and announces again only when the board closes on a note still on show', () => {
    const { rerender } = render(<SpotlightNotice active boardOpen onOpen={() => {}} />);
    const status = screen.getByRole('status');
    expect(status.textContent).toBe('');
    expect(screen.queryByRole('button')).toBeNull();
    rerender(<SpotlightNotice active boardOpen={false} onOpen={() => {}} />);
    expect(screen.getByRole('status')).toBe(status);
    expect(status.textContent).toBe(es.notes.spotlight.notice);
  });

  it('is for everybody but the facilitator, the writer of the note included, so that no one is left out by who wrote it', () => {
    const note = { id: 'n' };
    expect(needsSpotlightNotice(note, false)).toBe(true);
    expect(needsSpotlightNotice(note, true)).toBe(false);
    expect(needsSpotlightNotice(null, false)).toBe(false);
    expect(needsSpotlightNotice(undefined, false)).toBe(false);
  });

  it('goes away with the spotlight', () => {
    const { rerender, container } = render(<SpotlightNotice active boardOpen={false} onOpen={() => {}} />);
    rerender(<SpotlightNotice active={false} boardOpen={false} onOpen={() => {}} />);
    expect(screen.queryByRole('button')).toBeNull();
    expect(container.textContent).toBe('');
  });
});

describe('the new version notice', () => {
  it('compares versions numerically and ignores equal, older and unreadable ones', () => {
    expect(isNewerVersion('0.10.0', '0.9.0')).toBe(true);
    expect(isNewerVersion('1.0.0', '0.9.9')).toBe(true);
    expect(isNewerVersion('0.9.0', '0.9.0')).toBe(false);
    expect(isNewerVersion('0.8.9', '0.9.0')).toBe(false);
    expect(isNewerVersion(null, '0.9.0')).toBe(false);
    expect(isNewerVersion('latest', '0.9.0')).toBe(false);
  });

  it('shows nothing until the server runs a newer version than the page', () => {
    const { container, rerender } = render(<NewVersionNotice server={null} own="0.9.0" />);
    expect(container.textContent).toBe('');
    rerender(<NewVersionNotice server="0.9.0" own="0.9.0" />);
    expect(container.textContent).toBe('');
    rerender(<NewVersionNotice server="0.9.1" own="0.9.0" />);
    expect(screen.getByRole('status').textContent).toContain(es.newVersion.message);
    expect(screen.getByRole('button', { name: es.newVersion.reload })).toBeTruthy();
  });

  it('is dismissed with the keyboard, and comes back for a still newer version', async () => {
    const { container, rerender } = render(<NewVersionNotice server="0.9.1" own="0.9.0" />);
    screen.getByRole('button', { name: es.newVersion.dismiss }).focus();
    await userEvent.keyboard('{Enter}');
    expect(container.textContent).toBe('');
    rerender(<NewVersionNotice server="0.9.1" own="0.9.0" />);
    expect(container.textContent).toBe('');
    rerender(<NewVersionNotice server="0.9.2" own="0.9.0" />);
    expect(screen.getByRole('status').textContent).toContain(es.newVersion.message);
  });

  it('asks the server without the cache, asks again when the tab shows, and ignores a failed answer', async () => {
    const fetcher = vi.fn(async () => ({ ok: true, json: async () => ({ version: '9.9.9' }) }) as Response);
    vi.stubGlobal('fetch', fetcher);
    try {
      const { result } = renderHook(() => useAppVersion());
      await waitFor(() => expect(result.current).toBe('9.9.9'));
      expect(fetcher).toHaveBeenCalledWith(expect.stringContaining('/version'), expect.objectContaining({ cache: 'no-store' }));
      fetcher.mockRejectedValueOnce(new Error('offline'));
      act(() => {
        document.dispatchEvent(new Event('visibilitychange'));
      });
      await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(2));
      expect(result.current).toBe('9.9.9');
    } finally {
      vi.unstubAllGlobals();
      vi.stubGlobal(
        'ResizeObserver',
        class {
          observe() {}
          unobserve() {}
          disconnect() {}
        },
      );
    }
  });
});
