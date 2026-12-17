import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CHANGELOG, changelogSchema, compareVersions, hasUnseen } from './changelog.ts';

const root = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')) as { version: string };

describe('the changelog', () => {
  it('has an entry for the version in the root package.json, as its newest one', () => {
    expect(CHANGELOG[0]?.version).toBe(root.version);
  });

  it('starts with the visual proof', () => {
    expect(CHANGELOG.at(-1)?.version).toBe('0.1.0');
  });

  it('refuses versions out of order or repeated', () => {
    const entry = (version: string) => ({ version, date: '2026-12-17', items: ['Algo nuevo.'] });
    expect(changelogSchema.safeParse([entry('0.1.0'), entry('0.2.0')]).success).toBe(false);
    expect(changelogSchema.safeParse([entry('0.2.0'), entry('0.2.0')]).success).toBe(false);
    expect(changelogSchema.safeParse([entry('0.2.0'), entry('0.1.0')]).success).toBe(true);
  });

  it('refuses a malformed version, an invalid date and an empty list', () => {
    expect(changelogSchema.safeParse([{ version: '0.2', date: '2026-12-17', items: ['a'] }]).success).toBe(false);
    expect(changelogSchema.safeParse([{ version: '0.2.0', date: '17/12/2026', items: ['a'] }]).success).toBe(false);
    expect(changelogSchema.safeParse([{ version: '0.2.0', date: '2026-12-17', items: [] }]).success).toBe(false);
  });
});

describe('compareVersions', () => {
  it('compares numbers, not text', () => {
    expect(compareVersions('0.10.0', '0.9.0')).toBeGreaterThan(0);
    expect(compareVersions('1.0.0', '0.99.99')).toBeGreaterThan(0);
    expect(compareVersions('0.2.0', '0.2.0')).toBe(0);
    expect(compareVersions('0.1.0', '0.2.0')).toBeLessThan(0);
  });
});

describe('hasUnseen', () => {
  it('is true for a browser that has seen nothing, or something unreadable', () => {
    expect(hasUnseen(CHANGELOG, null)).toBe(true);
    expect(hasUnseen(CHANGELOG, 'nonsense')).toBe(true);
  });

  it('is true while the newest version is newer than the one shown, and false after', () => {
    expect(hasUnseen(CHANGELOG, '0.1.0')).toBe(true);
    expect(hasUnseen(CHANGELOG, CHANGELOG[0]!.version)).toBe(false);
    expect(hasUnseen(CHANGELOG, '9.0.0')).toBe(false);
  });
});
