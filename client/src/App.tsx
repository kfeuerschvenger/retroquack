import { CHANGELOG, isPrivateWriting, notesRevealed, reviewingActions, zoneSpot, type Character, type Emote, type Region } from '@retroquack/shared';
import { AnimatePresence } from 'motion/react';
import { lazy, Suspense, useCallback, useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import { OBJECT_IDS, OfficeBridge, type ObjectId } from './bridge/officeBridge.ts';
import { EntryScreen } from './editor/EntryScreen.tsx';
import { WardrobeWindow } from './editor/WardrobeWindow.tsx';
import { useAppVersion } from './net/appVersion.ts';
import { prefetching } from './net/staleChunks.ts';
import { useRetro } from './net/useRetro.ts';
import { useRoster } from './net/useRoster.ts';
import { spreadSeed, useVoted, useZoneStanding } from './net/useVote.ts';
import { recallEntry, rememberEntry, type Entry } from './net/remembered.ts';
import { enterOffice, type OfficeSession, type Problem } from './net/session.ts';
import { ArchiveFolder } from './ui/ArchiveFolder.tsx';
import { BoardButton } from './ui/BoardButton.tsx';
import { BoardWindow } from './ui/BoardWindow.tsx';
import { EmoteBar } from './ui/EmoteBar.tsx';
import { FacilitatorControl } from './ui/FacilitatorControl.tsx';
import { FeedbackBox } from './ui/FeedbackBox.tsx';
import { es } from './ui/es.ts';
import { HintCard } from './ui/HintCard.tsx';
import { NewsBoard } from './ui/NewsBoard.tsx';
import { NewVersionNotice } from './ui/NewVersionNotice.tsx';
import { NoteNotice } from './ui/NoteNotice.tsx';
import { OfficeBoundary } from './ui/OfficeBoundary.tsx';
import { NotesLayer } from './ui/NotesLayer.tsx';
import { SpotlightNote } from './ui/SpotlightNote.tsx';
import { needsSpotlightNotice } from './ui/noticeRules.ts';
import { SpotlightNotice } from './ui/SpotlightNotice.tsx';
import { ObjectLabel } from './ui/ObjectLabel.tsx';
import { RetroBar } from './ui/RetroBar.tsx';
import { RetroControls } from './ui/RetroControls.tsx';
import { useHints } from './ui/useHints.ts';
import { useNews } from './ui/useNews.ts';
import { useRevealTurn } from './ui/useRevealTurn.ts';
import { VotePanel } from './ui/VotePanel.tsx';
import { voteOutcome, voteTallies } from './ui/voteTallies.ts';
import { ZoneLabels } from './ui/ZoneLabels.tsx';

/** The office is a separate file with the whole game engine, so the entry screen does not wait for it. */
const loadOffice = () => import('./office/Office.tsx').then((module) => ({ default: module.Office }));
const Office = lazy(loadOffice);

/** The entry screen, and then the office. */
export function App() {
  const [entry, setEntry] = useState(recallEntry);
  const [session, setSession] = useState<OfficeSession | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);

  // The engine downloads while the person types the key and dresses the character. It starts once the entry screen is on show and the browser has nothing else to do, so it never delays that screen.
  useEffect(() => {
    const start = () => void prefetching(loadOffice).catch(() => {});
    if (typeof requestIdleCallback === 'function') {
      const handle = requestIdleCallback(start, { timeout: 2000 });
      return () => cancelIdleCallback(handle);
    }
    const handle = setTimeout(start, 200);
    return () => clearTimeout(handle);
  }, []);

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
  const nearObject = useSyncExternalStore(bridge.subscribe, () => bridge.getState().highlight !== null);
  const { online, ended } = useSyncExternalStore(session.subscribe, session.getConnection);
  const [open, setOpen] = useState<ObjectId | null>(null);
  const [facilitating, setFacilitating] = useState(false);
  const [retroBusy, setRetroBusy] = useState(false);
  const [openFailed, setOpenFailed] = useState(false);
  const roster = useRoster(session);
  const retro = useRetro(session);
  const facilitator = roster.facilitator === session.id;
  const version = useAppVersion(online);
  const news = useNews();
  const { unseen, markSeen } = news;
  const noteState = useSyncExternalStore(session.notes.subscribe, session.notes.getSnapshot);
  const hints = useHints({ ready, hasMoved, nearObject, windowOpen: open !== null, boardWriting: open === 'board' && isPrivateWriting(retro.phase), notesEnabled: true });
  const { dismiss } = hints;
  const { phase: retroPhase } = retro;
  const spotlit = noteState.spotlight && noteState.notes.find((note) => note.id === noteState.spotlight?.id);
  const turning = useRevealTurn(retro.phase !== null && notesRevealed(retro.phase), noteState.notes);
  const { vote } = retro;
  const standing = useZoneStanding(session, vote?.mode === 'zones' && vote.status === 'open' ? vote.options.length : 0);
  const voted = useVoted(session, vote?.id ?? null);
  const present = roster.people.filter((person) => person.online).length;
  const tallies = voteTallies(vote);
  const readable = noteState.notes.filter((note) => !note.hidden);
  /** The closing review decides about every action before the retro closes. */
  const unreviewed = reviewingActions(retro.phase) ? noteState.notes.filter((note) => note.region === 'actions' && note.review === null).length : 0;
  const subject = vote && vote.noteIds.length === 1 ? (readable.find((note) => note.id === vote.noteIds[0])?.text ?? null) : null;

  /** The panel of the vote on show, over the office or inside the board, which keeps everything outside it out of reach while it is open. */
  const votePanel = (placement: 'office' | 'board'): ReactNode =>
    vote && (
      <VotePanel
        vote={vote}
        placement={placement}
        facilitating={facilitator}
        voted={voted}
        standing={standing}
        present={present}
        subject={subject}
        onCast={(option) => session.castVote(vote.id, option)}
        onGo={(option) => bridge.emit('walkTo', zoneSpot(vote.options.length, option, spreadSeed(session.id)))}
        onEnd={() => session.endVote()}
        onDismiss={() => session.dismissVote()}
      />
    );

  // The notice about a retro that did not open is only true until one does.
  if (retroPhase && openFailed) setOpenFailed(false);

  // Another retro or phase changes what each person may read, so the notes are asked for again.
  useEffect(() => session.notes.follow(retro.id, retroPhase), [session, retro.id, retroPhase]);

  const renderNotes = (region: Region): ReactNode =>
    retroPhase && (
      <NotesLayer
        region={region}
        phase={retroPhase}
        notes={noteState.notes.filter((note) => note.region === region)}
        book={session.notes}
        facilitating={facilitator}
        spotlightId={noteState.spotlight?.id ?? null}
        turning={turning}
        tallies={tallies}
        onWritten={() => dismiss('note')}
      />
    );

  useEffect(
    () =>
      bridge.on('open', (id) => {
        setOpen(id);
        if (id === 'news') markSeen();
      }),
    [bridge, markSeen],
  );
  useEffect(() => bridge.update({ newsUnseen: unseen }), [bridge, unseen]);
  useEffect(() => bridge.lockInput(open !== null || facilitating || retroBusy), [bridge, open, facilitating, retroBusy]);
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
    // Phaser listens to the mouse on the whole window, so a click on a button of the interface would also reach the objects and the floor behind it.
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
      {open !== 'board' && votePanel('office')}
      {version && <p className="version">{es.appVersion(version)}</p>}
      <a className="credits" href="/creditos.html" target="_blank" rel="noreferrer">
        {es.credits}
      </a>
      <FacilitatorControl
        roster={roster}
        myId={session.id}
        onClaim={async (key) => {
          const answer = await session.claimFacilitator(key);
          setOpenFailed(answer.ok && answer.retroFailed === true);
          return answer;
        }}
        onHandOver={(to) => session.handOverFacilitator(to)}
        onDrop={() => session.dropFacilitator()}
        onBusy={setFacilitating}
      />
      <RetroBar retro={retro} now={session.serverNow} onMark={(mark) => session.markReady(mark)} facilitating={facilitator}>
        {facilitator && (
          <RetroControls
            retro={retro}
            voteNotes={readable.map((note) => ({ id: note.id, text: note.text }))}
            onStartVote={(request) => session.startVote(request)}
            onBusy={setRetroBusy}
            onCreate={() => session.createRetro()}
            onEdit={(title, subtitle, sprint) => session.editRetro(title, subtitle, sprint)}
            onDiscard={() => session.discardRetro()}
            openFailed={openFailed}
            unreviewed={unreviewed}
            onMove={(from, direction) => session.moveRetro(from, direction)}
            onClose={() => session.closeRetro()}
            onStartTimer={(minutes) => session.startTimer(minutes)}
            onAddTime={(minutes) => session.addTime(minutes)}
            onStopTimer={() => session.stopTimer()}
          />
        )}
      </RetroBar>
      {ready && <EmoteBar bridge={bridge} onEmote={emote} />}
      <BoardButton bridge={bridge} />
      <AnimatePresence>
        {hints.current && hints.current !== 'note' && <HintCard key={hints.current} id={hints.current} placement="office" onSkip={hints.dismiss} onSkipAll={hints.skipAll} />}
      </AnimatePresence>
      {/* One column for the notices at the top, so that a long one that wraps pushes the next down and never covers it. */}
      <div className="top-notices">
        <p role="status" className="connection empty:hidden">
          {!online && !ended && es.connection.reconnecting}
        </p>
        <SpotlightNotice active={needsSpotlightNotice(spotlit, facilitator)} boardOpen={open === 'board'} onOpen={() => setOpen('board')} />
        <NewVersionNotice server={version} />
      </div>
      <BoardWindow
        open={open === 'board'}
        board={bridge.getState().objects.board}
        retro={retro}
        facilitating={facilitator}
        onExpand={(region) => session.expandRegion(region)}
        renderNotes={renderNotes}
        hint={<AnimatePresence>{hints.current === 'note' && <HintCard key="note" id="note" placement="board" onSkip={hints.dismiss} onSkipAll={hints.skipAll} />}</AnimatePresence>}
        overlay={
          <>
            {noteState.spotlight && spotlit && (
              <SpotlightNote
                spotlight={noteState.spotlight}
                note={spotlit}
                facilitating={facilitator}
                onAsk={(ask) => session.notes.spotlight(spotlit.id, ask)}
                onClose={() => session.notes.spotlight(null, false)}
              />
            )}
            <NoteNotice problem={noteState.problem} onDismiss={() => session.notes.dismissProblem()} />
            {votePanel('board')}
          </>
        }
        onClose={close}
        onFiled={() => bridge.emit('filed', 'board')}
      />
      <ArchiveFolder open={open === 'cabinet'} cabinet={bridge.getState().objects.cabinet} book={session.archive} onClose={close} onFiled={() => bridge.emit('filed', 'cabinet')} />
      <FeedbackBox open={open === 'feedback'} box={bridge.getState().objects.feedback} onSend={(request) => session.sendFeedback(request)} onLoad={(before) => session.loadFeedback(before)} onClose={close} onFiled={() => bridge.emit('filed', 'feedback')} />
      <NewsBoard open={open === 'news'} news={bridge.getState().objects.news} entries={CHANGELOG} since={news.since} onClose={close} onFiled={() => bridge.emit('filed', 'news')} />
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
