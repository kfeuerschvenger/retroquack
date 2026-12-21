import { useSyncExternalStore } from 'react';
import type { ObjectId, OfficeBridge } from '../bridge/officeBridge.ts';
import { es } from './es.ts';

/** Room the label needs to stay inside the window, in CSS pixels. */
const HALF_WIDTH = 200;
const HEIGHT = 48;
/** Space between the label and the glow of the object. */
const GAP = 24;

const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));

/**
 * The label over an object that opens a window. It is a real button that is always in the tab order, which is how someone without a mouse reaches the object from anywhere.
 */
export function ObjectLabel({ bridge, id }: { bridge: OfficeBridge; id: ObjectId }) {
  const { objects, highlight } = useSyncExternalStore(bridge.subscribe, bridge.getState);
  const place = objects[id];
  if (!place) return null;
  const shown = highlight?.id === id;
  const { name, action } = es.objects[id];
  return (
    <button
      type="button"
      onClick={() => bridge.emit('open', id)}
      onFocus={() => bridge.emit('focusObject', id)}
      onBlur={() => bridge.emit('focusObject', null)}
      style={{ left: clamp(place.x + place.width / 2, HALF_WIDTH, window.innerWidth - HALF_WIDTH), top: clamp(place.y - GAP, HEIGHT, window.innerHeight) }}
      className={`object-label ${shown ? 'opacity-100' : 'pointer-events-none opacity-0'}`}
    >
      <strong className="font-pixel text-base">{name}</strong>
      <span>{action}</span>
      <kbd>{es.objects[shown && highlight.by === 'pointer' ? 'pointer' : 'key']}</kbd>
    </button>
  );
}
