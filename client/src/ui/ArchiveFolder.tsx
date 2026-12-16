import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { Dialog } from 'radix-ui';
import { useRef } from 'react';
import type { ScreenRect } from '../bridge/officeBridge.ts';
import { es } from './es.ts';
import { COVER, FADE, FLIGHT, folderOrigin } from './folderMotion.ts';
import { PAST_BOARD, type BoardRegion } from './pastBoard.ts';

const TONES: Record<BoardRegion['tone'], { header: string; note: string }> = {
  green: { header: 'bg-[#2c5e3a]', note: 'bg-[#cfe6a0]' },
  red: { header: 'bg-[#9c2a35]', note: 'bg-[#f7b9a8]' },
  yellow: { header: 'bg-[#8a4a12]', note: 'bg-[#ffe98f]' },
  blue: { header: 'bg-[#2f4f8f]', note: 'bg-[#c8e8fa]' },
};
const TILTS = ['-rotate-1', 'rotate-1', '-rotate-2'];
const MAX_WIDTH = 1040;
const MARGIN = 48;

interface Props {
  open: boolean;
  cabinet: ScreenRect | null;
  onClose: () => void;
  /** Runs when the folder is back in the drawer. */
  onFiled: () => void;
}

/** A past board, inside a folder that comes out of the filing cabinet and goes back into it. */
export function ArchiveFolder({ open, cabinet, onClose, onFiled }: Props) {
  const still = useReducedMotion();
  const previousFocus = useRef<HTMLElement | null>(null);
  const viewport = { width: window.innerWidth, height: window.innerHeight };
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
            <div className="pointer-events-none fixed inset-0 grid place-items-center">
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
                  <div className="folder-tab">{es.folder.sprint}</div>
                  <div className="folder-back">
                    <div className="sheet">
                      <header className="relative mb-5 pr-40">
                        <Dialog.Title className="font-display text-3xl leading-tight font-bold text-balance">
                          {es.folder.title} <span className="text-[#9c2a35]">{es.folder.sprint}</span>
                        </Dialog.Title>
                        <p className="mt-1 text-[#4b556b]">{es.folder.subtitle}</p>
                        <Dialog.Description className="sr-only">{es.folder.description}</Dialog.Description>
                        <span className="stamp">{es.folder.archived}</span>
                      </header>
                      <div className="grid gap-4 md:grid-cols-2">
                        {PAST_BOARD.map((region) => (
                          <Region key={region.title} region={region} />
                        ))}
                      </div>
                    </div>
                  </div>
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

function Region({ region }: { region: BoardRegion }) {
  const tone = TONES[region.tone];
  return (
    <section className="border border-[#cdd6e2] bg-[#f2f5f8]">
      <h3 className={`font-display px-4 py-2 text-lg font-semibold text-white ${tone.header}`}>{region.title}</h3>
      <p className="px-4 pt-2 text-sm text-[#4b556b]">{region.questions}</p>
      <ul className="flex flex-wrap gap-3 p-4">
        {region.notes.map((note, index) => (
          <li key={note} className={`note ${tone.note} ${TILTS[index % TILTS.length]}`}>
            {note}
          </li>
        ))}
      </ul>
    </section>
  );
}
