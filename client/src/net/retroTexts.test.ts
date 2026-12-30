import { readDocument, textDocument, type VoteView } from '@retroquack/shared';
import { describe, expect, it, vi } from 'vitest';
import { rememberLast, subtitleDocOf, titleDocOf, voteOf } from './retroTexts.ts';

describe('rememberLast', () => {
  it('reads a text once while it stays the same, and gives the same object', () => {
    const read = vi.fn((text: string) => ({ text }));
    const reader = rememberLast(read);
    const first = reader('a');
    expect(reader('a')).toBe(first);
    expect(read).toHaveBeenCalledTimes(1);
  });

  it('reads again when the text changes, also back to an earlier one', () => {
    const read = vi.fn((text: string) => text.toUpperCase());
    const reader = rememberLast(read);
    expect(['a', 'b', 'a'].map(reader)).toEqual(['A', 'B', 'A']);
    expect(read).toHaveBeenCalledTimes(3);
  });

  it('remembers that a text could not be read', () => {
    const read = vi.fn(() => null);
    const reader = rememberLast(read);
    expect([reader('{'), reader('{')]).toEqual([null, null]);
    expect(read).toHaveBeenCalledTimes(1);
  });
});

describe('the readers of the retro', () => {
  it('refuse in a title what only a note may hold', () => {
    const list = { type: 'doc', content: [{ type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'a' }] }] }] }] };
    expect(readDocument(list, 'note')).not.toBeNull();
    expect(titleDocOf(JSON.stringify(list))).toBeNull();
  });

  it('keep the title and the subtitle apart', () => {
    const [title, subtitle] = [textDocument('Retro 4'), textDocument('Sprint cuatro')];
    const read = () => [titleDocOf(JSON.stringify(title)), subtitleDocOf(JSON.stringify(subtitle))];
    const before = read();
    expect(before).toEqual([title, subtitle]);
    const after = read();
    expect(after[0]).toBe(before[0]);
    expect(after[1]).toBe(before[1]);
  });

  it('see a vote end, and give nothing for a text that is not valid', () => {
    const vote: VoteView = { id: 'v', question: 'q', mode: 'zones', options: ['a', 'b'], noteIds: [], status: 'open', answered: 0, totals: null, eligible: null, saved: true };
    expect(voteOf(JSON.stringify(vote))).toEqual(vote);
    expect(voteOf(JSON.stringify({ ...vote, status: 'ended' }))?.status).toBe('ended');
    expect([voteOf(''), voteOf('{'), titleDocOf(''), titleDocOf('{')]).toEqual([null, null, null, null]);
  });
});
