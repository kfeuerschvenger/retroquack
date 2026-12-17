import { CHANGELOG } from '@retroquack/shared';
import { act, cleanup, render, renderHook, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { OfficeBridge } from '../bridge/officeBridge.ts';
import { ArchiveFolder } from './ArchiveFolder.tsx';
import { EmoteBar } from './EmoteBar.tsx';
import { FacilitatorControl } from './FacilitatorControl.tsx';
import { es } from './es.ts';
import { NewsBoard } from './NewsBoard.tsx';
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

describe('ArchiveFolder', () => {
  it('shows the board and asks to close on Escape', async () => {
    const onClose = vi.fn();
    render(<ArchiveFolder open cabinet={cabinet} onClose={onClose} onFiled={() => {}} />);
    expect(screen.getByRole('dialog').textContent).toContain('¿Cómo deberíamos actuar?');
    await userEvent.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('opens the latest retro and switches to another with its tab', async () => {
    render(<ArchiveFolder open cabinet={cabinet} onClose={() => {}} onFiled={() => {}} />);
    expect(screen.getByRole('heading', { level: 2 }).textContent).toContain('Sprint 41');
    await userEvent.click(screen.getByRole('tab', { name: 'Sprint 39' }));
    expect(screen.getByRole('heading', { level: 2 }).textContent).toContain('Sprint 39');
  });

  it('turns the pages of a region and stops at both ends', async () => {
    render(<ArchiveFolder open cabinet={cabinet} onClose={() => {}} onFiled={() => {}} />);
    const region = within(screen.getByRole('region', { name: es.regions.well.title }));
    const next = region.getByRole('button', { name: es.folder.nextNotes(es.regions.well.title) });
    expect(region.getByText('1 de 3')).toBeTruthy();
    for (let click = 0; click < 4; click += 1) await userEvent.click(next);
    expect(region.getByText('3 de 3')).toBeTruthy();
    expect(region.getByText('La documentación está al día')).toBeTruthy();
    expect(next.getAttribute('aria-disabled')).toBe('true');
  });

  it('shows no arrows when every note fits', () => {
    render(<ArchiveFolder open cabinet={cabinet} onClose={() => {}} onFiled={() => {}} />);
    expect(within(screen.getByRole('region', { name: es.regions.actions.title })).queryByRole('button')).toBeNull();
  });

  it('gives the focus back to where it was', async () => {
    const props = { cabinet, onClose: () => {}, onFiled: () => {} };
    const { rerender } = render(
      <>
        <button>origin</button>
        <ArchiveFolder open={false} {...props} />
      </>,
    );
    const button = screen.getByText('origin');
    button.focus();
    const show = (open: boolean) =>
      rerender(
        <>
          <button>origin</button>
          <ArchiveFolder open={open} {...props} />
        </>,
      );
    show(true);
    expect(document.activeElement).toBe(screen.getByRole('dialog'));
    show(false);
    await waitFor(() => expect(document.activeElement).toBe(button), { timeout: 3000 });
  });

  it('reports when the folder is back in the drawer', async () => {
    const onFiled = vi.fn();
    const props = { cabinet, onClose: () => {}, onFiled };
    const { rerender } = render(<ArchiveFolder open {...props} />);
    rerender(<ArchiveFolder open={false} {...props} />);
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
