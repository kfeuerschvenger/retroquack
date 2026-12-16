import type { Character, Emote } from '@retroquack/shared';
import { AnimatePresence, motion } from 'motion/react';
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { OBJECT_IDS, OfficeBridge, type ObjectId } from './bridge/officeBridge.ts';
import { EntryScreen } from './editor/EntryScreen.tsx';
import { WardrobeWindow } from './editor/WardrobeWindow.tsx';
import { recallEntry, rememberEntry, type Entry } from './net/remembered.ts';
import { enterOffice, type OfficeSession, type Problem } from './net/session.ts';
import { Office } from './office/Office.tsx';
import { ArchiveFolder } from './ui/ArchiveFolder.tsx';
import { EmoteBar } from './ui/EmoteBar.tsx';
import { es } from './ui/es.ts';
import { ObjectLabel } from './ui/ObjectLabel.tsx';

/** The entry screen, and then the office. */
export function App() {
  const [entry, setEntry] = useState(recallEntry);
  const [session, setSession] = useState<OfficeSession | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);

  const remember = (next: Entry) => {
    rememberEntry(next);
    setEntry(next);
  };
  const enter = async (next: Entry) => {
    const entered = await enterOffice(next.key, next.character);
    remember(next);
    setProblem(null);
    setSession(entered);
  };
  const leave = useCallback(() => {
    setProblem('lost');
    setSession(null);
  }, []);

  if (!session) return <EntryScreen initial={entry} problem={problem} onEnter={enter} />;
  return <SharedOffice key={session.id} session={session} character={entry.character} onCharacter={(character) => remember({ ...entry, character })} onLost={leave} />;
}

interface SharedOfficeProps {
  session: OfficeSession;
  character: Character;
  onCharacter: (character: Character) => void;
  /** Runs when the connection is over for good. */
  onLost: () => void;
}

/** The office with its interface on top. */
function SharedOffice({ session, character, onCharacter, onLost }: SharedOfficeProps) {
  const [bridge] = useState(() => new OfficeBridge());
  // Objects move on screen with the camera. Only their labels follow every step, and the rest renders once they exist.
  const ready = useSyncExternalStore(bridge.subscribe, () => bridge.getState().objects.cabinet !== undefined);
  const hasMoved = useSyncExternalStore(bridge.subscribe, () => bridge.getState().hasMoved);
  const { online, ended } = useSyncExternalStore(session.subscribe, session.getConnection);
  const [open, setOpen] = useState<ObjectId | null>(null);

  useEffect(() => bridge.on('open', setOpen), [bridge]);
  useEffect(() => bridge.lockInput(open !== null), [bridge, open]);
  useEffect(() => {
    if (ended) onLost();
  }, [ended, onLost]);

  const emote = useCallback((name: Emote) => session.emote(name), [session]);
  const close = () => setOpen(null);
  const save = (next: Character) => {
    session.changeCharacter(next);
    onCharacter(next);
    close();
  };

  return (
    <main className="fixed inset-0 overflow-hidden">
      <Office bridge={bridge} session={session} label={es.office.label} />
      {OBJECT_IDS.map((id) => (
        <ObjectLabel key={id} bridge={bridge} id={id} />
      ))}
      <a className="credits" href="/creditos.html" target="_blank" rel="noreferrer">
        {es.credits}
      </a>
      {ready && <EmoteBar bridge={bridge} onEmote={emote} />}
      <AnimatePresence>
        {ready && !hasMoved && (
          <motion.p className="hint" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0, transition: { delay: 0.6 } }} exit={{ opacity: 0, y: 12 }}>
            {es.hint.move}
          </motion.p>
        )}
      </AnimatePresence>
      <p role="status" className="connection empty:hidden">
        {!online && !ended && es.connection.reconnecting}
      </p>
      <ArchiveFolder open={open === 'cabinet'} cabinet={bridge.getState().objects.cabinet} onClose={close} onFiled={() => bridge.emit('filed', 'cabinet')} />
      <WardrobeWindow
        open={open === 'wardrobe'}
        wardrobe={bridge.getState().objects.wardrobe}
        character={character}
        onSave={save}
        onClose={close}
        onFiled={() => bridge.emit('filed', 'wardrobe')}
      />
    </main>
  );
}
