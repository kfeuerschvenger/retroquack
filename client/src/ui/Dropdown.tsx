import { Popover } from 'radix-ui';
import { useCallback, useEffect, useRef, type ReactNode } from 'react';

/**
 * Closes when a press on the office ends. Radix waits for a click, which never comes: by touch the office cancels the events that would make one, and by mouse it stops them on the way. Pointer events arrive both ways. Closing when the press ends, and not when it starts, keeps the office still while it hears of the press, so the same tap neither walks nor uses anything.
 */
function useFloorPress(active: boolean, onPress: () => void) {
  /** The pointer that went down on the office, kept across renders. */
  const began = useRef<number | null>(null);
  useEffect(() => {
    if (!active) {return undefined;}
    const start = (event: PointerEvent) => {
      began.current = event.target instanceof HTMLCanvasElement ? event.pointerId : null;
    };
    const end = (event: PointerEvent) => {
      if (event.pointerId !== began.current) {return;}
      began.current = null;
      onPress();
    };
    const listeners = { pointerdown: start, pointerup: end, pointercancel: end } as const;
    for (const [type, listener] of Object.entries(listeners)) {document.addEventListener(type, listener as EventListener, true);}
    return () => {
      for (const [type, listener] of Object.entries(listeners)) {document.removeEventListener(type, listener as EventListener, true);}
    };
  }, [active, onPress]);
}

interface Props {
  /** The name of the button and of the panel that it opens. */
  label: string;
  /** What the button shows. */
  icon: ReactNode;
  /** The id of a text that says more about the button. */
  describedBy?: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  children: ReactNode;
}

/**
 * A button that opens a panel under itself. The focus goes into the panel, and comes back to the button when it closes: with Escape, the button or a click on nothing. Radix takes the Escape and marks it, so that nothing under the panel answers it too.
 */
export function Dropdown({ label, icon, describedBy, open, onOpenChange, children }: Readonly<Props>) {
  const trigger = useRef<HTMLButtonElement>(null);
  useFloorPress(open, useCallback(() => onOpenChange(false), [onOpenChange]));

  /** Leaves the focus where the person put it, on another control, and otherwise gives it back to the button. */
  const returnFocus = useCallback((event: Event) => {
    event.preventDefault();
    const panel = event.target as HTMLElement;
    const { activeElement } = document;
    if (activeElement === document.body || panel.contains(activeElement)) {trigger.current?.focus();}
  }, []);

  return (
    <Popover.Root open={open} onOpenChange={onOpenChange}>
      <Popover.Trigger ref={trigger} className="prefs-button" aria-label={label} aria-describedby={describedBy}>
        {icon}
      </Popover.Trigger>
      <Popover.Content className="prefs-panel" aria-label={label} align="start" sideOffset={8} collisionPadding={12} onCloseAutoFocus={returnFocus}>
        <h2 className="font-pixel text-base">{label}</h2>
        {children}
      </Popover.Content>
    </Popover.Root>
  );
}
