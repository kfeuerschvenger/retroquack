import { textDocument, type VoteView } from '@retroquack/shared';
import { describe, expect, it, vi } from 'vitest';
import { FakeRoom, ME } from './fakeRoom.ts';
import { OfficeSession } from './session.ts';
import { readRetro } from './useRetro.ts';
import { readRoster } from './useRoster.ts';

function open() {
  const room = new FakeRoom();
  const session = new OfficeSession(room as never);
  room.trigger('leave');
  return { room, session };
}
const person = (name: string, online = true) => ({ ...ME, name, online });

describe('readRetro', () => {
  it('has no phase and empty fields when no retro is open', () => {
    const { room } = open();
    expect(readRetro(room.state as never)).toEqual({
      id: '', title: '', subtitle: '', titleDoc: null, subtitleDoc: null, sprint: 0, nextSprint: 1, phase: null, timerEndsAt: 0, readyCount: 0, moreCount: 0, expanded: null, vote: null, mine: null, names: null,
    });
  });

  it('reads what the room holds about an open retro', () => {
    const { room } = open();
    Object.assign(room.state.retro, {
      id: 'r1', title: 'Retro 4', subtitle: 'Sprint cuatro', titleDoc: JSON.stringify(textDocument('Retro 4')), subtitleDoc: JSON.stringify(textDocument('Sprint cuatro')),
      sprint: 4, nextSprint: 5, phase: 'writing', timerEndsAt: 1234, readyCount: 2, moreCount: 1, expanded: 'badly',
    });
    expect(readRetro(room.state as never, { mine: 'ready' })).toMatchObject({
      id: 'r1', title: 'Retro 4', titleDoc: textDocument('Retro 4'), subtitleDoc: textDocument('Sprint cuatro'), sprint: 4, nextSprint: 5, phase: 'writing', timerEndsAt: 1234, readyCount: 2, moreCount: 1, expanded: 'badly', mine: 'ready', names: null,
    });
  });

  it('has no documents and no vote when the server lacks those fields, also on the first read of the page', async () => {
    const { room } = open();
    Object.assign(room.state.retro, { titleDoc: undefined, subtitleDoc: undefined, vote: undefined });
    vi.resetModules();
    const fresh = await import('./useRetro.ts');
    expect(fresh.readRetro(room.state as never)).toMatchObject({ titleDoc: null, subtitleDoc: null, vote: null });
  });

  it('drops a phase, a region and a document that it does not know, instead of failing', () => {
    const { room } = open();
    Object.assign(room.state.retro, { phase: 'dancing', expanded: 'nowhere', titleDoc: '{not json', subtitleDoc: JSON.stringify({ type: 'doc', content: [{ type: 'image' }] }), vote: 'garbage' });
    expect(readRetro(room.state as never)).toMatchObject({ phase: null, expanded: null, titleDoc: null, subtitleDoc: null, vote: null });
  });

  it('reads the vote that is shown', () => {
    const { room } = open();
    const vote: VoteView = { id: 'v1', question: 'Q', mode: 'anonymous', options: ['a', 'b'], noteIds: [], status: 'open', answered: 1, totals: null, eligible: null, saved: true };
    room.state.retro.vote = JSON.stringify(vote);
    expect(readRetro(room.state as never).vote).toEqual(vote);
  });

  it('gives the facilitator the names behind the counts, only of people who are online, in order, and the waiting ones apart', () => {
    const { room } = open();
    room.state.people.clear();
    room.state.people.set('a', person('Zoe'));
    room.state.people.set('b', person('Ana'));
    room.state.people.set('c', person('Luis'));
    room.state.people.set('d', person('Max'));
    room.state.people.set('e', person('Gone', false));
    const { names } = readRetro(room.state as never, { mine: null, ready: ['a', 'b', 'e'], more: ['c'] });
    expect(names).toEqual({ ready: ['Ana', 'Zoe'], more: ['Luis'], waiting: ['Max'] });
  });

  it('gives no names unless both lists came', () => {
    const { room } = open();
    expect(readRetro(room.state as never, { mine: 'more', ready: ['me'] }).names).toBeNull();
  });
});

describe('readRoster', () => {
  it('lists everybody by name and then by id, with who is online and who facilitates', () => {
    const { room, session } = open();
    room.state.people.clear();
    room.state.people.set('2', person('Ana'));
    room.state.people.set('1', person('Ana', false));
    room.state.people.set('3', person('Beto'));
    room.state.facilitator = '3';
    expect(readRoster(session)).toEqual({
      facilitator: '3',
      people: [
        { id: '1', name: 'Ana', online: false },
        { id: '2', name: 'Ana', online: true },
        { id: '3', name: 'Beto', online: true },
      ],
    });
  });

  it('has an empty facilitator while the role is vacant', () => {
    const { session } = open();
    expect(readRoster(session)).toEqual({ facilitator: '', people: [{ id: 'me', name: 'Ana', online: true }] });
  });
});
