import type { CabinetHighlight, ScreenRect } from '../bridge/officeBridge.ts';
import { es } from './es.ts';

/** Room the label needs to stay inside the window, in CSS pixels. */
const HALF_WIDTH = 150;
const HEIGHT = 48;

const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));

interface Props {
  cabinet: ScreenRect;
  highlight: CabinetHighlight;
  onOpen: () => void;
  onFocusChange: (focused: boolean) => void;
}

/**
 * The label over the filing cabinet. It is a real button that is always in the tab order, which is how someone without a mouse reaches the cabinet from anywhere.
 */
export function CabinetLabel({ cabinet, highlight, onOpen, onFocusChange }: Props) {
  return (
    <button
      type="button"
      onClick={onOpen}
      onFocus={() => onFocusChange(true)}
      onBlur={() => onFocusChange(false)}
      style={{ left: clamp(cabinet.x + cabinet.width / 2, HALF_WIDTH, window.innerWidth - HALF_WIDTH), top: Math.max(cabinet.y - 8, HEIGHT) }}
      className={`object-label ${highlight ? 'opacity-100' : 'pointer-events-none opacity-0'}`}
    >
      <strong className="font-pixel text-base">{es.cabinet.name}</strong>
      <span>{es.cabinet.action}</span>
      <kbd>{highlight === 'pointer' ? es.cabinet.pointer : es.cabinet.key}</kbd>
    </button>
  );
}
