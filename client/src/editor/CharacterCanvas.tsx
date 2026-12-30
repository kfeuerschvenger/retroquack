import type { Look } from '@retroquack/shared';
import { useEffect, useRef, useState } from 'react';
import type { Area } from '../office/area.ts';
import { paintCharacter } from '../office/paint.ts';

interface Props {
  look: Look;
  /** The part of the sheet to paint. It must keep its identity between renders. */
  area: Area;
  /** The corner of what is shown, inside the area. */
  x?: number;
  y?: number;
  width: number;
  height: number;
  className?: string;
}

/** Draws a part of a character. The old drawing stays until the new one is ready, so nothing blinks. */
export function CharacterCanvas({ look, area, x = 0, y = 0, width, height, className }: Readonly<Props>) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [painted, setPainted] = useState<{ area: Area; image: HTMLCanvasElement } | null>(null);

  useEffect(() => {
    let current = true;
    paintCharacter(look, area).then(
      (image) => current && setPainted({ area, image }),
      // A sheet did not download. The drawing stays as it was, and the next change tries again.
      () => {},
    );
    return () => {
      current = false;
    };
  }, [look, area]);

  useEffect(() => {
    // A drawing of another area has other frames, so it would show the wrong pose.
    if (painted?.area !== area) {return;}
    const pen = canvas.current?.getContext('2d');
    if (!pen) {return;}
    pen.clearRect(0, 0, width, height);
    pen.drawImage(painted.image, -x, -y);
  }, [painted, area, x, y, width, height]);

  return <canvas ref={canvas} width={width} height={height} aria-hidden className={className} style={{ imageRendering: 'pixelated' }} />;
}
