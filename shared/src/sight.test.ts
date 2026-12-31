import { describe, expect, it } from 'vitest';
import { inSight } from './sight.ts';

describe('what can be seen on the floor', () => {
  it.each([
    ['the sofa', { x: 450, y: 334 }],
    ['the meeting table', { x: 760, y: 340 }],
    ['a desk', { x: 150, y: 318 }],
    ['the plant in a lower corner', { x: 30, y: 600 }],
    ['the red button', { x: 282, y: 366 }],
    ['the bar of actions', { x: 480, y: 620 }],
  ])('is not what is behind %s', (_name, at) => {
    expect(inSight(at)).toBe(false);
  });

  it.each([
    ['in front of the sofa', { x: 450, y: 380 }],
    ['far behind it', { x: 450, y: 300 }],
    ['beside the bar of actions', { x: 300, y: 620 }],
    ['over the bar of actions', { x: 480, y: 590 }],
    ['on the open floor', { x: 600, y: 250 }],
  ])('is what is %s', (_name, at) => {
    expect(inSight(at)).toBe(true);
  });
});
