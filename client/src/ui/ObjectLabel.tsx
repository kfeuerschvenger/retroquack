import { useCallback, useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import type { OfficeBridge } from '../bridge/officeBridge.ts';
import { declarationOf, triggerObject, type ObjectId } from '../objects/registry.ts';
import { es } from './es.ts';

/** Room the label needs to stay inside the window, in CSS pixels. */
const HALF_WIDTH = 200;
const HEIGHT = 48;
/** Space between the label and the glow of the object. */
const GAP = 24;

const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));

/** The classes that show or hide the label and, in aim mode, let a click through it. */
const visibility = (shown: boolean, aiming: boolean) => `${shown ? 'opacity-100' : 'pointer-events-none opacity-0'} ${aiming ? 'pointer-events-none' : ''}`;

/** The name on a label. `detail` tells objects of one name apart and is only said aloud, after a space that keeps it a word of its own. */
function LabelName({ name, detail }: Readonly<{ name: string; detail?: string }>) {
  return (
    <strong className="font-pixel text-base">
      {name}
      {detail && ' '}
      {detail && <span className="sr-only">{detail}</span>}
    </strong>
  );
}

/**
 * The label over an object that opens a window. It is a real button that is always in the tab order, which is how someone without a mouse reaches the object from anywhere.
 *
 * The object moves on screen with the camera, which is every frame while a person walks. The button follows it through its own style, outside React, and only while it can be seen: an invisible label cannot be pointed at, and it is put in place before it shows or takes the focus.
 */
export function ObjectLabel({ bridge, id, locked = false, refusal = null, action }: Readonly<{ bridge: OfficeBridge; id: ObjectId; locked?: boolean; refusal?: string | null; action?: string }>) {
  const present = useSyncExternalStore(bridge.subscribe, () => bridge.getState().objects[id] !== undefined);
  const mode = useSyncExternalStore(bridge.subscribe, () => {
    const { highlight } = bridge.getState();
    return highlight?.id === id ? highlight.by : 'off';
  });
  const shown = mode !== 'off';
  // In aim mode a click goes through the label to the floor under it.
  const aiming = useSyncExternalStore(bridge.subscribe, () => bridge.getState().aim !== null);
  const button = useRef<HTMLButtonElement>(null);

  const follow = useCallback(() => {
    const place = bridge.getState().objects[id];
    const element = button.current;
    if (!place || !element) {return;}
    const left = clamp(place.x + place.width / 2, HALF_WIDTH, window.innerWidth - HALF_WIDTH);
    const top = clamp(place.y - GAP, HEIGHT, window.innerHeight);
    element.style.transform = `translate(${left}px, ${top}px)`;
  }, [bridge, id]);

  useLayoutEffect(() => {
    follow();
    return shown ? bridge.subscribeLayout(follow) : undefined;
  }, [bridge, follow, shown, present]);

  if (!present) {return null;}
  const { label, answersRefusal } = declarationOf(id);
  const { name, action: usual, restricted, detail } = label;
  // Why using it would do nothing, which takes the place of what it does.
  const reason = locked ? restricted : refusal;
  const blocked = locked || refusal !== null;
  return (
    <button
      ref={button}
      type="button"
      aria-disabled={blocked || undefined}
      onClick={() => {
        if (!blocked || answersRefusal) {triggerObject(bridge, id);}
      }}
      onFocus={() => {
        follow();
        bridge.emit('focusObject', id);
      }}
      onBlur={() => bridge.emit('focusObject', null)}
      style={{ left: 0, top: 0 }}
      className={`object-label ${visibility(shown, aiming)}`}
    >
      <LabelName name={name} detail={detail} />
      <span>{reason ?? action ?? usual}</span>
      {!blocked && <kbd>{es.objects[mode === 'pointer' ? 'pointer' : 'key']}</kbd>}
    </button>
  );
}
