import { AnimatePresence, motion } from 'motion/react';
import { Dialog } from 'radix-ui';
import { useCallback, useRef, type ReactNode } from 'react';
import type { ScreenRect } from '../bridge/officeBridge.ts';
import { useReducedSetting } from './useMotion.ts';
import { COVER, FADE, FLIGHT, flightOrigin } from './windowMotion.ts';

const MARGIN = 48;
/** The width of the stand-in opening that a window flies from when its object is not on screen, in CSS pixels. */
const CENTRE_WIDTH = 60;

interface Props {
  open: boolean;
  /** Where the object that holds the window is on screen. */
  from: ScreenRect | undefined;
  maxWidth: number;
  /** Room kept above the window for tabs and buttons, which moves its centre down by half of it. */
  topSpace: number;
  /** What a screen reader says after the title. */
  description: string;
  /** Adds a cover that swings open, like the one of a folder. */
  cover?: boolean;
  onClose: () => void;
  /** Runs when the window is back inside its object. */
  onFiled: () => void;
  /** The content, which must include a Dialog.Title. */
  children: ReactNode;
}

/** A window that comes out of an object of the office and goes back into it. */
export function OfficeWindow({ open, from, maxWidth, topSpace, description, cover, onClose, onFiled, children }: Readonly<Props>) {
  const still = useReducedSetting();
  const previousFocus = useRef<HTMLElement | null>(null);
  const viewport = { width: globalThis.innerWidth, height: globalThis.innerHeight + topSpace };
  const centre = { x: viewport.width / 2, y: viewport.height / 2, width: CENTRE_WIDTH, height: 0 };
  const origin = flightOrigin(from ?? centre, viewport, Math.min(maxWidth, viewport.width - MARGIN));

  /** Puts the focus on the window itself, so that a screen reader starts at its title and no button looks selected. */
  const focusWindow = useCallback((event: Event) => {
    event.preventDefault();
    previousFocus.current = document.activeElement as HTMLElement | null;
    (event.currentTarget as HTMLElement).focus();
  }, []);

  /** The dialog is not opened by a Radix trigger, which is the only element that Radix gives the focus back to. */
  const restoreFocus = useCallback((event: Event) => {
    event.preventDefault();
    previousFocus.current?.focus();
  }, []);

  const changeOpen = useCallback(
    (next: boolean) => {
      if (!next) {onClose();}
    },
    [onClose],
  );

  return (
    <Dialog.Root open={open} onOpenChange={changeOpen}>
      <AnimatePresence custom={origin} onExitComplete={onFiled}>
        {open && (
          <Dialog.Portal forceMount key="window">
            <Dialog.Overlay asChild forceMount>
              <motion.div
                className="fixed inset-0 bg-[#271920]/45"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0, transition: { delay: still ? 0 : 0.3 } }}
              />
            </Dialog.Overlay>
            <div className="pointer-events-none fixed inset-0 grid place-items-center" style={{ paddingTop: topSpace }}>
              <Dialog.Content asChild forceMount onOpenAutoFocus={focusWindow} onCloseAutoFocus={restoreFocus}>
                <motion.div
                  className="pointer-events-auto relative outline-none"
                  style={{ width: `min(${maxWidth}px, calc(100vw - ${MARGIN}px))`, transformPerspective: 1800 }}
                  variants={still ? FADE : FLIGHT}
                  custom={origin}
                  initial="filed"
                  animate="open"
                  exit="filing"
                >
                  <Dialog.Description className="sr-only">{description}</Dialog.Description>
                  {children}
                  {cover && !still && <motion.div aria-hidden className="folder-cover" style={{ transformPerspective: 1800 }} variants={COVER} />}
                </motion.div>
              </Dialog.Content>
            </div>
          </Dialog.Portal>
        )}
      </AnimatePresence>
    </Dialog.Root>
  );
}
