import { textDocument, VOTE_MIN_ANONYMOUS, type Phase, type Point, type VoteView } from '@retroquack/shared';
import { describe, expect, it } from 'vitest';
import { openStorage } from './storage/Storage.ts';
import { VoteBooth } from './VoteBooth.ts';

/** A booth over an in-memory storage, with the room replaced by what the booth asks of it. */
function booth(phase: Phase = 'reveal', people: Point[] = []) {
  const storage = openStorage(':memory:');
  const retro = storage.retros.create({ title: textDocument('Retro') });
  const shown: (VoteView | null)[] = [];
  const answers: unknown[] = [];
  const link = { show: (view: VoteView | null) => void shown.push(view), people: () => people, send: (_session: string, _type: 'voteAnswer', payload: unknown) => void answers.push(payload) };
  const voteBooth = new VoteBooth(storage, { retroId: () => retro.id, phase: () => phase }, link);
  return { storage, retroId: retro.id, shown, voteBooth, last: () => shown.at(-1)! };
}

/** Each row is how many people chose each of three options. */
const SPLITS: { answers: [number, number, number]; shown: boolean }[] = [
  { answers: [0, 0, 0], shown: false },
  { answers: [1, 0, 0], shown: false },
  { answers: [2, 0, 0], shown: false },
  { answers: [1, 1, 0], shown: false },
  { answers: [3, 0, 0], shown: true },
  { answers: [2, 1, 0], shown: true },
  { answers: [1, 1, 1], shown: true },
  { answers: [4, 2, 1], shown: true },
];

describe('the split of an anonymous vote', () => {
  it('asks for at least three answers before it is shown or stored', () => {
    expect(VOTE_MIN_ANONYMOUS).toBe(3);
  });

  it.each(SPLITS)('with answers $answers it shows and stores the split: $shown', ({ answers, shown }) => {
    const { storage, retroId, voteBooth, last } = booth();
    expect(voteBooth.start({ question: '¿Sí?', mode: 'anonymous', options: ['a', 'b', 'c'], noteIds: [] })).toBeUndefined();
    const { id } = last()!;
    let voter = 0;
    answers.forEach((count, option) => {
      for (let n = 0; n < count; n += 1) {voteBooth.cast(`session-${(voter += 1)}`, id, option);}
    });
    // While it runs nobody is told how the answers split, whatever their number.
    expect(last()).toMatchObject({ status: 'open', answered: voter, totals: null, eligible: null });
    expect(voteBooth.end()).toBeUndefined();
    const total = answers.reduce((sum, count) => sum + count, 0);
    const expected = shown ? answers : null;
    expect(last()).toMatchObject({ status: 'ended', answered: total, totals: expected, saved: true });
    expect(storage.votes.list(retroId)).toMatchObject([{ id, totals: expected, answered: total }]);
    expect(JSON.stringify(storage.votes.list(retroId))).not.toContain('session-');
  });

  it('shows the split of a vote in zones however few people stand there, because everybody sees the floor', () => {
    const people: Point[] = [];
    const { voteBooth, last } = booth('reveal', people);
    expect(voteBooth.start({ question: '¿Dónde?', mode: 'zones', options: ['a', 'b'], noteIds: [] })).toBeUndefined();
    voteBooth.end();
    expect(last()).toMatchObject({ status: 'ended', mode: 'zones', answered: 0, totals: [0, 0] });
  });
});
