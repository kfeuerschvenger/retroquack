import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { OfficeBridge } from './bridge/officeBridge.ts';
import { Office } from './office/Office.tsx';
import { ArchiveFolder } from './ui/ArchiveFolder.tsx';
import { CabinetLabel } from './ui/CabinetLabel.tsx';
import { es } from './ui/es.ts';

/** The office with its interface on top. */
export function App() {
  const [bridge] = useState(() => new OfficeBridge());
  const { cabinet, cabinetHighlight, hasMoved } = useSyncExternalStore(bridge.subscribe, bridge.getState);
  const [folderOpen, setFolderOpen] = useState(false);

  useEffect(() => bridge.on('openCabinet', () => setFolderOpen(true)), [bridge]);
  useEffect(() => bridge.lockInput(folderOpen), [bridge, folderOpen]);

  return (
    <main className="fixed inset-0 overflow-hidden">
      <Office bridge={bridge} label={es.office.label} />
      {cabinet && (
        <CabinetLabel
          cabinet={cabinet}
          highlight={cabinetHighlight}
          onOpen={() => bridge.emit('openCabinet')}
          onFocusChange={(focused) => bridge.emit('cabinetFocus', focused)}
        />
      )}
      <a className="credits" href="/creditos.html" target="_blank" rel="noreferrer">
        {es.credits}
      </a>
      <AnimatePresence>
        {cabinet && !hasMoved && (
          <motion.p className="hint" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0, transition: { delay: 0.6 } }} exit={{ opacity: 0, y: 12 }}>
            {es.hint.move}
          </motion.p>
        )}
      </AnimatePresence>
      <ArchiveFolder open={folderOpen} cabinet={cabinet} onClose={() => setFolderOpen(false)} onFiled={() => bridge.emit('folderFiled')} />
    </main>
  );
}
