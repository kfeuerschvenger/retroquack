import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { DEFAULT_LOOK } from '@retroquack/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CharacterPreview } from './CharacterPreview.tsx';
import { editorTexts } from './texts.ts';

const shown = vi.hoisted(() => ({ step: 0 }));
vi.mock('./CharacterCanvas.tsx', () => ({
  CharacterCanvas: ({ x = 0, width }: { x?: number; width: number }) => {
    shown.step = x / width;
    return null;
  },
}));
vi.mock('../ui/useMotion.ts', () => ({ useReducedSetting: () => false }));

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

/** The steps that show while the timer of a move ticks, one for each tick. */
function play(name: string, ticks: number, rate: number): number[] {
  render(<CharacterPreview look={DEFAULT_LOOK} />);
  fireEvent.click(screen.getByRole('button', { name }));
  const steps = [shown.step];
  for (let tick = 1; tick < ticks; tick += 1) {
    act(() => vi.advanceTimersByTime(Math.ceil(1000 / rate)));
    steps.push(shown.step);
  }
  return steps;
}

describe('the preview of a character', () => {
  it.each([
    [editorTexts.animations.idle, [0, 0, 0, 1, 0], 3],
    [editorTexts.animations.walk, [1, 2, 3, 4, 5, 6, 7, 8, 1], 11],
    [editorTexts.animations.sit, [2, 2], 1],
    // The wave leaves out its last frame, so that it loops with the arm up.
    [editorTexts.animations.emote, [0, 1, 2, 2, 1, 2, 2, 2, 0, 1], 5],
  ])('plays %s through its frames', (name, steps, rate) => {
    expect(play(name, steps.length, rate)).toEqual(steps);
  });

  it.each([
    [editorTexts.animations.idle, 3],
    [editorTexts.animations.walk, 11],
    [editorTexts.animations.emote, 5],
  ])('plays %s at its rate', (name, rate) => {
    const timer = vi.spyOn(globalThis, 'setInterval');
    play(name, 1, rate);
    expect(timer).toHaveBeenLastCalledWith(expect.any(Function), 1000 / rate);
    timer.mockRestore();
  });

  it.each([
    ['somebody without wings', DEFAULT_LOOK],
    ['somebody with wings', { ...DEFAULT_LOOK, wear: { ...DEFAULT_LOOK.wear, extra: { piece: 'wings', dye: 'light' } } }],
  ])('offers %s neither the run nor the flap', (_who, look) => {
    const { turn, animations: moves } = editorTexts;
    render(<CharacterPreview look={look} />);
    expect(screen.getAllByRole('button').map((button) => button.textContent)).toEqual([turn, moves.idle, moves.walk, moves.sit, moves.emote]);
  });
});
