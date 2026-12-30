import { COFFEE_MAX_CUPS } from '@retroquack/shared';
import { describe, expect, it } from 'vitest';
import { stanceOf, type Posture } from './stance.ts';

const ON_FOOT: Posture = { cups: 0, seated: false, floating: false, moving: true };
const EVERY_CUP = Array.from({ length: COFFEE_MAX_CUPS + 1 }, (_, cups) => cups);

describe('the stance of a person', () => {
  it.each([
    [0, 'walk'],
    [1, 'walk'],
    [2, 'run'],
    [3, 'run'],
  ] as const)('on foot with %i cups, moving, is %s', (cups, stance) => {
    expect(stanceOf({ ...ON_FOOT, cups })).toBe(stance);
  });

  it.each(EVERY_CUP)('is still on foot and in low gravity when not moving, with %i cups', (cups) => {
    expect(stanceOf({ ...ON_FOOT, cups, moving: false })).toBe('idle');
    expect(stanceOf({ ...ON_FOOT, cups, moving: false, floating: true })).toBe('idle');
  });

  it.each(EVERY_CUP)('runs when moving while floating, with %i cups', (cups) => {
    expect(stanceOf({ ...ON_FOOT, cups, floating: true })).toBe('run');
  });

  it.each(EVERY_CUP)('stays seated on the chair whatever else happens, with %i cups', (cups) => {
    for (const floating of [false, true]) {
      for (const moving of [false, true]) {expect(stanceOf({ cups, seated: true, floating, moving })).toBe('sit');}
    }
  });
});
