import { isPrivateWriting, type Character, type Emote } from '@retroquack/shared';
import { AnimatePresence } from 'motion/react';
import { lazy, Suspense, useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { OfficeBridge } from './bridge/officeBridge.ts';
import { useAppVersion } from './net/appVersion.ts';
import type { OfficeSession } from './net/session.ts';
import { loadOffice } from './officeLoader.ts';
import { useRetro } from './net/useRetro.ts';
import { useRoster } from './net/useRoster.ts';
import { useVoted, useZoneStanding } from './net/useVote.ts';
import { OBJECT_IDS } from './objects/registry.ts';
import { BoardButton } from './ui/BoardButton.tsx';
import { EmoteBar } from './ui/EmoteBar.tsx';
import { es } from './ui/es.ts';
import { HintCard } from './ui/HintCard.tsx';
import { NewVersionNotice } from './ui/NewVersionNotice.tsx';
import { ObjectLabel } from './ui/ObjectLabel.tsx';
import { OfficeBoundary } from './ui/OfficeBoundary.tsx';
import { OfficeContext, RoomContext, type OfficeContextValue, type RoomContextValue } from './ui/OfficeContext.tsx';
import { ObjectWindows } from './ui/ObjectWindows.tsx';
import { FacilitatorPanel, RetroPanel } from './ui/RetroPanel.tsx';
import { SpotlightSlot } from './ui/SpotlightSlot.tsx';
import { useHints } from './ui/useHints.ts';
import { useNews } from './ui/useNews.ts';
import { voteOutcome } from './ui/voteTallies.ts';
import { VoteSlot } from './ui/VoteSlot.tsx';
import { WindowStore } from './ui/windowStore.ts';
import { ZoneLabels } from './ui/ZoneLabels.tsx';

const Office = lazy(loadOffice);

interface Props {
  session: OfficeSession;
  character: Character;
  onCharacter: (character: Character) => void;
  /** Runs when the connection is over for good. */
  onLost: () => void;
}

/**
 * The office with its interface on top. It holds what the whole page shares and puts it in the context, and each part of the interface reads there what it needs. It does not read the notes, so a note that changes does not draw it again.
 */
export function SharedOffice({ session, character, onCharacter, onLost }: Props) {
  const [bridge] = useState(() => new OfficeBridge());
  const [windows] = useState(() => new WindowStore());
  // Objects move on screen with the camera. Only their labels follow every step, and the rest renders once they exist.
  const ready = useSyncExternalStore(bridge.subscribe, () => bridge.getState().objects.cabinet !== undefined);
  const hasMoved = useSyncExternalStore(bridge.subscribe, () => bridge.getState().hasMoved);
  const nearObject = useSyncExternalStore(bridge.subscribe, () => bridge.getState().highlight !== null);
  const { online, ended } = useSyncExternalStore(session.subscribe, session.getConnection);
  const open = useSyncExternalStore(windows.subscribe, windows.getSnapshot);
  const [openFailed, setOpenFailed] = useState(false);
  const roster = useRoster(session);
  const retro = useRetro(session);
  const facilitating = roster.facilitator === session.id;
  const version = useAppVersion(online);
  const news = useNews();
  const hints = useHints({ ready, hasMoved, nearObject, windowOpen: open !== null, boardWriting: open === 'board' && isPrivateWriting(retro.phase), notesEnabled: true });
  const { vote, phase: retroPhase } = retro;
  const standing = useZoneStanding(session, vote?.mode === 'zones' && vote.status === 'open' ? vote.options.length : 0);
  const voted = useVoted(session, vote?.id ?? null);
  const present = roster.people.filter((person) => person.online).length;

  // The notice about a retro that did not open is only true until one does.
  if (retroPhase && openFailed) setOpenFailed(false);

  // Another retro or phase changes what each person may read, so the notes are asked for again.
  useEffect(() => session.notes.follow(retro.id, retroPhase), [session, retro.id, retroPhase]);

  useEffect(() => bridge.on('open', windows.open), [bridge, windows]);
  const { unseen } = news;
  useEffect(() => bridge.update({ newsUnseen: unseen }), [bridge, unseen]);
  // A window that is open keeps the office from moving.
  const windowOpen = open !== null;
  useEffect(() => (windowOpen ? bridge.holdInput() : undefined), [bridge, windowOpen]);
  useEffect(() => {
    if (ended) onLost();
  }, [ended, onLost]);

  const emote = useCallback((name: Emote) => session.emote(name), [session]);

  const { since, markSeen } = news;
  const { current, dismiss, skipAll } = hints;
  const office = useMemo<OfficeContextValue>(
    () => ({ session, bridge, windows, character, onCharacter, news: { unseen, since, markSeen }, hints: { current, dismiss, skipAll } }),
    [session, bridge, windows, character, onCharacter, unseen, since, markSeen, current, dismiss, skipAll],
  );
  const room = useMemo<RoomContextValue>(() => ({ retro, roster, facilitating, present, standing, voted }), [retro, roster, facilitating, present, standing, voted]);

  return (
    <OfficeContext.Provider value={office}>
      <RoomContext.Provider value={room}>
        {/* Phaser listens to the mouse on the whole window, so a click on a button of the interface would also reach the objects and the floor behind it. */}
        <main className="fixed inset-0 overflow-hidden" onMouseDown={(event) => event.stopPropagation()}>
          <OfficeBoundary>
            <Suspense fallback={null}>
              <Office bridge={bridge} session={session} label={es.office.label} />
            </Suspense>
          </OfficeBoundary>
          {OBJECT_IDS.map((id) => (
            <ObjectLabel key={id} bridge={bridge} id={id} />
          ))}
          <ZoneLabels bridge={bridge} vote={vote} standing={standing} />
          {/* Always in the page, so that a vote that opens or ends is announced once, whoever has the board open. */}
          <p role="status" className="sr-only">
            {vote ? (vote.status === 'open' ? es.vote.opened(vote.question, vote.mode) : es.vote.over(voteOutcome(vote))) : ''}
          </p>
          {open !== 'board' && <VoteSlot placement="office" />}
          {version && <p className="version">{es.appVersion(version)}</p>}
          <a className="credits" href="/creditos.html" target="_blank" rel="noreferrer">
            {es.credits}
          </a>
          <FacilitatorPanel onOpenFailed={setOpenFailed} />
          <RetroPanel openFailed={openFailed} />
          {ready && <EmoteBar bridge={bridge} onEmote={emote} />}
          <BoardButton bridge={bridge} />
          <AnimatePresence>{hints.current && hints.current !== 'note' && <HintCard key={hints.current} id={hints.current} placement="office" onSkip={hints.dismiss} onSkipAll={hints.skipAll} />}</AnimatePresence>
          {/* One column for the notices at the top, so that a long one that wraps pushes the next down and never covers it. */}
          <div className="top-notices">
            <p role="status" className="connection empty:hidden">
              {!online && !ended && es.connection.reconnecting}
            </p>
            <SpotlightSlot boardOpen={open === 'board'} />
            <NewVersionNotice server={version} />
          </div>
          <ObjectWindows />
        </main>
      </RoomContext.Provider>
    </OfficeContext.Provider>
  );
}
