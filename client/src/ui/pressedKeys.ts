/** A browser shows a button as pressed for a click and for the space bar, and not for Enter. */
const ATTRIBUTE = 'data-pressed';
const KEYS = new Set(['Enter', ' ']);

/** Marks the button that a key holds down, so that the style sheet sinks it as it does under the pointer. It returns how to stop. */
export function watchPressedKeys(target: Document): () => void {
  let held: Element | null = null;
  const release = () => {
    held?.removeAttribute(ATTRIBUTE);
    held = null;
  };
  const press = (event: KeyboardEvent) => {
    if (!KEYS.has(event.key) || !(event.target instanceof HTMLButtonElement)) {return;}
    release();
    held = event.target;
    held.setAttribute(ATTRIBUTE, '');
  };
  // The key may come up over something else, once what the button did has moved the focus.
  const listeners = { keydown: press, keyup: release, blur: release } as const;
  for (const [type, listener] of Object.entries(listeners)) {target.addEventListener(type, listener as EventListener, true);}
  return () => {
    release();
    for (const [type, listener] of Object.entries(listeners)) {target.removeEventListener(type, listener as EventListener, true);}
  };
}
