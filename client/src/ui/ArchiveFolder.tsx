import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { Dialog, Tabs } from 'radix-ui';
import { useRef, useState } from 'react';
import type { ScreenRect } from '../bridge/officeBridge.ts';
import { es } from './es.ts';
import { COVER, FADE, FLIGHT, folderOrigin } from './folderMotion.ts';
import { NoteRegion } from './NoteRegion.tsx';
import { PAST_RETROS, type RegionId } from './pastRetros.ts';

const REGIONS: readonly RegionId[] = ['well', 'badly', 'ideas', 'actions'];
const MAX_WIDTH = 1040;
const MARGIN = 48;
/** Room above the folder for its tabs, which moves its centre down by half of it. */
const TABS_HEIGHT = 36;

interface Props {
  open: boolean;
  cabinet: ScreenRect | null;
  onClose: () => void;
  /** Runs when the folder is back in the drawer. */
  onFiled: () => void;
}

/** The past retros, one tab each, in a folder that comes out of the filing cabinet and goes back into it. */
export function ArchiveFolder({ open, cabinet, onClose, onFiled }: Props) {
  const still = useReducedMotion();
  const previousFocus = useRef<HTMLElement | null>(null);
  const [current, setCurrent] = useState(PAST_RETROS[0].id);
  const viewport = { width: window.innerWidth, height: window.innerHeight + TABS_HEIGHT };
  const centre = { x: viewport.width / 2, y: viewport.height / 2, width: 60, height: 0 };
  const origin = folderOrigin(cabinet ?? centre, viewport, Math.min(MAX_WIDTH, viewport.width - MARGIN));

  /** Puts the focus on the window itself, so that a screen reader starts at its title and no button looks selected. */
  const focusWindow = (event: Event) => {
    event.preventDefault();
    previousFocus.current = document.activeElement as HTMLElement | null;
    (event.currentTarget as HTMLElement).focus();
  };

  /** The dialog is not opened by a Radix trigger, which is the only element that Radix gives the focus back to. */
  const restoreFocus = (event: Event) => {
    event.preventDefault();
    previousFocus.current?.focus();
  };

  return (
    <Dialog.Root open={open} onOpenChange={(next) => !next && onClose()}>
      <AnimatePresence custom={origin} onExitComplete={onFiled}>
        {open && (
          <Dialog.Portal forceMount key="folder">
            <Dialog.Overlay asChild forceMount>
              <motion.div
                className="fixed inset-0 bg-[#271920]/45"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0, transition: { delay: still ? 0 : 0.3 } }}
              />
            </Dialog.Overlay>
            <div className="pointer-events-none fixed inset-0 grid place-items-center" style={{ paddingTop: TABS_HEIGHT }}>
              <Dialog.Content asChild forceMount onOpenAutoFocus={focusWindow} onCloseAutoFocus={restoreFocus}>
                <motion.div
                  className="pointer-events-auto relative outline-none"
                  style={{ width: `min(${MAX_WIDTH}px, calc(100vw - ${MARGIN}px))`, transformPerspective: 1800 }}
                  variants={still ? FADE : FLIGHT}
                  custom={origin}
                  initial="filed"
                  animate="open"
                  exit="filing"
                >
                  <Dialog.Description className="sr-only">{es.folder.description}</Dialog.Description>
                  <Tabs.Root value={current} onValueChange={setCurrent}>
                    <Tabs.List className="folder-tabs" aria-label={es.folder.archive}>
                      {PAST_RETROS.map((retro) => (
                        <Tabs.Trigger key={retro.id} value={retro.id} className="folder-tab">
                          {retro.sprint}
                        </Tabs.Trigger>
                      ))}
                    </Tabs.List>
                    <div className="folder-back">
                      {PAST_RETROS.map((retro) => (
                        <Tabs.Content key={retro.id} value={retro.id} asChild>
                          <motion.div className="sheet" initial={{ y: 36, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ duration: 0.25, ease: 'easeOut' }}>
                            <header className="relative mb-5 pr-40">
                              <Dialog.Title className="font-display text-3xl leading-tight font-bold text-balance">
                                {es.folder.title} <span className="text-[#9c2a35]">{retro.sprint}</span>
                              </Dialog.Title>
                              <p className="mt-1 text-[#4b556b]">{retro.subtitle}</p>
                              <span className="stamp">{es.folder.archived}</span>
                            </header>
                            <div className="grid gap-4 md:grid-cols-2">
                              {REGIONS.map((id) => (
                                <NoteRegion key={id} id={id} notes={retro.notes[id]} />
                              ))}
                            </div>
                          </motion.div>
                        </Tabs.Content>
                      ))}
                    </div>
                  </Tabs.Root>
                  {!still && <motion.div aria-hidden className="folder-cover" style={{ transformPerspective: 1800 }} variants={COVER} />}
                  <Dialog.Close className="folder-close">{es.folder.close}</Dialog.Close>
                </motion.div>
              </Dialog.Content>
            </div>
          </Dialog.Portal>
        )}
      </AnimatePresence>
    </Dialog.Root>
  );
}
