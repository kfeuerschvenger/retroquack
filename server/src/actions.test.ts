import { clientMessages, neighbourPhase, OfficeRoomState, OWNER_MAX, PHASES, Person, REFUSAL, RetroState, textDocument, tidyCell, type NoteAnswer, type NoteView, type Phase, type Region, type ServerMessages } from '@retroquack/shared';
import { describe, expect, it } from 'vitest';
import { Archive } from './Archive.ts';
import { NoteBoard, type NoteLink } from './NoteBoard.ts';
import { hashOwnerKey, matchesOwnerKey } from './ownerKey.ts';
import { RetroDirector } from './RetroDirector.ts';
import { openStorage } from './storage/Storage.ts';

const id = (n: number) => n.toString(16).padStart(24, '0');
const key = (n: number) => n.toString(16).padStart(48, '0');
const PEOPLE = ['ana', 'luis', 'eva', 'fac'] as const;

interface Sent {
  to: string;
  type: keyof ServerMessages;
  payload: unknown;
}

/** An office with a storage, a director, a board of notes, and the four people of the notes tests, the last of whom facilitates. */
function office(storage = openStorage(':memory:')) {
  const state = new OfficeRoomState();
  state.retro = new RetroState({ id: '', title: '', subtitle: '', titleDoc: '', subtitleDoc: '', sprint: 0, nextSprint: 1, phase: '', timerEndsAt: 0, readyCount: 0, moreCount: 0, expanded: '', vote: '' });
  for (const person of PEOPLE) {state.people.set(person, new Person({ name: person, look: '', x: 0, y: 0, online: true }));}
  const director = new RetroDirector(state, storage);
  director.load();
  const sent: Sent[] = [];
  const link: NoteLink = {
    sessions: () => [...PEOPLE],
    send: (to, type, payload) => void sent.push({ to, type, payload }),
    isFacilitator: (session) => session === 'fac',
    inOpenVote: () => false,
  };
  const board = new NoteBoard(storage, { retroId: () => state.retro.id, phase: () => director.phase }, link);
  const answers = (session: string) => sent.filter((message) => message.to === session && message.type === 'noteAnswer').map((message) => message.payload as NoteAnswer);
  const held = (session: string): Map<string, NoteView> => {
    const notes = new Map<string, NoteView>();
    for (const message of sent) {
      if (message.to !== session || message.type !== 'notes') {continue;}
      const update = message.payload as ServerMessages['notes'];
      if (update.replace) {notes.clear();}
      update.removed.forEach((removed) => notes.delete(removed));
      update.notes.forEach((note) => notes.set(note.id, note));
    }
    return notes;
  };
  /** Walks the retro to a phase, forward or back, one step at a time. */
  const move = (target: Phase) => {
    while (director.phase !== target) {
      const direction = PHASES.indexOf(target) > PHASES.indexOf(director.phase!) ? 'next' : 'back';
      expect(neighbourPhase(director.phase!, direction)).toBeDefined();
      expect(director.move(director.phase!, direction)).toBeUndefined();
      board.reset();
    }
  };
  const write = (session: string, n: number, region: Region, text: string, x = 20, y = 20) => board.create(session, { id: id(n), key: key(n), region, content: textDocument(text), x, y });
  const open = () => {
    expect(director.create()).toBeUndefined();
    board.reset();
  };
  const close = () => {
    move('closing');
    expect(director.close()).toBeUndefined();
    board.reset();
  };
  const last = (session: string) => answers(session).at(-1);
  return { state, storage, director, board, sent, answers, held, move, write, open, close, last };
}

/** A retro that wrote three actions, kept two of them and dropped one, and closed. */
function closedRetro(env = office()) {
  env.open();
  env.move('discussion');
  env.write('ana', 1, 'actions', 'Alertas para el ambiente de pruebas', 20, 20);
  env.write('luis', 2, 'actions', 'Esconder la cafetera del pato', 220, 20);
  env.write('eva', 3, 'actions', 'Comprar una tapa para el boton rojo', 420, 20);
  env.write('eva', 4, 'well', 'Un post-it de otra region');
  env.move('closing');
  env.board.setOwner('ana', { id: id(1), owner: 'Ana', key: key(1) });
  env.board.review('fac', { id: id(1), status: 'keep' });
  env.board.review('fac', { id: id(2), status: 'keep' });
  env.board.review('fac', { id: id(3), status: 'drop' });
  expect(env.director.close()).toBeUndefined();
  env.board.reset();
  return env;
}

describe('who names the owner of an action', () => {
  it('lets the author of the action and the facilitator name it, in the phases where actions are written, and nobody else', () => {
    const env = office();
    env.open();
    env.move('discussion');
    env.write('ana', 1, 'actions', 'Alertas');
    // The room reads the message with its schema before the board sees it, and the schema tidies the name.
    env.board.setOwner('ana', clientMessages.setActionOwner.parse({ id: id(1), owner: '  Ana   y Luis ', key: key(1) }));
    expect(env.last('ana')).toEqual({ action: 'owner', id: id(1), ok: true });
    expect(env.storage.notes.find(id(1))!.responsible).toBe('Ana y Luis');
    expect(env.held('luis').get(id(1))).toMatchObject({ owner: 'Ana y Luis' });

    env.board.setOwner('luis', { id: id(1), owner: 'Luis' });
    expect(env.last('luis')).toMatchObject({ ok: false, reason: 'foreign' });
    env.board.setOwner('luis', { id: id(1), owner: 'Luis', key: key(9) });
    expect(env.last('luis')).toMatchObject({ ok: false, reason: 'foreign' });
    env.board.setOwner('fac', { id: id(1), owner: 'Eva' });
    expect(env.last('fac')).toEqual({ action: 'owner', id: id(1), ok: true });
    expect(env.storage.notes.find(id(1))!.responsible).toBe('Eva');
    env.board.setOwner('ana', { id: id(1), owner: null, key: key(1) });
    expect(env.storage.notes.find(id(1))!.responsible).toBeNull();
  });

  it('refuses a note that is not an action, and an action in a phase that does not take actions', () => {
    const env = office();
    env.open();
    env.move('writing');
    env.write('ana', 1, 'well', 'Algo que salio bien');
    env.board.setOwner('ana', { id: id(1), owner: 'Ana', key: key(1) });
    expect(env.last('ana')).toMatchObject({ ok: false, reason: 'invalid' });
    env.move('discussion');
    env.write('ana', 2, 'actions', 'Una accion');
    env.move('reveal');
    env.board.setOwner('fac', { id: id(2), owner: 'Ana' });
    expect(env.last('fac')).toMatchObject({ ok: false, reason: 'closed' });
    env.board.setOwner('fac', { id: id(7), owner: 'Ana' });
    expect(env.last('fac')).toMatchObject({ ok: false, reason: 'absent' });
    expect(env.storage.notes.find(id(2))!.responsible).toBeNull();
  });

  it('bounds the owner to plain text of a limited length, where the room reads the message', () => {
    const schema = clientMessages.setActionOwner;
    expect(schema.safeParse({ id: id(1), owner: 'x'.repeat(OWNER_MAX) }).success).toBe(true);
    expect(schema.safeParse({ id: id(1), owner: 'x'.repeat(OWNER_MAX + 1) }).success).toBe(false);
    expect(schema.safeParse({ id: id(1), owner: '   ' }).success).toBe(false);
    expect(schema.safeParse({ id: id(1), owner: '\u200B\u2800' }).success).toBe(false);
    expect(schema.parse({ id: id(1), owner: 'Ana\u0000\nLuis' }).owner).toBe('Ana Luis');
    expect(schema.safeParse({ id: id(1), owner: { text: 'Ana' } }).success).toBe(false);
    expect(schema.safeParse({ id: id(1), owner: null }).success).toBe(true);
    expect(schema.safeParse({ id: id(1), owner: 'Ana', extra: 1 }).success).toBe(false);
  });
});

describe('the closing review', () => {
  it('lets only the facilitator keep or drop an action, and only in the closing review', () => {
    const env = office();
    env.open();
    env.move('discussion');
    env.write('ana', 1, 'actions', 'Alertas');
    env.board.review('fac', { id: id(1), status: 'keep' });
    expect(env.last('fac')).toMatchObject({ ok: false, reason: 'closed' });
    env.move('closing');
    env.board.review('ana', { id: id(1), status: 'keep' });
    expect(env.last('ana')).toMatchObject({ ok: false, reason: 'notFacilitator' });
    env.board.review('fac', { id: id(1), status: 'keep' });
    expect(env.last('fac')).toEqual({ action: 'review', id: id(1), ok: true });
    expect(env.held('luis').get(id(1))).toMatchObject({ review: 'keep' });
    env.board.review('fac', { id: id(1), status: 'drop' });
    expect(env.storage.notes.find(id(1))!.reviewStatus).toBe('drop');
    env.board.review('fac', { id: id(1), status: null });
    expect(env.storage.notes.find(id(1))!.reviewStatus).toBeNull();
  });

  it('lets anyone add an action during the closing review, as in the discussion', () => {
    const env = office();
    env.open();
    env.move('closing');
    expect(env.write('luis', 1, 'actions', 'Una accion de ultima hora')).toBe(true);
    expect(env.write('luis', 2, 'well', 'Esto ya no')).toBe(false);
    expect(env.last('luis')).toMatchObject({ ok: false, reason: 'closed' });
  });

  it('does not close the retro while an action has no decision', () => {
    const env = office();
    env.open();
    env.move('closing');
    env.write('ana', 1, 'actions', 'Alertas');
    expect(env.director.close()).toBe(REFUSAL.conflict);
    expect(env.state.retro.id).not.toBe('');
    env.board.review('fac', { id: id(1), status: 'drop' });
    expect(env.director.close()).toBeUndefined();
  });
});

describe('the actions that the next retro starts with', () => {
  it('copies the kept actions, with their owner and one more retro carried, and leaves the dropped one behind', () => {
    const env = closedRetro();
    env.open();
    const copies = env.storage.notes.list(env.state.retro.id);
    expect(copies.map((note) => [note.region, note.responsible, note.timesCarried, note.reviewStatus, note.stackId])).toEqual([
      ['actions', 'Ana', 1, null, null],
      ['actions', null, 1, null, null],
    ]);
    expect(copies.map((note) => JSON.stringify(note.content))).toEqual([JSON.stringify(textDocument('Alertas para el ambiente de pruebas')), JSON.stringify(textDocument('Esconder la cafetera del pato'))]);
    expect(copies.map(({ x, y }) => ({ x, y }))).toEqual([tidyCell(0), tidyCell(1)]);
    expect(env.state.retro.phase).toBe('waiting');
  });

  it('counts the retros that an action went through, one more each time it is kept', () => {
    const env = closedRetro();
    env.open();
    env.move('closing');
    const [first, second] = env.storage.notes.list(env.state.retro.id);
    env.board.review('fac', { id: first!.id, status: 'keep' });
    env.board.review('fac', { id: second!.id, status: 'drop' });
    expect(env.director.close()).toBeUndefined();
    env.open();
    expect(env.storage.notes.list(env.state.retro.id).map((note) => [note.responsible, note.timesCarried])).toEqual([['Ana', 2]]);
  });

  it('gives the copies no author key, so only the facilitator can change them', () => {
    const env = closedRetro();
    env.open();
    env.move('discussion');
    const copy = env.storage.notes.list(env.state.retro.id)[0]!;
    expect(copy.ownerKeyHash).toBe('');
    // Neither the key of the action that was copied nor an empty one proves anything.
    for (const attempt of [key(1), key(0), ''.padStart(48, '0')]) {
      expect(matchesOwnerKey(attempt, copy.ownerKeyHash)).toBe(false);
      env.board.edit('ana', { id: copy.id, content: textDocument('cambiada'), key: attempt as never });
      expect(env.last('ana')).toMatchObject({ ok: false, reason: 'foreign' });
    }
    env.board.setOwner('ana', { id: copy.id, owner: 'Ana', key: key(1) });
    expect(env.last('ana')).toMatchObject({ ok: false, reason: 'foreign' });
    env.board.remove('luis', { id: copy.id });
    expect(env.last('luis')).toMatchObject({ ok: false, reason: 'foreign' });
    env.board.setOwner('fac', { id: copy.id, owner: 'Luis' });
    expect(env.last('fac')).toEqual({ action: 'owner', id: copy.id, ok: true });
    env.board.edit('fac', { id: copy.id, content: textDocument('cambiada por quien facilita') });
    expect(env.last('fac')).toEqual({ action: 'edit', id: copy.id, ok: true });
    expect(env.storage.notes.find(copy.id)!.timesCarried).toBe(1);
  });

  it('shows a carried action to everybody from the first phase, while a new note still stays hidden until the reveal', () => {
    const env = closedRetro();
    env.open();
    const [copy] = env.storage.notes.list(env.state.retro.id);
    for (const phase of ['waiting', 'writing'] as const) {
      env.move(phase);
      for (const person of PEOPLE) {
        env.board.request(person, []);
        expect(env.held(person).get(copy!.id)).toMatchObject({ hidden: false, carried: 1, owner: 'Ana', stackId: null });
      }
    }
    // A note that somebody writes now is hidden from everybody else, and the count that marks a carried action is not something that a client can send.
    env.write('luis', 10, 'ideas', 'una idea secreta');
    env.board.request('ana', []);
    env.board.request('fac', []);
    expect(env.held('ana').get(id(10))).toEqual({ id: id(10), region: 'ideas', x: 20, y: 20, hidden: true });
    expect(env.held('fac').get(id(10))).toEqual({ id: id(10), region: 'ideas', x: 20, y: 20, hidden: true });
    expect(env.storage.notes.find(id(10))!.timesCarried).toBe(0);
    expect(JSON.stringify(env.sent.filter((message) => message.to !== 'luis'))).not.toContain('secreta');
  });

  it('does not lose the kept actions when the retro that received them is discarded: the next retro receives them once', () => {
    const env = closedRetro();
    env.open();
    expect(env.storage.notes.count(env.state.retro.id)).toBe(2);
    expect(env.director.discard()).toBeUndefined();
    expect(env.storage.retros.open()).toBeUndefined();
    // The copies went with the retro, and the closed one still holds what it kept.
    expect(env.storage.notes.count(env.storage.retros.closed(1).retros[0]!.id, 'actions')).toBe(3);
    for (let round = 0; round < 3; round += 1) {
      env.open();
      expect(env.storage.notes.list(env.state.retro.id).map((note) => [note.responsible, note.timesCarried])).toEqual([['Ana', 1], [null, 1]]);
      expect(env.director.discard()).toBeUndefined();
    }
    env.open();
    expect(env.storage.notes.count(env.state.retro.id)).toBe(2);
  });

  it('copies from the last closed retro and never from an older one', () => {
    const env = closedRetro();
    env.open();
    env.move('closing');
    const [first, second] = env.storage.notes.list(env.state.retro.id);
    env.board.review('fac', { id: first!.id, status: 'drop' });
    env.board.review('fac', { id: second!.id, status: 'keep' });
    expect(env.director.close()).toBeUndefined();
    env.open();
    expect(env.storage.notes.list(env.state.retro.id).map((note) => [note.responsible, note.timesCarried])).toEqual([[null, 2]]);
  });

  it('refuses to discard a retro that holds a note somebody wrote', () => {
    const env = closedRetro();
    env.open();
    env.storage.notes.create({ id: id(20), retroId: env.state.retro.id, region: 'well', content: textDocument('algo'), ownerKeyHash: hashOwnerKey(key(20)), x: 0, y: 0 });
    expect(env.director.discard()).toBe(REFUSAL.conflict);
    expect(env.storage.notes.count(env.state.retro.id)).toBe(3);
  });

  it('starts with no actions when the last retro kept none, and when there is no retro yet', () => {
    const empty = office();
    empty.open();
    expect(empty.storage.notes.count(empty.state.retro.id)).toBe(0);
    const env = office();
    env.open();
    env.move('closing');
    env.write('ana', 1, 'actions', 'Se descarta');
    env.board.review('fac', { id: id(1), status: 'drop' });
    expect(env.director.close()).toBeUndefined();
    env.open();
    expect(env.storage.notes.count(env.state.retro.id)).toBe(0);
  });

  it('does not copy twice into the same retro', () => {
    const env = closedRetro();
    env.open();
    expect(env.storage.notes.carryActions(env.state.retro.id)).toBe(0);
    expect(env.storage.notes.count(env.state.retro.id)).toBe(2);
  });
});

describe('a closed board is read-only', () => {
  it('refuses every message that changes a note or a vote once the retro is closed, and changes nothing', () => {
    const env = closedRetro();
    const retroId = env.storage.retros.closed(1).retros[0]!.id;
    const before = JSON.stringify(env.storage.notes.list(retroId));
    const votesBefore = JSON.stringify(env.storage.votes.list(retroId));
    const note = id(1);
    const attempts: [string, () => void][] = [
      ['create', () => env.board.create('ana', { id: id(50), key: key(50), region: 'actions', content: textDocument('tarde'), x: 10, y: 10 })],
      ['move', () => env.board.move('fac', { id: note, x: 300, y: 300 })],
      ['stack', () => env.board.move('fac', { id: note, x: 0, y: 0, onto: id(2) })],
      ['edit', () => env.board.edit('fac', { id: note, content: textDocument('editada') })],
      ['delete', () => env.board.remove('fac', { id: note })],
      ['unstack', () => env.board.unstack('fac', { id: note })],
      ['tidy', () => env.board.tidy('fac', 'actions')],
      ['spotlight', () => env.board.spotlight('fac', { id: note, ask: false })],
      ['owner', () => env.board.setOwner('fac', { id: note, owner: 'Otra persona' })],
      ['review', () => env.board.review('fac', { id: note, status: 'drop' })],
    ];
    for (const [name, attempt] of attempts) {
      const count = env.sent.filter((message) => message.type === 'noteAnswer').length;
      attempt();
      const refusals = env.sent.filter((message) => message.type === 'noteAnswer').slice(count).map((message) => message.payload);
      expect(refusals, name).toEqual([expect.objectContaining({ ok: false, reason: 'closed' })]);
    }
    expect(JSON.stringify(env.storage.notes.list(retroId))).toBe(before);
    expect(JSON.stringify(env.storage.votes.list(retroId))).toBe(votesBefore);
  });

  it('refuses the same messages for the notes of a closed retro while another retro is open', () => {
    const env = closedRetro();
    const retroId = env.storage.retros.closed(1).retros[0]!.id;
    const before = JSON.stringify(env.storage.notes.list(retroId));
    env.open();
    env.move('closing');
    for (const attempt of [
      () => env.board.move('fac', { id: id(1), x: 300, y: 300 }),
      () => env.board.edit('fac', { id: id(1), content: textDocument('editada') }),
      () => env.board.remove('fac', { id: id(1) }),
      () => env.board.setOwner('fac', { id: id(1), owner: 'Otra persona' }),
      () => env.board.review('fac', { id: id(1), status: 'drop' }),
      () => env.board.spotlight('fac', { id: id(1), ask: false }),
    ]) {
      attempt();
      expect(env.last('fac')).toMatchObject({ ok: false, reason: 'absent' });
    }
    expect(JSON.stringify(env.storage.notes.list(retroId))).toBe(before);
  });

  it('is enforced by the storage too, whoever calls it', () => {
    const env = closedRetro();
    const retroId = env.storage.retros.closed(1).retros[0]!.id;
    const before = JSON.stringify(env.storage.notes.list(retroId));
    const { notes } = env.storage;
    expect(() => notes.create({ id: id(60), retroId, region: 'actions', content: textDocument('x'), ownerKeyHash: hashOwnerKey(key(60)), x: 0, y: 0 })).toThrow();
    expect(() => notes.setContent(id(1), textDocument('x'))).toThrow();
    expect(() => notes.setResponsible(id(1), 'x')).toThrow();
    expect(() => notes.setReview(id(1), 'drop')).toThrow();
    expect(() => notes.place([{ id: id(1), x: 1, y: 1, stackId: null }])).toThrow();
    expect(() => notes.remove(id(1))).toThrow();
    expect(() => env.storage.retros.discard(retroId)).toThrow();
    expect(JSON.stringify(notes.list(retroId))).toBe(before);
  });
});

describe('the archive', () => {
  it('opens a closed retro exactly as it was closed: notes, places, stacks, images, rich text, votes and actions', () => {
    const env = office();
    env.open();
    env.move('reveal');
    const image = 'a'.repeat(64);
    const rich = {
      type: 'doc',
      content: [
        { type: 'paragraph', content: [{ type: 'text', text: 'Con ' },{ type: 'text', text: 'negrita', marks: [{ type: 'bold' }] }] },
        { type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'una viñeta' }] }] }] },
        { type: 'image', attrs: { hash: image, alt: 'Un pato' } },
      ],
    };
    env.storage.notes.create({ id: id(1), retroId: env.state.retro.id, region: 'well', content: rich as never, ownerKeyHash: hashOwnerKey(key(1)), x: 40, y: 50 });
    env.storage.notes.create({ id: id(2), retroId: env.state.retro.id, region: 'well', content: textDocument('parecida'), ownerKeyHash: hashOwnerKey(key(2)), x: 300, y: 60 });
    env.board.move('ana', { id: id(2), x: 0, y: 0, onto: id(1), key: key(2) });
    env.storage.votes.save({ id: 'vote-1', retroId: env.state.retro.id, question: '¿Seguimos?', mode: 'zones', options: ['Sí', 'No'], noteIds: [id(1)], totals: [4, 1], answered: 5, eligible: 6, createdAt: '2026-12-21T10:00:00.000Z' });
    env.move('closing');
    env.write('luis', 3, 'actions', 'Alertas', 20, 20);
    env.board.setOwner('luis', { id: id(3), owner: 'Luis', key: key(3) });
    env.board.review('fac', { id: id(3), status: 'keep' });
    const stored = env.storage.notes.list(env.state.retro.id);
    const retroId = env.state.retro.id;
    expect(env.director.close()).toBeUndefined();

    const archive = new Archive(env.storage);
    const list = archive.list();
    expect(list.total).toBe(1);
    expect(list.retros[0]).toMatchObject({ id: retroId, sprint: 1, title: 'Retro' });
    const answer = archive.board(retroId);
    expect(answer.ok).toBe(true);
    if (!answer.ok) {return;}
    const { board } = answer;
    expect(board.notes.map(({ id: noteId, region, x, y, stackId, content, owner, carried, review }) => ({ id: noteId, region, x, y, stackId, content, owner, carried, review }))).toEqual(
      stored.map((note) => ({ id: note.id, region: note.region, x: note.x, y: note.y, stackId: note.stackId, content: note.content, owner: note.responsible, carried: 0, review: note.reviewStatus })),
    );
    expect(board.notes[0]!.stackId).not.toBeNull();
    expect(board.notes[0]!.stackId).toBe(board.notes[1]!.stackId);
    expect(board.notes[2]).toMatchObject({ owner: 'Luis', review: 'keep' });
    expect(board.votes).toEqual([{ id: 'vote-1', question: '¿Seguimos?', mode: 'zones', options: ['Sí', 'No'], noteIds: [id(1)], totals: [4, 1], answered: 5, eligible: 6 }]);
    expect(board).toMatchObject({ sprint: 1, id: retroId });
  });

  it('carries nothing that links a person to a note: no key, no hash, no session', () => {
    const env = closedRetro();
    const retroId = env.storage.retros.closed(1).retros[0]!.id;
    const archive = new Archive(env.storage);
    const answer = archive.board(retroId);
    const json = JSON.stringify([answer, archive.list()]);
    for (const secret of [key(1), key(2), key(3), hashOwnerKey(key(1)), hashOwnerKey(key(2)), 'ownerKey', 'owner_key']) {expect(json, secret).not.toContain(secret);}
    expect(Object.keys((answer as { board: { notes: object[] } }).board.notes[0]!).sort()).toEqual(['carried', 'content', 'id', 'owner', 'region', 'review', 'stackId', 'x', 'y']);
  });

  it('lists the closed retros, the most recent first, and does not list the open one or a retro that was discarded', () => {
    const env = closedRetro();
    env.open();
    env.move('closing');
    for (const { id: noteId } of env.storage.notes.list(env.state.retro.id)) {env.board.review('fac', { id: noteId, status: 'drop' });}
    expect(env.director.close()).toBeUndefined();
    env.open();
    const archive = new Archive(env.storage);
    expect(archive.list().retros.map((retro) => retro.sprint)).toEqual([2, 1]);
    expect(archive.list().total).toBe(2);
    expect(archive.board(env.state.retro.id)).toEqual({ ok: false, id: env.state.retro.id, reason: 'absent' });
    expect(archive.board('0b0b0b0b-0b0b-4b0b-8b0b-0b0b0b0b0b0b')).toMatchObject({ ok: false, reason: 'absent' });
    expect(new Archive(undefined).list()).toEqual({ retros: [], total: 0 });
    expect(new Archive(undefined).board('x')).toMatchObject({ ok: false, reason: 'unavailable' });
  });
});
