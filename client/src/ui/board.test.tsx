import type { Phase, Region, RichDocument } from '@retroquack/shared';
import { act, cleanup, render, renderHook, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { OfficeBridge } from '../bridge/officeBridge.ts';
import { HINT_IDS } from '../net/seenHints.ts';
import type { RetroView } from '../net/useRetro.ts';
import { BoardButton } from './BoardButton.tsx';
import { BoardWindow } from './BoardWindow.tsx';
import { es } from './es.ts';
import { HintCard } from './HintCard.tsx';
import { ObjectLabel } from './ObjectLabel.tsx';
import { useHints, type Situation } from './useHints.ts';

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.restoreAllMocks();
});

const board = { x: 400, y: 20, width: 320, height: 124 };
const view = (patch: Partial<RetroView> = {}): RetroView => ({
  id: 'r',
  title: 'Retro del estanque',
  subtitle: 'Patos al agua',
  titleDoc: null,
  subtitleDoc: null,
  sprint: 12,
  nextSprint: 13,
  phase: 'writing',
  timerEndsAt: 0,
  readyCount: 0,
  moreCount: 0,
  expanded: null,
  vote: null,
  mine: null,
  names: null,
  ...patch,
});
const ok = { action: 'expand', ok: true } as const;
const window_ = (retro: RetroView, extra: Partial<React.ComponentProps<typeof BoardWindow>> = {}) => (
  <BoardWindow open board={board} retro={retro} facilitating={false} onExpand={async () => ok} onClose={() => {}} onFiled={() => {}} {...extra} />
);

/** The text of the interface that the design fixes for the board, written out so that a change in es.ts cannot slip by. */
const REGION_TEXT: Record<Region, [string, string]> = {
  well: ['¿Qué salió bien?', '¿Qué deberíamos seguir haciendo? ¿Qué deberíamos celebrar? ¿Dónde progresamos?'],
  badly: ['¿Qué salió mal?', '¿Dónde tuvimos problemas? ¿Qué nos frustró? ¿Qué nos frenó?'],
  ideas: [
    '¿Qué ideas tienen?',
    '¿Qué ideas tienen para mejorar el día a día de trabajo? ¿Dónde ven oportunidades de mejora? ¿Qué sienten que tiene potencial y no lo aprovechamos?',
  ],
  actions: ['¿Cómo deberíamos actuar?', '¿Qué creen que deberíamos hacer? ¿Qué cosas específicas deberíamos cambiar? ¿Qué debería trascender esta reunión?'],
};

describe('the layout of the board on a short window', () => {
  const grid = () => document.querySelector<HTMLElement>('.board-grid')!;

  it('tells the grid how many rows it holds on a narrow window and on a wide one, so that it keeps the height of each region and the frame scrolls', () => {
    render(window_(view()));
    expect(grid().style.getPropertyValue('--rows-narrow')).toBe('4');
    expect(grid().style.getPropertyValue('--rows-wide')).toBe('2');
  });

  it('holds one row when a region is expanded', () => {
    render(window_(view({ expanded: 'ideas' })));
    expect(grid().style.getPropertyValue('--rows-narrow')).toBe('1');
    expect(grid().style.getPropertyValue('--rows-wide')).toBe('1');
  });

  it('follows the height of the window while the board is open, so that zooming in leaves it room', () => {
    const original = window.innerHeight;
    try {
      const space = () => document.querySelector<HTMLElement>('.pointer-events-none.fixed')!.style.paddingTop;
      window.innerHeight = 900;
      render(window_(view()));
      expect(space()).toBe('120px');
      act(() => {
        window.innerHeight = 450;
        window.dispatchEvent(new Event('resize'));
      });
      expect(space()).toBe('64px');
    } finally {
      window.innerHeight = original;
    }
  });

  it('attaches the close button to the window as a tab beside its frame, with a cross that a screen reader skips', async () => {
    const onClose = vi.fn();
    render(window_(view(), { onClose }));
    const tab = screen.getByRole('button', { name: es.board.close });
    expect(tab.classList.contains('folder-close')).toBe(true);
    expect(tab.parentElement).toBe(document.querySelector('.board-frame')!.parentElement);
    expect(tab.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    await userEvent.setup().click(tab);
    expect(onClose).toHaveBeenCalled();
  });
});

describe('opening the board', () => {
  it('is asked for from its label in the office, which may walk there first', async () => {
    const bridge = new OfficeBridge();
    bridge.update({ objects: { board }, highlight: { id: 'board', by: 'pointer' } });
    const used = vi.fn();
    bridge.on('use', used);
    render(<ObjectLabel bridge={bridge} id="board" />);
    expect(screen.getByText(es.objects.board.name)).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: new RegExp(es.objects.board.action) }));
    expect(used).toHaveBeenCalledWith('board');
  });

  it('opens from the button that is always on screen', async () => {
    const bridge = new OfficeBridge();
    const opened = vi.fn();
    bridge.on('open', opened);
    render(<BoardButton bridge={bridge} />);
    await userEvent.click(screen.getByRole('button', { name: 'Tablero' }));
    expect(opened).toHaveBeenCalledOnce();
    expect(opened).toHaveBeenCalledWith('board');
  });

  it('closes on Escape and gives the focus back to what opened it', async () => {
    const onClose = vi.fn();
    const props = { board, retro: view(), facilitating: false, onExpand: async () => ok, onClose, onFiled: () => {} };
    const { rerender } = render(
      <>
        <button>origin</button>
        <BoardWindow open={false} {...props} />
      </>,
    );
    const origin = screen.getByText('origin');
    origin.focus();
    rerender(
      <>
        <button>origin</button>
        <BoardWindow open {...props} />
      </>,
    );
    expect(document.activeElement).toBe(screen.getByRole('dialog'));
    await userEvent.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledOnce();
    rerender(
      <>
        <button>origin</button>
        <BoardWindow open={false} {...props} />
      </>,
    );
    await waitFor(() => expect(document.activeElement).toBe(origin), { timeout: 3000 });
  });
});

describe('BoardWindow', () => {
  it('draws the four regions with their exact titles and guiding questions', () => {
    render(window_(view()));
    for (const [title, questions] of Object.values(REGION_TEXT)) {
      const region = within(screen.getByRole('region', { name: title }));
      expect(region.getByRole('heading', { level: 3 }).textContent).toBe(title);
      expect(region.getByText(questions)).toBeTruthy();
    }
    expect(screen.getAllByRole('region')).toHaveLength(4);
  });

  it('says that there is no retro, without drawing regions', () => {
    render(window_(view({ id: '', phase: null, title: '', subtitle: '', sprint: 0 })));
    expect(screen.getByRole('dialog', { name: es.board.title })).toBeTruthy();
    expect(screen.getByText(es.board.noRetro)).toBeTruthy();
    expect(screen.queryByRole('region')).toBeNull();
  });

  it('shows the title, the subtitle and the phase of the retro while it waits, with every region closed', () => {
    render(window_(view({ phase: 'waiting' })));
    expect(screen.getByRole('dialog', { name: 'Retro del estanque' })).toBeTruthy();
    expect(screen.getByText('Patos al agua')).toBeTruthy();
    expect(screen.getByText(es.retro.phases.waiting)).toBeTruthy();
    expect(screen.getAllByRole('region').map((region) => region.getAttribute('data-access'))).toEqual(['closed', 'closed', 'closed', 'closed']);
  });

  it('draws the formatted title and subtitle, and names the window by their plain text', () => {
    const titleDoc = {
      type: 'doc',
      content: [{ type: 'heading', attrs: { level: 1, textAlign: 'center' }, content: [{ type: 'text', text: 'Retro ', marks: [{ type: 'bold' }] }, { type: 'text', text: 'del estanque' }] }],
    } as RichDocument;
    const subtitleDoc = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Patos al agua', marks: [{ type: 'italic' }] }] }] } as RichDocument;
    render(window_(view({ phase: 'waiting', titleDoc, subtitleDoc })));
    const dialog = screen.getByRole('dialog', { name: 'Retro del estanque' });
    expect(dialog.querySelector('.rich-heading[data-level="1"][data-align="center"] strong')?.textContent).toBe('Retro ');
    expect(dialog.querySelector('.board-subtitle em')?.textContent).toBe('Patos al agua');
  });

  it('shows which regions take notes in each phase', () => {
    const access = (phase: Phase) => {
      const { unmount } = render(window_(view({ phase })));
      const result = screen.getAllByRole('region').map((region) => region.getAttribute('data-access'));
      unmount();
      return result;
    };
    expect(access('waiting')).toEqual(['closed', 'closed', 'closed', 'closed']);
    expect(access('writing')).toEqual(['open', 'open', 'open', 'closed']);
    expect(access('reveal')).toEqual(['closed', 'closed', 'closed', 'closed']);
    expect(access('discussion')).toEqual(['closed', 'closed', 'leading', 'open']);
    expect(access('closing')).toEqual(['closed', 'closed', 'closed', 'open']);
  });

  it('puts what it is given in the notes of a region', () => {
    render(window_(view(), { renderNotes: (region) => (region === 'well' ? <p>una nota</p> : undefined) }));
    expect(within(screen.getByRole('region', { name: REGION_TEXT.well[0] })).getByText('una nota')).toBeTruthy();
    expect(within(screen.getByRole('region', { name: REGION_TEXT.badly[0] })).getByText(es.board.empty)).toBeTruthy();
  });

  it('offers no way to expand a region to someone who does not facilitate', () => {
    render(window_(view()));
    expect(screen.queryByRole('button', { name: /Expandir/ })).toBeNull();
  });

  it('lets the facilitator expand a region and collapse it again', async () => {
    const onExpand = vi.fn(async () => ok);
    const { rerender } = render(window_(view(), { facilitating: true, onExpand }));
    await userEvent.click(screen.getByRole('button', { name: es.board.expand(REGION_TEXT.ideas[0]) }));
    expect(onExpand).toHaveBeenLastCalledWith('ideas');
    rerender(window_(view({ expanded: 'ideas' }), { facilitating: true, onExpand }));
    expect(screen.getAllByRole('region').map((region) => region.getAttribute('data-region'))).toEqual(['ideas']);
    await userEvent.click(screen.getByRole('button', { name: es.board.expand(REGION_TEXT.ideas[0]), pressed: true }));
    expect(onExpand).toHaveBeenLastCalledWith(null);
  });

  it('keeps the focus on the toggle while a region expands and collapses', async () => {
    const onExpand = vi.fn(async () => ok);
    const name = es.board.expand(REGION_TEXT.ideas[0]);
    const { rerender } = render(window_(view(), { facilitating: true, onExpand }));
    const toggle = screen.getByRole('button', { name });
    toggle.focus();
    rerender(window_(view({ expanded: 'ideas' }), { facilitating: true, onExpand }));
    expect(screen.getByRole('button', { name, pressed: true })).toBe(toggle);
    expect(document.activeElement).toBe(toggle);
    rerender(window_(view(), { facilitating: true, onExpand }));
    expect(screen.getByRole('button', { name, pressed: false })).toBe(toggle);
    expect(document.activeElement).toBe(toggle);
  });

  it('tells apart a region that has not opened from one that no longer takes notes', () => {
    const pills = (phase: Phase) => {
      const { unmount } = render(window_(view({ phase })));
      const result = screen.getAllByRole('region').map((region) => region.querySelector('.access-pill')?.textContent);
      unmount();
      return result;
    };
    const { notYet, over, open, leading } = es.board.access;
    expect(pills('waiting')).toEqual([notYet, notYet, notYet, notYet]);
    expect(pills('writing')).toEqual([open, open, open, notYet]);
    expect(pills('reveal')).toEqual([over, over, over, notYet]);
    expect(pills('discussion')).toEqual([over, over, leading, open]);
    expect(pills('closing')).toEqual([over, over, over, open]);
  });

  it('shows an expanded region to everybody, also to someone who opens the board later', () => {
    render(window_(view({ expanded: 'badly' })));
    expect(screen.getAllByRole('region').map((region) => region.getAttribute('data-region'))).toEqual(['badly']);
    expect(screen.getByRole('status').textContent).toBe(es.board.expandedFor);
    expect(screen.queryByRole('button', { name: /Expandir|Volver/ })).toBeNull();
  });

  it('explains a refusal of the server', async () => {
    const onExpand = vi.fn(async () => ({ action: 'expand', ok: false, code: 403 }) as const);
    render(window_(view(), { facilitating: true, onExpand }));
    await userEvent.click(screen.getByRole('button', { name: es.board.expand(REGION_TEXT.well[0]) }));
    expect((await screen.findByRole('alert')).textContent).toBe(es.board.problems.notFacilitator);
  });

  it('says that the retro is gone when the server finds none, and that the office is unreachable otherwise', async () => {
    const refuse = (code: number) => vi.fn(async () => ({ action: 'expand', ok: false, code }) as const);
    const { unmount } = render(window_(view(), { facilitating: true, onExpand: refuse(404) }));
    await userEvent.click(screen.getByRole('button', { name: es.board.expand(REGION_TEXT.well[0]) }));
    expect((await screen.findByRole('alert')).textContent).toBe('La retro ya no está abierta.');
    unmount();
    render(window_(view(), { facilitating: true, onExpand: refuse(503) }));
    await userEvent.click(screen.getByRole('button', { name: es.board.expand(REGION_TEXT.well[0]) }));
    expect((await screen.findByRole('alert')).textContent).toBe(es.board.problems.unavailable);
  });
});

describe('useHints', () => {
  const idle: Situation = { ready: true, hasMoved: false, nearObject: false, windowOpen: false, boardWriting: false, notesEnabled: true };
  const hints = (start: Situation = idle) => renderHook((situation: Situation) => useHints(situation), { initialProps: start });

  it('says how to move first, and goes once the person has moved', () => {
    const { result, rerender } = hints();
    expect(result.current.current).toBe('move');
    rerender({ ...idle, hasMoved: true });
    expect(result.current.current).toBeNull();
    expect(JSON.parse(localStorage.getItem('retroquack.hintsSeen')!)).toEqual(['move']);
  });

  it('waits for the office before saying anything', () => {
    expect(hints({ ...idle, ready: false }).result.current.current).toBeNull();
  });

  it('says how to use an object once the person comes near one, and goes once a window opens', () => {
    const { result, rerender } = hints({ ...idle, hasMoved: true });
    expect(result.current.current).toBeNull();
    rerender({ ...idle, hasMoved: true, nearObject: true });
    expect(result.current.current).toBe('interact');
    rerender({ ...idle, hasMoved: true, nearObject: true, windowOpen: true });
    expect(result.current.current).toBeNull();
    rerender({ ...idle, hasMoved: true });
    expect(result.current.current).toBeNull();
  });

  it('shows one hint at a time, the move hint before the interact one', () => {
    const { result } = hints({ ...idle, nearObject: true });
    expect(result.current.current).toBe('move');
  });

  it('says that notes can be written when the board opens during private writing, and goes with the visit', () => {
    const { result, rerender } = hints({ ...idle, hasMoved: true });
    rerender({ ...idle, hasMoved: true, windowOpen: true, boardWriting: true });
    expect(result.current.current).toBe('note');
    rerender({ ...idle, hasMoved: true });
    expect(result.current.current).toBeNull();
    rerender({ ...idle, hasMoved: true, windowOpen: true, boardWriting: true });
    expect(result.current.current).toBeNull();
  });

  it('never shows the note hint, nor spends it, while notes cannot be written', () => {
    const off = { ...idle, hasMoved: true, notesEnabled: false };
    const { result, rerender } = hints(off);
    rerender({ ...off, windowOpen: true, boardWriting: true });
    expect(result.current.current).toBeNull();
    rerender(off);
    rerender({ ...idle, hasMoved: true, windowOpen: true, boardWriting: true });
    expect(result.current.current).toBe('note');
  });

  it('does not say it outside private writing', () => {
    const { result } = hints({ ...idle, hasMoved: true, windowOpen: true });
    expect(result.current.current).toBeNull();
  });

  it('never comes back after a reload, once a hint was skipped', () => {
    const first = hints();
    act(() => first.result.current.dismiss('move'));
    expect(first.result.current.current).toBeNull();
    first.unmount();
    expect(hints().result.current.current).toBeNull();
  });

  it('skips them all, for good', () => {
    const first = hints();
    act(() => first.result.current.skipAll());
    expect(JSON.parse(localStorage.getItem('retroquack.hintsSeen')!)).toEqual([...HINT_IDS]);
    first.unmount();
    const again = hints({ ...idle, hasMoved: true, nearObject: true, windowOpen: true, boardWriting: true });
    expect(again.result.current.current).toBeNull();
  });

  it('ignores what the storage holds when it is not a list of hints', () => {
    localStorage.setItem('retroquack.hintsSeen', '{"move":true}');
    expect(hints().result.current.current).toBe('move');
    localStorage.setItem('retroquack.hintsSeen', '["move","other",3]');
    expect(hints().result.current.current).toBeNull();
    localStorage.setItem('retroquack.hintsSeen', 'not json');
    expect(hints().result.current.current).toBe('move');
  });

  it('works with the storage blocked, and stays quiet for the rest of the visit', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError');
    });
    const { result, rerender } = hints();
    expect(result.current.current).toBe('move');
    act(() => result.current.dismiss('move'));
    expect(result.current.current).toBeNull();
    rerender({ ...idle });
    expect(result.current.current).toBeNull();
  });
});

describe('HintCard', () => {
  it('shows its text and skips this hint or all of them', async () => {
    const onSkip = vi.fn();
    const onSkipAll = vi.fn();
    render(<HintCard id="move" placement="office" onSkip={onSkip} onSkipAll={onSkipAll} />);
    expect(screen.getByRole('note').textContent).toContain(es.hint.move);
    await userEvent.click(screen.getByRole('button', { name: es.hint.skip }));
    expect(onSkip).toHaveBeenCalledWith('move');
    await userEvent.click(screen.getByRole('button', { name: es.hint.skipAll }));
    expect(onSkipAll).toHaveBeenCalledOnce();
  });
});
