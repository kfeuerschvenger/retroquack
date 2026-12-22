import { describe, expect, it } from 'vitest';
import { FEEDBACK_NAME_MAX, FEEDBACK_TEXT_MAX, feedbackSchema, tidyOpinion } from './feedback.ts';

describe('tidyOpinion', () => {
  it('keeps the line breaks, and collapses the rest of the whitespace', () => {
    expect(tidyOpinion('  Hola   mundo \r\n\r\n\r\n\r\nAdiós\t\u0007 fin  ')).toBe('Hola mundo\n\nAdiós fin');
  });

  it('keeps the joiner of an emoji', () => {
    expect(tidyOpinion('\u{1F468}\u200D\u{1F469}')).toBe('\u{1F468}\u200D\u{1F469}');
  });
});

describe('feedbackSchema', () => {
  it('accepts an opinion with a name, and one without', () => {
    expect(feedbackSchema.parse({ text: 'Me gusta el pato.', name: ' Ana  ' })).toEqual({ text: 'Me gusta el pato.', name: 'Ana' });
    expect(feedbackSchema.parse({ text: 'Me gusta el pato.', name: '' }).name).toBe('');
  });

  it('refuses an opinion that has nothing to read', () => {
    for (const text of ['', '   \n  ', '\u200B\u200B', '\u2800\u3164']) {expect(feedbackSchema.safeParse({ text, name: '' }).success).toBe(false);}
  });

  it('refuses a text or a name that is too long, counted after tidying', () => {
    expect(feedbackSchema.safeParse({ text: 'a'.repeat(FEEDBACK_TEXT_MAX), name: '' }).success).toBe(true);
    expect(feedbackSchema.safeParse({ text: 'a'.repeat(FEEDBACK_TEXT_MAX + 1), name: '' }).success).toBe(false);
    expect(feedbackSchema.safeParse({ text: 'Hola', name: 'a'.repeat(FEEDBACK_NAME_MAX) }).success).toBe(true);
    expect(feedbackSchema.safeParse({ text: 'Hola', name: 'a'.repeat(FEEDBACK_NAME_MAX + 1) }).success).toBe(false);
  });

  it('refuses a name that is only invisible characters, and a field that it does not know', () => {
    expect(feedbackSchema.safeParse({ text: 'Hola', name: '\u3164' }).success).toBe(false);
    expect(feedbackSchema.safeParse({ text: 'Hola', name: '', session: 'x' }).success).toBe(false);
  });
});
