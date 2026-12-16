import { motion } from 'motion/react';
import { Dialog, Tabs } from 'radix-ui';
import { useState } from 'react';
import type { ScreenRect } from '../bridge/officeBridge.ts';
import { es } from './es.ts';
import { NoteRegion } from './NoteRegion.tsx';
import { OfficeWindow } from './OfficeWindow.tsx';
import { PAST_RETROS, type RegionId } from './pastRetros.ts';

const REGIONS: readonly RegionId[] = ['well', 'badly', 'ideas', 'actions'];
const MAX_WIDTH = 1040;
const TABS_HEIGHT = 36;

interface Props {
  open: boolean;
  cabinet: ScreenRect | undefined;
  onClose: () => void;
  onFiled: () => void;
}

/** The past retros, one tab each, in a folder that comes out of the filing cabinet and goes back into it. */
export function ArchiveFolder({ open, cabinet, onClose, onFiled }: Props) {
  const [current, setCurrent] = useState(PAST_RETROS[0].id);
  return (
    <OfficeWindow open={open} from={cabinet} maxWidth={MAX_WIDTH} topSpace={TABS_HEIGHT} description={es.folder.description} cover onClose={onClose} onFiled={onFiled}>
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
      <Dialog.Close className="folder-close">{es.folder.close}</Dialog.Close>
    </OfficeWindow>
  );
}
