import { PHASE, textDocument, type ShownNote } from '@retroquack/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { asSession, fakeSession } from '../src/testSetup.ts';
import { ToolError } from './lib/office.ts';
import { checkOpenRetro, currentVote, describeSeed, endVote, expectOk, positionOf, reviewVerdict, Seeding, stackOf, stackOnto, summarise, uploadImage, type SeedSummary } from './lib/seedRetro.ts';

const HASH = 'a'.repeat(64);
const NOT_FOUND = 404;
const SERVER_ERROR = 500;
const REFUSED = 7;

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** Answers the next request of the tool with a body, as the server of the images would. */
function answerWith(status: number, body: unknown): void {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status })));
}

describe('uploading an image', () => {
  it('sends the file with the ticket and returns the hash that the server stored', async () => {
    answerWith(200, { hash: HASH, animated: false, width: 320, height: 200 });
    const file = Buffer.from('picture');
    expect(await uploadImage('http://office.test', 'ticket-1', file)).toBe(HASH);
    const [address, init] = vi.mocked(fetch).mock.calls[0] ?? [];
    expect(address).toBe('http://office.test/images');
    expect(init?.method).toBe('POST');
    expect(Object.values(init?.headers as Record<string, string>)).toContain('ticket-1');
  });

  it('says that a server without images cannot seed the notes that carry one', async () => {
    answerWith(NOT_FOUND, { error: 'missing' });
    await expect(uploadImage('http://office.test', 't', Buffer.alloc(1))).rejects.toThrow('This server has no images');
  });

  it('repeats the reason that the server gave when it refuses an image, or its status when it gave none', async () => {
    answerWith(SERVER_ERROR, { error: 'too big' });
    await expect(uploadImage('http://office.test', 't', Buffer.alloc(1))).rejects.toThrow('The server refused an image: too big');
    answerWith(SERVER_ERROR, 'not json at all');
    await expect(uploadImage('http://office.test', 't', Buffer.alloc(1))).rejects.toThrow('The server refused an image: 500');
    answerWith(SERVER_ERROR, {});
    await expect(uploadImage('http://office.test', 't', Buffer.alloc(1))).rejects.toThrow('refused an image: 500');
  });

  it('does not trust an answer that is not what an upload answers with', async () => {
    answerWith(200, { hash: 'short' });
    await expect(uploadImage('http://office.test', 't', Buffer.alloc(1))).rejects.toThrow('answered an image upload with something unexpected');
  });
});

describe('the retro that is seeded', () => {
  it('accepts a retro that waits or is writing, and a board with notes only when forced', () => {
    expect(() => checkOpenRetro(PHASE.waiting, 0, false)).not.toThrow();
    expect(() => checkOpenRetro(PHASE.writing, 0, false)).not.toThrow();
    expect(() => checkOpenRetro(PHASE.writing, 4, true)).not.toThrow();
    expect(() => checkOpenRetro(PHASE.writing, 4, false)).toThrow('The board already has 4 notes. Use --force');
  });

  it('refuses a retro in which private writing is over', () => {
    for (const phase of [PHASE.reveal, PHASE.discussion, PHASE.closing]) {
      expect(() => checkOpenRetro(phase, 0, true)).toThrow(`The open retro is in "${phase}"`);
    }
  });

  it('keeps the first actions of the seed and drops the others in the closing review', () => {
    const own = ['a', 'b', 'c', 'd', 'e'];
    const verdicts = own.map((id) => reviewVerdict({ id, carried: 0 } as ShownNote, own));
    expect(verdicts).toEqual(['keep', 'keep', 'keep', 'drop', 'drop']);
  });

  it('keeps what an earlier retro handed on once more, and drops it after that', () => {
    expect(reviewVerdict({ id: 'x', carried: 1 } as ShownNote, [])).toBe('keep');
    expect(reviewVerdict({ id: 'x', carried: 2 } as ShownNote, [])).toBe('drop');
    expect(reviewVerdict({ id: 'x', carried: 5 } as ShownNote, [])).toBe('drop');
  });
});

describe('reading what the room shows', () => {
  it('turns a request that worked into nothing, and one that did not into an error that names the step', () => {
    expect(() => expectOk('start the vote')(undefined)).not.toThrow();
    expect(() => expectOk('start the vote')(REFUSED)).toThrow('The facilitator could not start the vote (code 7).');
    expect(() => expectOk('start the vote')(REFUSED)).toThrow(ToolError);
  });

  it('knows where a person stands, and puts a person that the room does not show at the corner', () => {
    const fake = fakeSession('boss');
    fake.room.state.people.set('there', { x: 30, y: 40 });
    expect(positionOf(asSession(fake), 'there')).toEqual({ x: 30, y: 40 });
    expect(positionOf(asSession(fake), 'gone')).toEqual({ x: 0, y: 0 });
  });

  it('tells the stack of a note: none for a hidden one, the id for a stacked one, and nothing for an unknown one', () => {
    const fake = fakeSession('boss');
    fake.notes.set('hidden', { id: 'hidden', hidden: true });
    fake.notes.set('stacked', { id: 'stacked', hidden: false, stackId: 's1' });
    fake.notes.set('alone', { id: 'alone', hidden: false, stackId: null });
    const session = asSession(fake);
    expect(stackOf(session, 'hidden')).toBeNull();
    expect(stackOf(session, 'stacked')).toBe('s1');
    expect(stackOf(session, 'alone')).toBeNull();
    expect(stackOf(session, 'unknown')).toBeUndefined();
  });

  it('refuses to read a vote that is not in the status that was expected', () => {
    const fake = fakeSession('boss');
    fake.room.state.retro.vote = '';
    expect(() => currentVote(asSession(fake), 'open')).toThrow('The vote is not open.');
    fake.room.state.retro.vote = voteJson('ended');
    expect(() => currentVote(asSession(fake), 'open')).toThrow('The vote is not open.');
    expect(currentVote(asSession(fake), 'ended')).toMatchObject({ question: '¿Probamos?', status: 'ended' });
  });
});

function voteJson(status: 'open' | 'ended'): string {
  return JSON.stringify({ id: 'v1', question: '¿Probamos?', mode: 'anonymous', options: ['Sí', 'No'], noteIds: [], status, answered: 5, totals: [4, 1], eligible: null, saved: false });
}

describe('ending a vote', () => {
  it('ends it, reads its totals from what the room shows, and clears it', async () => {
    const fake = fakeSession('boss');
    fake.retro.mockImplementation(async (type: string) => {
      if (type === 'endVote') {fake.room.state.retro.vote = voteJson('ended');}
      return undefined;
    });
    expect(await endVote(asSession(fake))).toEqual({ question: '¿Probamos?', mode: 'anonymous', options: ['Sí', 'No'], totals: [4, 1], answered: 5, eligible: null });
    expect(fake.retro.mock.calls.map(([type]) => type)).toEqual(['endVote', 'dismissVote']);
  });

  it('stops when the room refuses to end it, or to clear it', async () => {
    const refusing = fakeSession('boss');
    refusing.retro.mockResolvedValueOnce(REFUSED);
    await expect(endVote(asSession(refusing))).rejects.toThrow('could not end the vote (code 7)');

    const stuck = fakeSession('boss');
    stuck.retro.mockImplementation(async (type: string) => {
      if (type === 'endVote') {stuck.room.state.retro.vote = voteJson('ended');}
      return type === 'dismissVote' ? REFUSED : undefined;
    });
    await expect(endVote(asSession(stuck))).rejects.toThrow('could not clear the vote (code 7)');
  });
});

describe('stacking a note onto another', () => {
  const member = { id: 'm1', label: 'member' };
  const target = { x: 12, y: 34 };

  it('drops it where the other note is, and waits until the room says that it is stacked', async () => {
    const fake = fakeSession('boss');
    fake.send = (type: string, payload: unknown) => {
      fake.sent.push({ type, payload });
      setTimeout(() => fake.notes.set('m1', { id: 'm1', hidden: false, stackId: 'first' }), 10);
    };
    await stackOnto(asSession(fake), member, 'first', target);
    expect(fake.sent).toEqual([{ type: 'moveNote', payload: { id: 'm1', x: 12, y: 34, onto: 'first' } }]);
  });

  it('fails with the reason of the room when it refuses', async () => {
    const fake = fakeSession('boss');
    fake.send = (type: string, payload: unknown) => {
      fake.sent.push({ type, payload });
      fake.refusals.push({ action: 'move', ok: false, reason: 'foreign' });
    };
    await expect(stackOnto(asSession(fake), member, 'first', target)).rejects.toThrow('The room refused to stack "member": foreign');
  });
});

describe('what the seed reports', () => {
  it('counts the notes of each region, the size of each stack and the actions that people see', () => {
    const fake = fakeSession('boss');
    Object.assign(fake.room.state.retro, { id: 'r1', title: 'Retro de ejemplo', sprint: 4 });
    const shown = (id: string, region: string, stackId: string | null, extra: object = {}) => fake.notes.set(id, { id, region, hidden: false, stackId, content: textDocument(`Texto ${id}`), owner: null, carried: 0, review: null, ...extra });
    shown('a', 'well', 's1');
    shown('b', 'well', 's1');
    shown('c', 'badly', null);
    shown('d', 'actions', null, { owner: 'Cuaqui', review: 'keep', carried: 1 });
    fake.notes.set('e', { id: 'e', region: 'ideas', hidden: true });
    const summary = summarise(asSession(fake), 'discussion', [], 2);
    expect(summary).toMatchObject({ retroId: 'r1', title: 'Retro de ejemplo', sprint: 4, stage: 'discussion', images: 2, archived: false, stacks: [2], notes: { well: 2, badly: 1, ideas: 1, actions: 1 } });
    expect(summary.actions).toEqual([{ text: 'Texto d', owner: 'Cuaqui', review: 'keep', carried: 1 }]);
  });

  const base: SeedSummary = { retroId: 'r1', title: 'Retro', sprint: 3, stage: 'reveal', notes: { well: 1, badly: 2, ideas: 3, actions: 4 }, images: 2, stacks: [], votes: [], actions: [], archived: false };

  it('says where the retro was left, how many notes there are, and that there are no stacks', () => {
    const lines = describeSeed(base);
    expect(lines).toEqual(['Retro "Retro", sprint 3, left at the stage "reveal".', 'Notes: 1 went well, 2 went badly, 3 ideas, 4 actions. 2 of them carry an image.', 'Stacks: none.']);
  });

  it('says that the retro is in the filing cabinet, and lists stacks, votes and actions', () => {
    const lines = describeSeed({
      ...base,
      archived: true,
      stacks: [2, 3],
      votes: [
        { question: '¿Probamos?', mode: 'anonymous', options: ['Sí', 'No'], totals: [4, 1], answered: 5, eligible: null },
        { question: '¿Qué tema?', mode: 'zones', options: ['A'], totals: null, answered: 2, eligible: 2 },
      ],
      actions: [
        { text: 'Hacer algo', owner: 'Cuaqui', review: 'keep', carried: 2 },
        { text: 'Hacer otra cosa', owner: null, review: null, carried: 0 },
      ],
    });
    expect(lines).toContain('Retro "Retro", sprint 3, closed and in the filing cabinet.');
    expect(lines).toContain('Stacks: 2 notes, 3 notes.');
    expect(lines).toContain('Vote (anonymous): ¿Probamos? Sí 4, No 1; 5 answered.');
    expect(lines).toContain('Vote (zones): ¿Qué tema? no split shown; 2 answered.');
    expect(lines).toContain('Action: Hacer algo | owner: Cuaqui | keep | carried 2');
    expect(lines).toContain('Action: Hacer otra cosa | owner: nobody | undecided');
  });
});

describe('the steps of a seeding run, when the room refuses them', () => {
  /** A seeding whose facilitator answers each request about the retro with `replies` in turn. */
  function seeding(...replies: (number | undefined)[]) {
    const facilitator = fakeSession('boss');
    for (const reply of replies) {facilitator.retro.mockResolvedValueOnce(reply);}
    const bots = [fakeSession('bot-1'), fakeSession('bot-2'), fakeSession('bot-3')].map(asSession);
    const log = vi.fn();
    const start = { base: 'http://office.test', facilitator: asSession(facilitator), bots, existing: [], through: 'archive' as const, log };
    return { facilitator, run: () => new Seeding(start).run() };
  }

  it('says that the retro could not be given its title', async () => {
    const { facilitator, run } = seeding(REFUSED);
    await expect(run()).rejects.toThrow('The retro could not be given its title (code 7).');
    expect(facilitator.retro).toHaveBeenCalledWith('editRetro', expect.objectContaining({ sprint: 1 }));
  });

  it('says that the retro could not leave waiting', async () => {
    const { run } = seeding(undefined, REFUSED);
    await expect(run()).rejects.toThrow('The retro could not move from "waiting" to "writing" (code 7).');
  });
});
