import { useLayoutEffect, useRef } from 'react';
import { countdownRect } from './countdownRect.ts';
import { es } from './es.ts';

/** The room between the clock and the label that stands next to it, in CSS pixels. */
const GAP = 8;
/** The label is not drawn until it has a place, and stays so without one. */
const UNPLACED = { visibility: 'hidden' } as const;

/** Where the label starts: over the visible clock, else over the button that was pressed, else nowhere. */
function anchorRect(): DOMRect | null {
  const clock = countdownRect();
  if (clock) {return clock;}
  const pressed = document.activeElement;
  return pressed?.hasAttribute('data-add-time') ? pressed.getBoundingClientRect() : null;
}

/** A green "+2 min" that rises from the clock and fades, or stands beside it when movement is reduced. It is only for the eyes. */
export function TimeAdded({ minutes }: Readonly<{ minutes: number }>) {
  const label = useRef<HTMLSpanElement>(null);
  // Placed before the first paint. The position is written to the element, since it comes from the layout and nothing else depends on it.
  useLayoutEffect(() => {
    const rect = anchorRect();
    if (rect && label.current) {Object.assign(label.current.style, { left: `${rect.x + rect.width + GAP}px`, top: `${rect.y}px`, visibility: 'visible' });}
  }, []);
  return (
    <span ref={label} aria-hidden className="time-added" style={UNPLACED}>
      {es.retro.timerDialog.add(minutes)}
    </span>
  );
}
