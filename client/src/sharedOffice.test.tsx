import { textDocument } from '@retroquack/shared';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App.tsx';
import { OBJECT_IDS, type OfficeBridge, type ScreenRect, type WindowId } from './bridge/officeBridge.ts';
import { WINDOW_IDS } from './objects/registry.ts';
import { FakeRoom } from './net/fakeRoom.ts';
import { OfficeSession } from './net/session.ts';
import { gongSound } from './sound/gongSound.ts';
import { es } from './ui/es.ts';

const mocks = vi.hoisted(() => ({ enter: vi.fn(), bridge: null as unknown as OfficeBridge }));
vi.mock('./net/session.ts', async (importOriginal) => ({ ...(await importOriginal<typeof import('./net/session.ts')>()), enterOffice: mocks.enter }));
// The stub keeps the bridge that the interface gives the office, which is how the real office is told to open a window.
vi.mock('./office/Office.tsx', () => ({
  Office: ({ bridge, label }: { bridge: OfficeBridge; label: string }) => {
    mocks.bridge = bridge;
    return <div role="img" aria-label={label} />;
  },
}));
vi.mock('./editor/CharacterCanvas.tsx', () => ({ CharacterCanvas: () => null }));

let room: FakeRoom;

beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('offline'))));
  room = new FakeRoom();
  mocks.enter.mockResolvedValue(new OfficeSession(room as never));
});
afterEach(() => {
  cleanup();
  room.trigger('leave');
  localStorage.clear();
  mocks.enter.mockReset();
  vi.unstubAllGlobals();
});

const rect = (x: number): ScreenRect => ({ x, y: 300, width: 80, height: 60 });

/** The office with its interface, entered through the entry screen, and its objects placed where a scene would put them. */
async function mount() {
  render(<App />);
  const user = userEvent.setup();
  await user.type(screen.getByLabelText(es.entry.name), 'Ana');
  await user.type(screen.getByLabelText(es.entry.key), 'patito');
  await user.click(screen.getByRole('button', { name: es.entry.enter }));
  await screen.findByRole('img', { name: es.office.label });
  act(() => mocks.bridge.update({ objects: Object.fromEntries(OBJECT_IDS.map((id, index) => [id, rect(100 * index)])) }));
  return user;
}

const TITLES: Record<WindowId, string> = { board: es.board.title, cabinet: es.folder.archive, wardrobe: es.wardrobe.title, news: es.news.title, feedback: es.feedback.title };

describe('the office with its interface', () => {
  it.each(WINDOW_IDS)('opens the window of the %s when the office asks, and closes it with Escape', async (id) => {
    const user = await mount();
    expect(screen.queryByRole('dialog')).toBeNull();
    act(() => mocks.bridge.emit('open', id));
    expect(await screen.findByRole('dialog', { name: TITLES[id] })).toBeTruthy();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('sounds the gong when the server says that it was struck', async () => {
    const strike = vi.spyOn(gongSound, 'strike');
    await mount();
    expect(strike).not.toHaveBeenCalled();
    act(() => room.emit('gong', {}));
    expect(strike).toHaveBeenCalledOnce();
    strike.mockRestore();
  });

  it('locks the office input while a window is open and frees it after', async () => {
    const user = await mount();
    expect(mocks.bridge.inputLocked).toBe(false);
    act(() => mocks.bridge.emit('open', 'news'));
    await screen.findByRole('dialog');
    expect(mocks.bridge.inputLocked).toBe(true);
    await user.keyboard('{Escape}');
    await waitFor(() => expect(mocks.bridge.inputLocked).toBe(false));
  });

  it('ends the aim of a throw when a window opens, and lets clicks through the labels while aiming', async () => {
    await mount();
    const label = () => screen.getByRole('button', { name: new RegExp(es.objects.news.name) });
    expect(label().classList.contains('pointer-events-none')).toBe(true);
    act(() => mocks.bridge.update({ highlight: { id: 'news', by: 'pointer' } }));
    expect(label().classList.contains('pointer-events-none')).toBe(false);
    act(() => mocks.bridge.update({ aim: 'paper' }));
    expect(label().classList.contains('pointer-events-none')).toBe(true);
    act(() => mocks.bridge.emit('open', 'news'));
    await screen.findByRole('dialog');
    expect(mocks.bridge.getState().aim).toBeNull();
  });

  it('takes the notes that the server sends through every phase, in the board and out of it, without failing', async () => {
    await mount();
    act(() => {
      room.state.retro.id = 'r1';
      room.state.retro.title = 'Retro 4';
      room.state.retro.phase = 'writing';
      room.changeState();
    });
    act(() => mocks.bridge.emit('open', 'board'));
    // With a retro open the board is named after it.
    await screen.findByRole('dialog', { name: 'Retro 4' });
    const SECRET = 'Todo salió bien';
    const hidden = { id: 'a'.repeat(24), region: 'well', x: 10, y: 10, hidden: true };
    act(() => room.emit('notes', { replace: true, notes: [hidden], removed: [] }));
    act(() => room.emit('notes', { replace: false, notes: [{ ...hidden, x: 200, y: 120 }], removed: [] }));
    // Before the reveal a person who did not write the note holds its place and nothing of its text.
    expect(screen.queryAllByText(SECRET)).toHaveLength(0);

    // The phase changes, so the notes are asked for again, once.
    const asked = room.sentOf('requestNotes').length;
    act(() => {
      room.state.retro.phase = 'reveal';
      room.changeState();
    });
    await waitFor(() => expect(room.sentOf('requestNotes')).toHaveLength(asked + 1));
    expect(screen.queryAllByText(SECRET)).toHaveLength(0);

    // The server answers with the note turned over, and a spotlight and a removal follow.
    const shown = { ...hidden, hidden: false, stackId: null, content: textDocument(SECRET), owner: null, carried: 0, review: null };
    act(() => room.emit('notes', { replace: true, notes: [shown], removed: [] }));
    expect((await screen.findAllByText(SECRET)).length).toBeGreaterThan(0);
    act(() => room.emit('spotlight', { id: shown.id, ask: false }));
    act(() => room.emit('notes', { replace: false, notes: [], removed: [shown.id] }));
    act(() => room.emit('spotlight', null));
    await waitFor(() => expect(screen.queryAllByText(SECRET)).toHaveLength(0));
    expect(screen.getByRole('dialog', { name: 'Retro 4' })).toBeTruthy();
  });
});

describe('focus mode in the office', () => {
  it('shows the banner from the state of the room, and sends the toggle of the facilitator', async () => {
    const user = await mount();
    expect(document.querySelector('.focus-banner')).toBeNull();
    act(() => {
      room.state.facilitator = 'me';
      room.changeState();
    });
    await user.click(screen.getByRole('button', { name: es.focus.toggle, pressed: false }));
    expect(room.sentOf('setFocus')).toEqual([{ focus: true }]);
    act(() => {
      room.state.chaos.focus = true;
      room.changeState();
    });
    expect(document.querySelector('.focus-banner')?.textContent).toBe(es.focus.banner);
    await user.click(screen.getByRole('button', { name: es.focus.toggle, pressed: true }));
    expect(room.sentOf('setFocus')).toEqual([{ focus: true }, { focus: false }]);
  });
});
