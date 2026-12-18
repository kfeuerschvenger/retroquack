import { describe, expect, it } from 'vitest';
import { clientMessages } from './protocol.ts';
import {
  clampToField, FIELD, findClearSpot, isClear, MAX_OVERLAP, NOTE_SIZE, NOTES_PER_REGION, overlapShare, stackOffset, TIDY_CELLS, tidyCell, type Placement,
} from './notes.ts';
import { notesRevealed, textDocument } from './retro.ts';

describe('note geometry', () => {
  it('keeps a whole note inside the field', () => {
    expect(clampToField({ x: -5, y: FIELD.height + 1000 })).toEqual({ x: 0, y: FIELD.height - NOTE_SIZE.height });
    expect(clampToField({ x: 10.6, y: 20.2 })).toEqual({ x: 11, y: 20 });
  });

  it('measures the share of a note that another covers', () => {
    expect(overlapShare({ x: 0, y: 0 }, { x: 0, y: 0 })).toBe(1);
    expect(overlapShare({ x: 0, y: 0 }, { x: NOTE_SIZE.width, y: 0 })).toBe(0);
    expect(overlapShare({ x: 0, y: 0 }, { x: NOTE_SIZE.width / 2, y: 0 })).toBeCloseTo(0.5);
  });

  it('leaves a note where it is when it is clear, and moves it to the nearest clear place when it is not', () => {
    expect(findClearSpot({ x: 100, y: 100 }, [])).toEqual({ x: 100, y: 100 });
    const spot = findClearSpot({ x: 100, y: 100 }, [{ x: 100, y: 100 }])!;
    expect(isClear(spot, [{ x: 100, y: 100 }])).toBe(true);
    expect(Math.hypot(spot.x - 100, spot.y - 100)).toBeLessThan(NOTE_SIZE.width);
  });

  it('finds no place in a field that is covered', () => {
    const others: Placement[] = [];
    for (let x = 0; x <= FIELD.width; x += 40) for (let y = 0; y <= FIELD.height; y += 40) others.push({ x, y });
    expect(findClearSpot({ x: 300, y: 300 }, others)).toBeNull();
    expect(MAX_OVERLAP).toBeLessThan(1);
  });

  it('has a tidy grid with a cell for every note that a region may hold, and none outside the field', () => {
    expect(TIDY_CELLS).toBeGreaterThanOrEqual(NOTES_PER_REGION);
    const last = tidyCell(TIDY_CELLS - 1);
    expect(last.x + NOTE_SIZE.width + stackOffset(99).x).toBeLessThanOrEqual(FIELD.width);
    expect(last.y + NOTE_SIZE.height + stackOffset(99).y).toBeLessThanOrEqual(FIELD.height);
  });
});

describe('note messages', () => {
  const create = { id: 'a'.repeat(24), key: 'b'.repeat(48), region: 'well', content: textDocument('Hola mundo'), x: 1, y: 2 };

  it('takes a document for a note, and refuses an empty or a long one', () => {
    expect(clientMessages.createNote.parse(create).content).toEqual(textDocument('Hola mundo'));
    expect(clientMessages.createNote.safeParse({ ...create, content: textDocument('   ') }).success).toBe(false);
    expect(clientMessages.createNote.safeParse({ ...create, content: textDocument('x'.repeat(201)) }).success).toBe(false);
    expect(clientMessages.createNote.safeParse({ ...create, content: textDocument('x'.repeat(200)) }).success).toBe(true);
    expect(clientMessages.editNote.safeParse({ id: create.id, content: 'plain text' }).success).toBe(false);
  });

  it('refuses ids and keys that are not what the browser makes, and fields that it does not know', () => {
    expect(clientMessages.createNote.safeParse({ ...create, id: 'short' }).success).toBe(false);
    expect(clientMessages.createNote.safeParse({ ...create, key: 'z'.repeat(48) }).success).toBe(false);
    expect(clientMessages.createNote.safeParse({ ...create, author: 'ana' }).success).toBe(false);
    expect(clientMessages.createNote.safeParse({ ...create, region: 'nowhere' }).success).toBe(false);
    expect(clientMessages.moveNote.safeParse({ id: create.id, x: Number.NaN, y: 0 }).success).toBe(false);
  });
});

describe('the reveal', () => {
  it('turns the notes over from the reveal on', () => {
    expect(['preparation', 'arrival', 'writing'].map((phase) => notesRevealed(phase as 'writing'))).toEqual([false, false, false]);
    expect(['reveal', 'discussion', 'closing'].map((phase) => notesRevealed(phase as 'reveal'))).toEqual([true, true, true]);
  });
});
