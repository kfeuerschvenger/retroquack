import { textDocument } from '@retroquack/shared';
import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App.tsx';
import { OBJECT_IDS, type OfficeBridge } from './bridge/officeBridge.ts';
import { FakeRoom } from './net/fakeRoom.ts';
import { OfficeSession } from './net/session.ts';
import { es } from './ui/es.ts';

const mocks = vi.hoisted(() => ({ enter: vi.fn(), bridge: null as unknown as OfficeBridge, renders: 0 }));
vi.mock('./net/session.ts', async (importOriginal) => ({ ...(await importOriginal<typeof import('./net/session.ts')>()), enterOffice: mocks.enter }));
vi.mock('./office/Office.tsx', () => ({
  Office: ({ bridge, label }: { bridge: OfficeBridge; label: string }) => {
    mocks.bridge = bridge;
    return <div role="img" aria-label={label} />;
  },
}));
vi.mock('./editor/CharacterCanvas.tsx', () => ({ CharacterCanvas: () => null }));
// The office page calls this hook once in each render and nowhere else, which makes it a render counter.
vi.mock('./ui/useHints.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./ui/useHints.ts')>();
  return {
    ...actual,
    useHints: (...args: Parameters<typeof actual.useHints>) => {
      mocks.renders += 1;
      return actual.useHints(...args);
    },
  };
});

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
  mocks.renders = 0;
});
afterEach(() => {
  cleanup();
  room.trigger('leave');
  localStorage.clear();
  mocks.enter.mockReset();
  vi.unstubAllGlobals();
});

async function mount() {
  render(<App />);
  const user = userEvent.setup();
  await user.type(screen.getByLabelText(es.entry.name), 'Ana');
  await user.type(screen.getByLabelText(es.entry.key), 'patito');
  await user.click(screen.getByRole('button', { name: es.entry.enter }));
  await screen.findByRole('img', { name: es.office.label });
  act(() => mocks.bridge.update({ objects: Object.fromEntries(OBJECT_IDS.map((id, index) => [id, { x: 100 * index, y: 300, width: 80, height: 60 }])) }));
}

const note = (id: string, x: number, text: string) => ({ id, region: 'well', x, y: 40, hidden: false, stackId: null, content: textDocument(text), owner: null, carried: 0, review: null });

describe('the render count of the office page', () => {
  it('does not draw the page again for the notes, with the board open or closed, and does for what the page shows', async () => {
    await mount();
    act(() => {
      room.state.retro.id = 'r1';
      room.state.retro.title = 'Retro 4';
      room.state.retro.phase = 'reveal';
      room.changeState();
    });

    // The counter is alive: a change of the retro, which the page shows, draws it.
    const afterRetro = mocks.renders;
    act(() => {
      room.state.retro.sprint = 7;
      room.changeState();
    });
    expect(mocks.renders).toBeGreaterThan(afterRetro);

    const quiet = mocks.renders;
    // With the board closed, every kind of change to the notes.
    act(() => room.emit('notes', { replace: true, notes: [note('a'.repeat(24), 10, 'Uno'), note('b'.repeat(24), 90, 'Dos')], removed: [] }));
    for (let step = 0; step < 20; step += 1) {act(() => room.emit('notes', { replace: false, notes: [note('a'.repeat(24), 10 + step * 5, 'Uno')], removed: [] }));}
    act(() => room.emit('spotlight', { id: 'a'.repeat(24), ask: false }));
    act(() => room.emit('spotlight', null));
    act(() => room.emit('notes', { replace: false, notes: [], removed: ['b'.repeat(24)] }));
    expect(mocks.renders).toBe(quiet);

    // With the board open the notes are on show, and the page around it still does not move.
    act(() => mocks.bridge.emit('open', 'board'));
    await screen.findByRole('dialog', { name: 'Retro 4' });
    const open = mocks.renders;
    expect((await screen.findAllByText('Uno')).length).toBeGreaterThan(0);
    for (let step = 0; step < 20; step += 1) {act(() => room.emit('notes', { replace: false, notes: [note('a'.repeat(24), 200 + step * 5, 'Uno')], removed: [] }));}
    act(() => room.emit('notes', { replace: false, notes: [note('c'.repeat(24), 300, 'Tres')], removed: [] }));
    expect((await screen.findAllByText('Tres')).length).toBeGreaterThan(0);
    expect(mocks.renders).toBe(open);
  });
});
