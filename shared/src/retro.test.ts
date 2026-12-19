import { describe, expect, it } from 'vitest';
import { clientMessages } from './protocol.ts';
import { documentText, isPhase, isRegion, neighbourPhase, PHASES, phaseSchema, regionAccess, regionSchema, REGIONS, textDocument, type Phase } from './retro.ts';

describe('retro documents', () => {
  it('builds a minimal Tiptap document from plain text and reads it back', () => {
    const document = textDocument('Retro del estanque');
    expect(document).toEqual({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Retro del estanque' }] }] });
    expect(documentText(document)).toBe('Retro del estanque');
  });

  it('writes an empty text as an empty paragraph, and reads anything else as empty', () => {
    expect(textDocument('')).toEqual({ type: 'doc', content: [{ type: 'paragraph' }] });
    expect(documentText(textDocument(''))).toBe('');
    expect(documentText(null)).toBe('');
    expect(documentText('text')).toBe('');
  });

  it('joins paragraphs and marked text of a richer document', () => {
    const rich = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Uno', marks: [{ type: 'bold' }] }] }, { type: 'paragraph', content: [{ type: 'text', text: 'dos' }] }] };
    expect(documentText(rich)).toBe('Uno dos');
  });
});

describe('board regions', () => {
  it('opens the first three regions to writing, and the actions region once the group discusses', () => {
    const open = (phase: Phase) => REGIONS.filter((region) => regionAccess(phase, region) === 'open');
    expect(open('waiting')).toEqual([]);
    expect(open('writing')).toEqual(['well', 'badly', 'ideas']);
    expect(open('reveal')).toEqual([]);
    expect(open('discussion')).toEqual(['actions']);
    expect(open('closing')).toEqual(['actions']);
  });

  it('lets the ideas region lead the discussion without taking notes', () => {
    expect(regionAccess('discussion', 'ideas')).toBe('leading');
    expect(regionAccess('writing', 'ideas')).toBe('open');
    expect(regionAccess('reveal', 'ideas')).toBe('closed');
  });

  it('knows its regions and refuses any other', () => {
    expect(isRegion('badly')).toBe(true);
    expect(isRegion('elsewhere')).toBe(false);
    expect(regionSchema.safeParse('actions').success).toBe(true);
    expect(regionSchema.safeParse('').success).toBe(false);
  });
});

describe('retro inputs', () => {
  it('refuses an empty or long title, and lets a subtitle be empty within its limit', () => {
    const { createRetro } = clientMessages;
    expect(createRetro.safeParse({ title: textDocument('   ') }).success).toBe(false);
    expect(createRetro.safeParse({ title: textDocument('x'.repeat(81)) }).success).toBe(false);
    expect(createRetro.safeParse({ title: textDocument('x'.repeat(80)) }).success).toBe(true);
    expect(createRetro.safeParse({ title: textDocument('a'), subtitle: textDocument('') }).success).toBe(true);
    expect(createRetro.safeParse({ title: textDocument('a'), subtitle: textDocument('x'.repeat(121)) }).success).toBe(false);
    expect(createRetro.safeParse({ title: 'a' }).success).toBe(false);
  });

  it('bounds the sprint and the durations of the timer', () => {
    const { createRetro, startTimer, addTime, moveRetro } = clientMessages;
    const title = textDocument('a');
    expect(createRetro.safeParse({ title, sprint: 0 }).success).toBe(false);
    expect(createRetro.safeParse({ title, sprint: 1000 }).success).toBe(false);
    expect(createRetro.safeParse({ title, sprint: 4.5 }).success).toBe(false);
    expect(createRetro.safeParse({ title, sprint: 12, subtitle: textDocument('') }).success).toBe(true);
    expect([0, 1, 120, 121, 1.5].map((minutes) => startTimer.safeParse({ minutes }).success)).toEqual([false, true, true, false, false]);
    expect([0, 1, 30, 31].map((minutes) => addTime.safeParse({ minutes }).success)).toEqual([false, true, true, false]);
    expect(moveRetro.safeParse({ from: 'nowhere', direction: 'next' }).success).toBe(false);
    expect(moveRetro.safeParse({ from: 'writing', direction: 'sideways' }).success).toBe(false);
  });

  it('finds the neighbours of a phase, and nothing past either end', () => {
    expect(neighbourPhase('waiting', 'next')).toBe('writing');
    expect(neighbourPhase('writing', 'back')).toBe('waiting');
    expect(neighbourPhase('waiting', 'back')).toBeUndefined();
    expect(neighbourPhase('closing', 'next')).toBeUndefined();
  });

  it('has five phases, and refuses the two that no longer exist', () => {
    expect([...PHASES]).toEqual(['waiting', 'writing', 'reveal', 'discussion', 'closing']);
    expect(['preparation', 'arrival'].map(isPhase)).toEqual([false, false]);
    expect(phaseSchema.safeParse('arrival').success).toBe(false);
  });

  it('discards with an empty request only', () => {
    expect(clientMessages.discardRetro.safeParse({}).success).toBe(true);
    expect(clientMessages.discardRetro.safeParse({ id: 'x' }).success).toBe(false);
  });

  it('edits a title, a subtitle that may be taken away, and a sprint within bounds', () => {
    const { editRetro } = clientMessages;
    const title = textDocument('a');
    expect(editRetro.safeParse({ title, subtitle: null, sprint: 3 }).success).toBe(true);
    expect(editRetro.safeParse({ title, subtitle: textDocument('b'), sprint: 3 }).success).toBe(true);
    expect(editRetro.safeParse({ title: textDocument('  '), subtitle: null, sprint: 3 }).success).toBe(false);
    expect(editRetro.safeParse({ title, subtitle: null, sprint: 0 }).success).toBe(false);
    expect(editRetro.safeParse({ title, subtitle: null }).success).toBe(false);
  });
});
