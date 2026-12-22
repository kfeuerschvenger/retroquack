import { DEFAULT_LOOK } from '@retroquack/shared';
import { cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Area } from '../office/paint.ts';
import { paintCharacter } from '../office/paint.ts';
import { CharacterCanvas } from './CharacterCanvas.tsx';

vi.mock('../office/paint.ts', () => ({ paintCharacter: vi.fn() }));

const paint = vi.mocked(paintCharacter);
const WIDTH = 32;
const HEIGHT = 48;
const AREA_A: Area = { x: 0, y: 0, width: WIDTH, height: HEIGHT };
const AREA_B: Area = { x: 64, y: 0, width: WIDTH, height: HEIGHT };
const OFFSET_X = 4;
const OFFSET_Y = 6;

const pen = { clearRect: vi.fn(), drawImage: vi.fn() };

/** A drawing that a test can tell from another one. */
const picture = () => document.createElement('canvas');

/** A promise that the test settles by hand, so that a drawing can arrive after the next one was asked for. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

beforeEach(() => {
  paint.mockReset();
  pen.clearRect.mockReset();
  pen.drawImage.mockReset();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(pen as unknown as CanvasRenderingContext2D);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('the drawing of a character', () => {
  it('paints the look into a canvas of the given size, pixelated, and draws it at the corner that was asked for', async () => {
    const image = picture();
    paint.mockResolvedValue(image);
    const { container } = render(<CharacterCanvas look={DEFAULT_LOOK} area={AREA_A} x={OFFSET_X} y={OFFSET_Y} width={WIDTH} height={HEIGHT} className="duck" />);
    const canvas = container.querySelector('canvas')!;
    expect(canvas).toMatchObject({ width: WIDTH, height: HEIGHT });
    expect(canvas.className).toBe('duck');
    expect(canvas.style.imageRendering).toBe('pixelated');
    await waitFor(() => expect(pen.drawImage).toHaveBeenCalledWith(image, -OFFSET_X, -OFFSET_Y));
    expect(pen.clearRect).toHaveBeenCalledWith(0, 0, WIDTH, HEIGHT);
    expect(paint).toHaveBeenCalledWith(DEFAULT_LOOK, AREA_A);
  });

  it('draws from the origin of the area when no corner is given', async () => {
    const image = picture();
    paint.mockResolvedValue(image);
    render(<CharacterCanvas look={DEFAULT_LOOK} area={AREA_A} width={WIDTH} height={HEIGHT} />);
    await waitFor(() => expect(pen.drawImage).toHaveBeenCalledWith(image, -0, -0));
  });

  it('keeps the old drawing until the new one is ready, and never draws one of another area', async () => {
    const first = picture();
    const next = deferred<HTMLCanvasElement>();
    paint.mockResolvedValueOnce(first).mockReturnValueOnce(next.promise);
    const { rerender } = render(<CharacterCanvas look={DEFAULT_LOOK} area={AREA_A} width={WIDTH} height={HEIGHT} />);
    await waitFor(() => expect(pen.drawImage).toHaveBeenCalledTimes(1));
    rerender(<CharacterCanvas look={DEFAULT_LOOK} area={AREA_B} width={WIDTH} height={HEIGHT} />);
    expect(pen.drawImage).toHaveBeenCalledTimes(1);
    expect(pen.clearRect).toHaveBeenCalledTimes(1);
    const second = picture();
    next.resolve(second);
    await waitFor(() => expect(pen.drawImage).toHaveBeenLastCalledWith(second, -0, -0));
  });

  it('ignores a drawing that arrives after the look changed again', async () => {
    const stale = deferred<HTMLCanvasElement>();
    const fresh = picture();
    paint.mockReturnValueOnce(stale.promise).mockResolvedValueOnce(fresh);
    const { rerender } = render(<CharacterCanvas look={DEFAULT_LOOK} area={AREA_A} width={WIDTH} height={HEIGHT} />);
    rerender(<CharacterCanvas look={{ ...DEFAULT_LOOK }} area={AREA_A} width={WIDTH} height={HEIGHT} />);
    await waitFor(() => expect(pen.drawImage).toHaveBeenCalledWith(fresh, -0, -0));
    stale.resolve(picture());
    await Promise.resolve();
    expect(pen.drawImage).toHaveBeenCalledOnce();
  });

  it('leaves the canvas as it was when a sheet does not download', async () => {
    paint.mockRejectedValue(new Error('offline'));
    render(<CharacterCanvas look={DEFAULT_LOOK} area={AREA_A} width={WIDTH} height={HEIGHT} />);
    await waitFor(() => expect(paint).toHaveBeenCalledOnce());
    await Promise.resolve();
    expect(pen.drawImage).not.toHaveBeenCalled();
  });

  it('draws nothing when the browser gives no context', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    paint.mockResolvedValue(picture());
    render(<CharacterCanvas look={DEFAULT_LOOK} area={AREA_A} width={WIDTH} height={HEIGHT} />);
    await waitFor(() => expect(paint).toHaveBeenCalledOnce());
    await Promise.resolve();
    expect(pen.drawImage).not.toHaveBeenCalled();
  });
});
