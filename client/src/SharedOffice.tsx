import { isChairId, isPrivateWriting, type Character, type Emote, type VoteView } from '@retroquack/shared';
import { AnimatePresence } from 'motion/react';
import { lazy, Suspense, type ComponentProps, type MouseEvent, useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { OfficeBridge } from './bridge/officeBridge.ts';
import { useAppVersion } from './net/appVersion.ts';
import { useChaosEvent, useGoose } from './net/useChaos.ts';
import type { OfficeSession } from './net/session.ts';
import { loadOffice } from './officeLoader.ts';
import { useFocus } from './net/useFocus.ts';
import { useRetro } from './net/useRetro.ts';
import { useRoster } from './net/useRoster.ts';
import { useVoted, useZoneStanding } from './net/useVote.ts';
import { OBJECT_IDS, usableBy, type ObjectId } from './objects/registry.ts';
import { throwRefusal } from './objects/throwables.ts';
import { gongSound } from './sound/gongSound.ts';
import { BoardButton } from './ui/BoardButton.tsx';
import { ChairLabel } from './ui/ChairLabel.tsx';
import { CoffeeLabel } from './ui/CoffeeLabel.tsx';
import { DuckCrateLabel } from './ui/DuckCrateLabel.tsx';
import { EmoteBar } from './ui/EmoteBar.tsx';
import { ErrandAnnouncement } from './ui/ErrandAnnouncement.tsx';
import { es } from './ui/es.ts';
import { EventNotice } from './ui/EventNotice.tsx';
import { FocusBanner } from './ui/FocusBanner.tsx';
import { GooseNotice } from './ui/GooseNotice.tsx';
import { HintCard } from './ui/HintCard.tsx';
import { MotionToggle } from './ui/MotionToggle.tsx';
import { NewVersionNotice } from './ui/NewVersionNotice.tsx';
import { ObjectLabel } from './ui/ObjectLabel.tsx';
import { OfficeBoundary } from './ui/OfficeBoundary.tsx';
import { OfficeContext, RoomContext, type OfficeContextValue, type RoomContextValue } from './ui/OfficeContext.tsx';
import { ObjectWindows } from './ui/ObjectWindows.tsx';
import { RedButtonLabel } from './ui/RedButtonLabel.tsx';
import { FacilitatorPanel, RetroPanel } from './ui/RetroPanel.tsx';
import { SoundToggle } from './ui/SoundToggle.tsx';
import { SpotlightSlot } from './ui/SpotlightSlot.tsx';
import { useHints, type Hints } from './ui/useHints.ts';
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

/** How many zones the floor draws for a vote: one for each option of a vote in zone mode that is open, none otherwise. */
function zoneCount(vote: VoteView | null): number {
  const zoned = vote?.mode === 'zones' && vote.status === 'open';
  return zoned ? vote.options.length : 0;
}

/** The hint about notes is drawn by the board, so the office draws every other one. */
function hintOfOffice(current: Hints['current']): Hints['current'] {
  return current === 'note' ? null : current;
}

/** Phaser listens to the mouse on the whole window, so a click on the interface must not travel up to it. */
function stopMouseDown(event: MouseEvent<HTMLElement>) {
  event.stopPropagation();
}

/** The label of one object. Those whose words change with time draw themselves. */
function labelOf(id: ObjectId, bridge: OfficeBridge, facilitating: boolean) {
  if (id === 'redButton') {return <RedButtonLabel key={id} bridge={bridge} />;}
  if (id === 'duckCrate') {return <DuckCrateLabel key={id} bridge={bridge} />;}
  if (id === 'coffee') {return <CoffeeLabel key={id} bridge={bridge} />;}
  if (isChairId(id)) {return <ChairLabel key={id} bridge={bridge} chair={id} />;}
  return <ObjectLabel key={id} bridge={bridge} id={id} locked={!usableBy(id, facilitating)} />;
}

/** The full-screen stage of the office. */
function Stage(props: Readonly<ComponentProps<'main'>>) {
  return <main className="fixed inset-0 overflow-hidden" {...props} />;
}

/** What a vote announces: its question while it is open, its outcome once it is over, nothing when there is none. */
function announcementOf(vote: VoteView | null): string {
  if (!vote) {
    return '';
  }
  return vote.status === 'open' ? es.vote.opened(vote.question, vote.mode) : es.vote.over(voteOutcome(vote));
}

/** Always in the page, so that a vote that opens or ends is announced once, whoever has the board open. */
function VoteAnnouncement({ vote }: Readonly<{ vote: VoteView | null }>) {
  return <output className="sr-only">{announcementOf(vote)}</output>;
}

/** One column for the notices at the top, so that a long one that wraps pushes the next down and never covers it. */
function TopNotices({ online, ended, boardOpen, focus, version }: Readonly<{ online: boolean; ended: boolean; boardOpen: boolean; focus: boolean; version: string | null }>) {
  const reconnecting = !online && !ended;
  return (
    <div className="top-notices">
      <output className="connection empty:hidden">{reconnecting && es.connection.reconnecting}</output>
      <FocusBanner active={focus} />
      <SpotlightSlot boardOpen={boardOpen} />
      <NewVersionNotice server={version} />
    </div>
  );
}

/**
 * The office with its interface on top. It holds what the whole page shares and puts it in the context, and each part of the interface reads there what it needs. It does not read the notes, so a note that changes does not draw it again.
 */
export function SharedOffice({ session, character, onCharacter, onLost }: Readonly<Props>) {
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
  const focus = useFocus(session);
  const chaosEvent = useChaosEvent(session);
  const goose = useGoose(session);
  const facilitating = roster.facilitator === session.id;
  const version = useAppVersion(online);
  const news = useNews();
  const hints = useHints({ ready, hasMoved, nearObject, windowOpen: open !== null, boardWriting: open === 'board' && isPrivateWriting(retro.phase), notesEnabled: true });
  const { vote, phase: retroPhase } = retro;
  const standing = useZoneStanding(session, zoneCount(vote));
  const voted = useVoted(session, vote?.id ?? null);
  const present = roster.people.filter((person) => person.online).length;

  // The notice about a retro that did not open is only true until one does.
  if (retroPhase && openFailed) {setOpenFailed(false);}

  // Another retro or phase changes what each person may read, so the notes are asked for again.
  useEffect(() => session.notes.follow(retro.id, retroPhase), [session, retro.id, retroPhase]);

  useEffect(() => bridge.on('open', windows.open), [bridge, windows]);
  const { unseen } = news;
  useEffect(() => bridge.update({ newsUnseen: unseen }), [bridge, unseen]);
  // A window that is open keeps the office from moving.
  const windowOpen = open !== null;
  useEffect(() => {
    if (!windowOpen) {return undefined;}
    // A window that opens ends the aim, so that the Escape that closes it has nothing else to cancel.
    bridge.update({ aim: null });
    return bridge.holdInput();
  }, [bridge, windowOpen]);
  useEffect(() => {
    if (ended) {onLost();}
  }, [ended, onLost]);

  useEffect(() => session.on('gong', () => gongSound.strike()), [session]);

  const emote = useCallback((name: Emote) => session.emote(name), [session]);

  const { since, markSeen } = news;
  const { current, dismiss, skipAll } = hints;
  const officeHint = hintOfOffice(current);
  const office = useMemo<OfficeContextValue>(
    () => ({ session, bridge, windows, character, onCharacter, news: { unseen, since, markSeen }, hints: { current, dismiss, skipAll } }),
    [session, bridge, windows, character, onCharacter, unseen, since, markSeen, current, dismiss, skipAll],
  );
  const room = useMemo<RoomContextValue>(() => ({ retro, roster, facilitating, focus, online, present, standing, voted }), [retro, roster, facilitating, focus, online, present, standing, voted]);

  return (
    <OfficeContext.Provider value={office}>
      <RoomContext.Provider value={room}>
        <Stage onMouseDown={stopMouseDown}>
          <OfficeBoundary>
            <Suspense fallback={null}>
              <Office bridge={bridge} session={session} label={es.office.label} />
            </Suspense>
          </OfficeBoundary>
          {OBJECT_IDS.map((id) => labelOf(id, bridge, facilitating))}
          <EventNotice event={chaosEvent} />
          <GooseNotice present={goose} />
          <div className="office-prefs">
            <SoundToggle sound={gongSound} />
            <MotionToggle />
          </div>
          <ZoneLabels bridge={bridge} vote={vote} standing={standing} />
          <VoteAnnouncement vote={vote} />
          <ErrandAnnouncement bridge={bridge} />
          {open !== 'board' && <VoteSlot placement="office" />}
          {version && <p className="version">{es.appVersion(version)}</p>}
          <a className="credits" href="/creditos.html" target="_blank" rel="noreferrer">
            {es.credits}
          </a>
          <FacilitatorPanel onOpenFailed={setOpenFailed} />
          <RetroPanel openFailed={openFailed} />
          {ready && <EmoteBar bridge={bridge} onEmote={emote} refusal={throwRefusal(focus, retroPhase ?? '')} />}
          <BoardButton bridge={bridge} />
          <AnimatePresence>{officeHint && <HintCard key={officeHint} id={officeHint} placement="office" onSkip={dismiss} onSkipAll={skipAll} />}</AnimatePresence>
          <TopNotices online={online} ended={ended} boardOpen={open === 'board'} focus={focus} version={version} />
          <ObjectWindows />
        </Stage>
      </RoomContext.Provider>
    </OfficeContext.Provider>
  );
}
