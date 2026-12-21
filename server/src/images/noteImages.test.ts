import { imageHashes, IMAGES_PER_BOARD, textDocument, type NoteView, type Phase, type Region, type RichDocument, type ServerMessages } from '@retroquack/shared';
import { describe, expect, it } from 'vitest';
import { NoteBoard, type NoteLink } from '../NoteBoard.ts';
import { viewOf } from '../noteViews.ts';
import { openStorage } from '../storage/Storage.ts';

const hashOf = (n: number) => n.toString(16).padStart(64, '0');
const id = (n: number) => n.toString(16).padStart(24, '0');
const key = (n: number) => n.toString(16).padStart(48, '0');
const withImage = (n: number, text = 'hola'): RichDocument => ({ type: 'doc', content: [{ type: 'image', attrs: { hash: hashOf(n), alt: 'Un dibujo' } }, ...textDocument(text).content] });

/** A board where every hash from 1 to 99 is in the store, except the ones that a test removes. */
function setup(phase: Phase = 'writing') {
  const storage = openStorage(':memory:');
  const retro = storage.retros.create({ title: textDocument('Retro'), sprint: 1 }).id;
  const present = new Set(Array.from({ length: 99 }, (_unused, index) => hashOf(index + 1)));
  const sent: { to: string; type: string; payload: unknown }[] = [];
  const link: NoteLink = { sessions: () => ['ana', 'luis'], send: (to, type, payload) => void sent.push({ to, type, payload }), isFacilitator: () => false, inOpenVote: () => false };
  const board = new NoteBoard(storage, { retroId: () => retro, phase: () => phase }, link, { has: (hash) => present.has(hash) });
  const answers = () => sent.filter(({ to, type }) => to === 'ana' && type === 'noteAnswer').map(({ payload }) => payload as ServerMessages['noteAnswer']);
  const create = (n: number, region: Region, content: RichDocument, x = 0, y = 0) => board.create('ana', { id: id(n), key: key(n), region, content, x, y });
  return { storage, board, present, sent, answers, create, retro };
}

describe('the images of a note, at the board', () => {
  it('refuses a note whose image is not in the store, when it is made and when it is edited', () => {
    const { board, create, answers, storage } = setup();
    expect(create(1, 'well', withImage(100))).toBe(false);
    expect(answers()).toEqual([{ action: 'create', id: id(1), ok: false, reason: 'imageMissing' }]);
    expect(storage.notes.find(id(1))).toBeUndefined();
    expect(create(2, 'well', withImage(5))).toBe(true);
    board.edit('ana', { id: id(2), content: withImage(101), key: key(2) });
    expect(answers().at(-1)).toEqual({ action: 'edit', id: id(2), ok: false, reason: 'imageMissing' });
    expect(imageHashes(storage.notes.find(id(2))!.content)).toEqual([hashOf(5)]);
    board.edit('ana', { id: id(2), content: withImage(6, 'otra vez'), key: key(2) });
    expect(answers().at(-1)).toEqual({ action: 'edit', id: id(2), ok: true });
    expect(imageHashes(storage.notes.find(id(2))!.content)).toEqual([hashOf(6)]);
  });

  it('refuses every image when the office has no images at all', () => {
    const storage = openStorage(':memory:');
    const retro = storage.retros.create({ title: textDocument('Retro') }).id;
    const sent: unknown[] = [];
    const board = new NoteBoard(storage, { retroId: () => retro, phase: () => 'writing' }, { sessions: () => ['ana'], send: (_to, _type, payload) => void sent.push(payload), isFacilitator: () => false, inOpenVote: () => false });
    expect(board.create('ana', { id: id(1), key: key(1), region: 'well', content: withImage(1), x: 0, y: 0 })).toBe(false);
    expect(sent).toContainEqual({ action: 'create', id: id(1), ok: false, reason: 'imageMissing' });
  });

  it('holds only so many notes with an image on one board, and lets a note with its image be edited at the limit', () => {
    const { board, create, answers } = setup();
    for (let n = 1; n <= IMAGES_PER_BOARD; n += 1) {
      const region = (['well', 'badly', 'ideas'] as const)[n % 3]!;
      expect(create(n, region, withImage(n), Math.floor(n / 3) * 170, Math.floor(n / 3) * 120 % 1200), `note ${n}`).toBe(true);
    }
    expect(create(IMAGES_PER_BOARD + 1, 'well', withImage(50), 400, 900)).toBe(false);
    expect(answers().at(-1)).toMatchObject({ ok: false, reason: 'limitImages' });
    // A note without an image is not affected, and neither is one that already has its image.
    expect(create(200, 'well', textDocument('sin imagen'), 400, 1200)).toBe(true);
    board.edit('ana', { id: id(1), content: withImage(1, 'cambio'), key: key(1) });
    expect(answers().at(-1)).toEqual({ action: 'edit', id: id(1), ok: true });
  });
});

describe('what leaves the server', () => {
  const note = (content: unknown) => ({ id: id(1), retroId: 'r', region: 'well' as const, content: content as never, ownerKeyHash: 'h', stackId: null, x: 1, y: 2, responsible: null, reviewStatus: null, timesCarried: 0, createdAt: '', updatedAt: '' });

  it('never puts the image of a hidden note in what another person receives', () => {
    for (const view of [viewOf(note(withImage(7, 'secreto')), 'writing', false), viewOf(note(withImage(7, 'secreto')), undefined, false)]) {
      expect(view).toEqual({ id: id(1), region: 'well', x: 1, y: 2, hidden: true });
      expect(JSON.stringify(view)).not.toContain(hashOf(7));
      expect(JSON.stringify(view)).not.toContain('Un dibujo');
    }
  });

  it('gives the image to its author during private writing, and to everybody at the reveal', () => {
    for (const view of [viewOf(note(withImage(7)), 'writing', true) as NoteView, viewOf(note(withImage(7)), 'reveal', false) as NoteView]) {
      expect(imageHashes((view as { content: unknown }).content)).toEqual([hashOf(7)]);
    }
  });

  it('cleans a stored document again before it leaves, so an edited image node never reaches a browser', () => {
    const edited = { type: 'doc', content: [{ type: 'image', attrs: { hash: '../../etc/passwd', src: 'https://example.com/x.png' } }] };
    const view = viewOf(note(edited), 'reveal', false) as { content: unknown };
    expect(JSON.stringify(view.content)).not.toContain('passwd');
    expect(imageHashes(view.content)).toEqual([]);
  });
});

describe('which images the notes use', () => {
  it('lists the hash of every image of every retro, and forgets the ones of deleted notes', () => {
    const { storage, create, board, retro } = setup();
    create(1, 'well', withImage(1));
    create(2, 'badly', withImage(2), 300, 0);
    create(3, 'ideas', textDocument('image of a duck'), 0, 0);
    expect(storage.notes.imageHashes()).toEqual(new Set([hashOf(1), hashOf(2)]));
    board.remove('ana', { id: id(2), key: key(2) });
    expect(storage.notes.imageHashes()).toEqual(new Set([hashOf(1)]));
    // A closed retro keeps showing its images.
    storage.retros.close(retro);
    expect(storage.notes.imageHashes()).toEqual(new Set([hashOf(1)]));
  });
});
