import { textDocument, type NoteView, type RetroAnswer } from '@retroquack/shared';
import { act, cleanup, render } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NoteBook } from '../net/NoteBook.ts';
import type { RetroView } from '../net/useRetro.ts';
import { OfficeContext, RoomContext, type OfficeContextValue, type RoomContextValue } from './OfficeContext.tsx';
import { RetroPanel } from './RetroPanel.tsx';
import type { RetroActions } from './RetroControls.tsx';
import type { VoteNote } from './VoteDialog.tsx';

/** What the panel hands to the children that it wires, which these tests read instead of drawing them. */
const seen = vi.hoisted(() => ({ bar: null as null | { onMark: (mark: string) => void; now: () => number; facilitating: boolean }, controls: null as null | Record<string, unknown> }));

vi.mock('./RetroBar.tsx', () => ({
  RetroBar: (props: { onMark: (mark: string) => void; now: () => number; facilitating: boolean; children?: ReactNode }) => {
    seen.bar = props;
    return props.children;
  },
}));
vi.mock('./RetroControls.tsx', () => ({
  RetroControls: (props: Record<string, unknown>) => {
    seen.controls = props;
    return null;
  },
}));

afterEach(() => {
  cleanup();
  seen.bar = null;
  seen.controls = null;
});

const answer: RetroAnswer = { ok: true } as RetroAnswer;
const NOW = 1234;
const MINUTES = 7;
const SPRINT = 12;
const ID_ONE = 'a1'.repeat(12);
const ID_TWO = 'b2'.repeat(12);

const retro = (phase: RetroView['phase']): RetroView => ({ id: 'r', title: 't', subtitle: '', titleDoc: null, subtitleDoc: null, sprint: 1, nextSprint: 2, phase, timerEndsAt: 0 }) as RetroView;

const shown = (id: string, text: string, region: NoteView['region'] = 'well', review: 'keep' | null = null): NoteView => ({ id, region, x: 0, y: 0, hidden: false, stackId: null, content: textDocument(text), owner: null, carried: 0, review });
const hidden = (id: string): NoteView => ({ id, region: 'well', x: 0, y: 0, hidden: true });

function mount(phase: RetroView['phase'], facilitating: boolean) {
  const notes = new NoteBook(vi.fn());
  const session = {
    notes,
    serverNow: () => NOW,
    markReady: vi.fn(),
    startVote: vi.fn(() => Promise.resolve(answer)),
    createRetro: vi.fn(() => Promise.resolve(answer)),
    editRetro: vi.fn(() => Promise.resolve(answer)),
    discardRetro: vi.fn(() => Promise.resolve(answer)),
    moveRetro: vi.fn(() => Promise.resolve(answer)),
    closeRetro: vi.fn(() => Promise.resolve(answer)),
    startTimer: vi.fn(() => Promise.resolve(answer)),
    addTime: vi.fn(() => Promise.resolve(answer)),
    stopTimer: vi.fn(() => Promise.resolve(answer)),
  };
  const bridge = { holdInput: vi.fn(() => vi.fn()) };
  const office = { session, bridge } as unknown as OfficeContextValue;
  const room = { retro: retro(phase), facilitating } as unknown as RoomContextValue;
  const view = render(
    <OfficeContext.Provider value={office}>
      <RoomContext.Provider value={room}>
        <RetroPanel openFailed={false} />
      </RoomContext.Provider>
    </OfficeContext.Provider>,
  );
  return { session, notes, view };
}

const controls = () => seen.controls as unknown as RetroActions & { voteNotes: readonly VoteNote[]; unreviewed: number; openFailed: boolean };

describe('the bar of the retro', () => {
  it('forwards the mark of being done to the session and reads the clock of the server', () => {
    const { session } = mount('writing', false);
    expect(seen.bar?.now()).toBe(NOW);
    seen.bar?.onMark('done');
    expect(session.markReady).toHaveBeenCalledWith('done');
  });

  it('shows the controls to the facilitator only', () => {
    mount('writing', false);
    expect(seen.controls).toBeNull();
    cleanup();
    mount('writing', true);
    expect(seen.controls).not.toBeNull();
  });
});

describe('the controls of the facilitator', () => {
  it('turn each request into a call to the session, with what the request names', async () => {
    const { session } = mount('discussion', true);
    const actions = controls();
    const vote = { kind: 'dots' } as never;
    await actions.onStartVote(vote);
    await actions.onCreate();
    await actions.onEdit(textDocument('Titulo'), null, SPRINT);
    await actions.onDiscard();
    await actions.onMove('discussion', 'next');
    await actions.onClose();
    await actions.onStartTimer(MINUTES);
    await actions.onAddTime(MINUTES);
    await actions.onStopTimer();
    expect(session.startVote).toHaveBeenCalledWith(vote);
    expect(session.createRetro).toHaveBeenCalledOnce();
    expect(session.editRetro).toHaveBeenCalledWith(textDocument('Titulo'), null, SPRINT);
    expect(session.discardRetro).toHaveBeenCalledOnce();
    expect(session.moveRetro).toHaveBeenCalledWith('discussion', 'next');
    expect(session.closeRetro).toHaveBeenCalledOnce();
    expect(session.startTimer).toHaveBeenCalledWith(MINUTES);
    expect(session.addTime).toHaveBeenCalledWith(MINUTES);
    expect(session.stopTimer).toHaveBeenCalledOnce();
  });

  it('offer a vote only the notes that this person can read, with their text', () => {
    const { notes } = mount('discussion', true);
    act(() => notes.applyNotes({ replace: true, removed: [], notes: [shown(ID_ONE, 'uno'), hidden(ID_TWO)] }));
    expect(controls().voteNotes).toEqual([{ id: ID_ONE, text: 'uno' }]);
  });

  it('keep the same list of notes for a change that touches none of their ids or texts, and a new one when a text changes', () => {
    const { notes } = mount('discussion', true);
    act(() => notes.applyNotes({ replace: true, removed: [], notes: [shown(ID_ONE, 'uno')] }));
    const first = controls().voteNotes;
    act(() => notes.applyNotes({ replace: false, removed: [], notes: [{ ...shown(ID_ONE, 'uno'), x: 50 }] }));
    expect(controls().voteNotes).toBe(first);
    act(() => notes.applyNotes({ replace: false, removed: [], notes: [shown(ID_ONE, 'cambiado')] }));
    expect(controls().voteNotes).toEqual([{ id: ID_ONE, text: 'cambiado' }]);
    act(() => notes.applyNotes({ replace: false, removed: [], notes: [shown(ID_ONE, 'cambiado'), shown(ID_TWO, 'dos')] }));
    expect(controls().voteNotes).toHaveLength(2);
  });

  it('count the actions that the closing review has not decided, and only while the retro is closing', () => {
    const closing = mount('closing', true);
    act(() => closing.notes.applyNotes({ replace: true, removed: [], notes: [shown(ID_ONE, 'a', 'actions'), shown(ID_TWO, 'b', 'actions', 'keep'), shown('c3'.repeat(12), 'c', 'well')] }));
    expect(controls().unreviewed).toBe(1);
    cleanup();
    const discussing = mount('discussion', true);
    act(() => discussing.notes.applyNotes({ replace: true, removed: [], notes: [shown(ID_ONE, 'a', 'actions')] }));
    expect(controls().unreviewed).toBe(0);
  });
});
