import { CATALOGUE, CATEGORIES, DEFAULT_LOOK, lookSchema, MATERIALS } from '@retroquack/shared';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { recallEntry, rememberEntry } from '../net/remembered.ts';
import { EntryError } from '../net/session.ts';
import { es } from '../ui/es.ts';
import { dyePiece, wearHead, wearPiece } from './changes.ts';
import { EntryScreen } from './EntryScreen.tsx';
import { COLOUR_NAMES, editorTexts, PIECE_NAMES } from './texts.ts';

// The test browser cannot draw, and the drawing has its own tests.
vi.mock('./CharacterCanvas.tsx', () => ({ CharacterCanvas: () => null }));
vi.stubGlobal(
  'ResizeObserver',
  class {
    observe() {}
    unobserve() {}
    disconnect() {}
  },
);
beforeEach(() => localStorage.clear());
afterEach(cleanup);

describe('texts', () => {
  it('names every piece and every colour, and nothing else', () => {
    for (const category of CATEGORIES) {expect(Object.keys(PIECE_NAMES[category]).sort(), category).toEqual(Object.keys(CATALOGUE.pieces[category]).sort());}
    const colours = new Set(MATERIALS.flatMap((material) => Object.keys(CATALOGUE.palettes[material])));
    expect(Object.keys(COLOUR_NAMES).sort()).toEqual([...colours].sort());
  });
});

describe('changing clothes', () => {
  it('gives every piece a valid colour', () => {
    for (const category of CATEGORIES) {
      for (const piece of Object.keys(CATALOGUE.pieces[category])) {
        expect(lookSchema.safeParse(wearPiece(DEFAULT_LOOK, category, piece)).error, `${category} ${piece}`).toBeUndefined();
      }
    }
  });

  it('keeps the colour when the new piece has it', () => {
    expect(wearPiece(DEFAULT_LOOK, 'top', 'polo').wear.top).toEqual({ piece: 'polo', dye: 'teal' });
    expect(wearPiece(DEFAULT_LOOK, 'beard', 'basic').wear.beard).toEqual({ piece: 'basic', dye: 'chestnut' });
  });

  it('gives an orc its green skin, unless another one was chosen', () => {
    const orc = wearPiece(DEFAULT_LOOK, 'head', 'orc');
    expect(orc.skin).toBe('green');
    expect(wearPiece(orc, 'head', 'human').skin).toBe('light');
    expect(wearPiece({ ...DEFAULT_LOOK, skin: 'brown' }, 'head', 'orc').skin).toBe('brown');
  });

  it('shows the ears of a rabbit, and gives the hair back to the next person', () => {
    const { hair, eyebrows } = DEFAULT_LOOK.wear;
    const rabbit = wearHead(DEFAULT_LOOK, 'rabbit', {});
    expect(rabbit.wear.hair).toBeUndefined();
    expect(wearHead(rabbit, 'human', { hair, eyebrows })).toEqual(DEFAULT_LOOK);
    const hairy = wearPiece(rabbit, 'hair', hair!.piece);
    expect(wearHead(hairy, 'wolf', {}).wear.hair).toEqual(hairy.wear.hair);
  });

  it('dyes hair and eyebrows together while they match', () => {
    const red = dyePiece(DEFAULT_LOOK, 'hair', 'red');
    expect(red.wear.eyebrows?.dye).toBe('red');
    const mixed = dyePiece({ ...red, wear: { ...red.wear, eyebrows: { piece: 'thin', dye: 'black' } } }, 'hair', 'blue');
    expect(mixed.wear.eyebrows?.dye).toBe('black');
  });
});

describe('the remembered entry', () => {
  it('comes back as it was', () => {
    const entry = { key: 'patito', character: { name: 'Ana', look: wearPiece(DEFAULT_LOOK, 'hat', 'wizard') } };
    rememberEntry(entry);
    expect(recallEntry()).toEqual(entry);
  });

  it('keeps the key and the name when the character is no longer possible', () => {
    localStorage.setItem('retroquack.entry', JSON.stringify({ key: 'patito', character: { name: 'Ana', look: { body: 'cube' } } }));
    expect(recallEntry()).toEqual({ key: 'patito', character: { name: 'Ana', look: DEFAULT_LOOK } });
  });

  it('starts empty when what is stored makes no sense', () => {
    localStorage.setItem('retroquack.entry', '{');
    expect(recallEntry().key).toBe('');
  });
});

describe('EntryScreen', () => {
  const blank = { key: '', character: { name: '', look: DEFAULT_LOOK } };
  const alert = () => screen.getByRole('alert').textContent;

  it('asks for what is missing before it calls the server', async () => {
    const onEnter = vi.fn();
    render(<EntryScreen initial={blank} problem={null} onEnter={onEnter} />);
    await userEvent.click(screen.getByRole('button', { name: es.entry.enter }));
    expect(alert()).toBe(es.entry.problems.noName);
    await userEvent.type(screen.getByLabelText(es.entry.name), 'Ana{Enter}');
    expect(alert()).toBe(es.entry.problems.noKey);
    expect(onEnter).not.toHaveBeenCalled();
  });

  it('explains a wrong key and lets the person try again', async () => {
    const onEnter = vi.fn().mockRejectedValue(new EntryError('wrongKey'));
    render(<EntryScreen initial={blank} problem={null} onEnter={onEnter} />);
    await userEvent.type(screen.getByLabelText(es.entry.name), '  Ana ');
    await userEvent.type(screen.getByLabelText(es.entry.key), 'ganso{Enter}');
    expect(alert()).toBe(es.entry.problems.wrongKey);
    expect(onEnter).toHaveBeenCalledWith({ key: 'ganso', character: { name: 'Ana', look: DEFAULT_LOOK } });
    expect(screen.getByRole('button', { name: es.entry.enter })).toBeTruthy();
  });

  it('enters with one key press on a second visit', async () => {
    const onEnter = vi.fn().mockResolvedValue(undefined);
    render(<EntryScreen initial={{ key: 'patito', character: { name: 'Ana', look: DEFAULT_LOOK } }} problem={null} onEnter={onEnter} />);
    screen.getByRole('button', { name: es.entry.enter }).focus();
    await userEvent.keyboard('{Enter}');
    expect(onEnter).toHaveBeenCalledOnce();
  });

  it('chooses clothes with the keyboard alone', async () => {
    const onEnter = vi.fn().mockResolvedValue(undefined);
    render(<EntryScreen initial={{ key: 'patito', character: { name: 'Ana', look: DEFAULT_LOOK } }} problem={null} onEnter={onEnter} />);
    screen.getByRole('tab', { name: 'Cuerpo' }).focus();
    await userEvent.keyboard('{ArrowDown}{ArrowDown}{Tab}');
    expect(screen.getByRole('tab', { name: 'Pelo' }).getAttribute('aria-selected')).toBe('true');
    const none = screen.getByRole('radio', { name: editorTexts.none });
    none.focus();
    await userEvent.keyboard(' ');
    await userEvent.type(screen.getByLabelText(es.entry.name), '{Enter}');
    expect(onEnter.mock.calls[0][0].character.look.wear.hair).toBeUndefined();
  });
});
