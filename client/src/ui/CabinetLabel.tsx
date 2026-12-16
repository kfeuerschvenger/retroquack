import { useSyncExternalStore } from 'react';
import type { OfficeBridge } from '../bridge/officeBridge.ts';
import { es } from './es.ts';

/** Room the label needs to stay inside the window, in CSS pixels. */
const HALF_WIDTH = 150;
const HEIGHT = 48;
/** Space between the label and the glow of the cabinet. */
const GAP = 24;

const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));

/**
 * The label over the filing cabinet. It is a real button that is always in the tab order, which is how someone without a mouse reaches the cabinet from anywhere.
 */
export function CabinetLabel({ bridge }: { bridge: OfficeBridge }) {
  const { cabinet, cabinetHighlight } = useSyncExternalStore(bridge.subscribe, bridge.getState);
  if (!cabinet) return null;
  return (
    <button
      type="button"
      onClick={() => bridge.emit('openCabinet')}
      onFocus={() => bridge.emit('cabinetFocus', true)}
      onBlur={() => bridge.emit('cabinetFocus', false)}
      style={{ left: clamp(cabinet.x + cabinet.width / 2, HALF_WIDTH, window.innerWidth - HALF_WIDTH), top: clamp(cabinet.y - GAP, HEIGHT, window.innerHeight) }}
      className={`object-label ${cabinetHighlight ? 'opacity-100' : 'pointer-events-none opacity-0'}`}
    >
      <strong className="font-pixel text-base">{es.cabinet.name}</strong>
      <span>{es.cabinet.action}</span>
      <kbd>{cabinetHighlight === 'pointer' ? es.cabinet.pointer : es.cabinet.key}</kbd>
    </button>
  );
}
