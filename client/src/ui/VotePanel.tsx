import { VOTE_MIN_ANONYMOUS, type RetroAnswer, type VoteAnswer, type VoteView } from '@retroquack/shared';
import { useCallback, type ReactNode } from 'react';
import type { ZoneStanding } from '../net/useVote.ts';
import { es } from './es.ts';
import { useRequest, type Answer } from './useRequest.ts';
import { ZONE_SWATCHES } from './voteTallies.ts';

interface Props {
  vote: VoteView;
  /** Where the panel sits: over the office, or inside the open board, which keeps the rest of the page out of reach. */
  placement: 'office' | 'board';
  /** Whether this person facilitates, who ends the vote and takes its results away. */
  facilitating: boolean;
  /** Whether this browser already answered this anonymous vote. */
  voted: boolean;
  /** Who stands in each zone, and where this person stands. It is read from the positions that everybody sees anyway. */
  standing: ZoneStanding;
  /** How many people are in the office, which an anonymous vote counts its answers against. */
  present: number;
  /** The text of the note that a vote about one note is about. */
  subject: string | null;
  onCast: (option: number) => Promise<VoteAnswer>;
  onGo: (option: number) => void;
  onEnd: () => Promise<RetroAnswer>;
  onDismiss: () => Promise<RetroAnswer>;
}

/**
 * The vote that is open or whose results are on show. A vote in zone mode says first that it is public, and offers a button that walks the character to each zone as the keyboard's way to answer. An anonymous vote says that nobody can tell who answered what, and shows only how many have answered until it ends.
 */
export function VotePanel({ vote, placement, facilitating, voted, standing, present, subject, onCast, onGo, onEnd, onDismiss }: Readonly<Props>) {
  const { run, pending, message } = useRequest(es.vote.problems);
  const zones = vote.mode === 'zones';
  const open = vote.status === 'open';

  const cast = useCallback(
    async (option: number) => {
      if (voted) {return;}
      await run(async () => countedAnswer(await onCast(option)));
    },
    [voted, run, onCast],
  );
  const dismiss = useCallback(() => void run(onDismiss), [run, onDismiss]);

  const endButton = (
    <button type="button" className="small-button vote-end" aria-disabled={pending} onClick={() => void run(onEnd)}>
      {es.vote.end}
    </button>
  );
  // In zones the end button shares a row with where this person stands, which keeps the panel short enough to leave the zones on the floor in view.
  const inline = zones && open;

  return (
    <section aria-label={es.vote.label} className="vote-panel" data-placement={placement} data-status={vote.status} data-mode={vote.mode}>
      <h2 className="vote-question">{vote.question}</h2>
      {subject && <p className="vote-subject">{es.vote.subject(subject)}</p>}
      {open ? <OpenBody vote={vote} facilitating={facilitating} voted={voted} standing={standing} present={present} pending={pending} endButton={endButton} onCast={cast} onGo={onGo} /> : <Results vote={vote} />}
      {facilitating && !inline && (
        <div className="vote-actions">
          {open ? endButton : <DismissButton pending={pending} onDismiss={dismiss} />}
        </div>
      )}
      <p role="alert" className="problem empty:hidden">
        {message}
      </p>
    </section>
  );
}

function DismissButton({ pending, onDismiss }: Readonly<{ pending: boolean; onDismiss: () => void }>) {
  return (
    <button type="button" className="small-button" aria-disabled={pending} onClick={onDismiss}>
      {es.vote.dismiss}
    </button>
  );
}

/** A vote that was answered before is already counted, so telling it again is the answer. */
function countedAnswer(answer: VoteAnswer): Answer {
  return !answer.ok && answer.reason === 'already' ? { ok: true } : answer;
}

interface OpenBodyProps {
  vote: VoteView;
  facilitating: boolean;
  voted: boolean;
  standing: ZoneStanding;
  present: number;
  pending: boolean;
  /** The button that ends the vote, which a vote in zone mode draws in the row of the zones. */
  endButton: ReactNode;
  onCast: (option: number) => void;
  onGo: (option: number) => void;
}

/** A vote that is open: what it says about who can see the answers, and how to answer. */
function OpenBody({ vote, facilitating, voted, standing, present, pending, endButton, onCast, onGo }: Readonly<OpenBodyProps>) {
  const zones = vote.mode === 'zones';
  let answering = <Buttons vote={vote} present={present} pending={pending} onCast={onCast} />;
  if (zones) {
    answering = (
      <Zones vote={vote} standing={standing} onGo={onGo}>
        {facilitating && endButton}
      </Zones>
    );
  } else if (voted) {
    answering = <Answered vote={vote} present={present} />;
  }
  return (
    <>
      <p className="vote-notice" data-mode={vote.mode}>
        {zones ? es.vote.publicNotice : es.vote.anonymousNotice}
      </p>
      {answering}
      {!zones && <p className="vote-fineprint">{`${es.vote.fineprintAnonymous} ${es.vote.fineprint}`}</p>}
    </>
  );
}

function Zones({ vote, standing, onGo, children }: Readonly<{ vote: VoteView; standing: ZoneStanding; onGo: (option: number) => void; children?: ReactNode }>) {
  const here = vote.options[standing.mine];
  return (
    <>
      <ul aria-label={es.vote.zones.group} className="vote-zones">
        {vote.options.map((label, index) => (
          <li key={label} className="vote-zone" data-here={standing.mine === index || undefined}>
            <span className="vote-swatch" style={{ background: ZONE_SWATCHES[index] }} aria-hidden />
            <span className="vote-option">{label}</span>
            <span className="vote-count" aria-live="off">
              {es.vote.zones.people(standing.counts[index] ?? 0)}
            </span>
            <button type="button" className="small-button" aria-label={es.vote.zones.go(label)} onClick={() => onGo(index)}>
              {es.vote.zones.goShort}
            </button>
          </li>
        ))}
      </ul>
      {/* Said when this person arrives in a zone or leaves every zone, which is the answer that everybody else sees them give. */}
      <div className="vote-footer">
        <output className="vote-here block">{here ? es.vote.zones.here(here) : es.vote.zones.outside}</output>
        {children}
      </div>
    </>
  );
}

function Buttons({ vote, present, pending, onCast }: Readonly<{ vote: VoteView; present: number; pending: boolean; onCast: (option: number) => void }>) {
  return (
    <>
      <fieldset aria-label={es.vote.anonymous.group} className="vote-answers min-w-0">
        {vote.options.map((label, index) => (
          <button key={label} type="button" className="vote-answer" aria-disabled={pending} onClick={() => onCast(index)}>
            <span className="vote-swatch" style={{ background: ZONE_SWATCHES[index] }} aria-hidden />
            {label}
          </button>
        ))}
      </fieldset>
      <Progress vote={vote} present={present} />
    </>
  );
}

function Answered({ vote, present }: Readonly<{ vote: VoteView; present: number }>) {
  return (
    <>
      <output className="vote-voted block">{es.vote.anonymous.voted}</output>
      <Progress vote={vote} present={present} />
    </>
  );
}

/** How many answered, and never how they split. It is not a live region: it changes with every vote, and reading each change aloud would bury everything else. */
function Progress({ vote, present }: Readonly<{ vote: VoteView; present: number }>) {
  return (
    <p className="vote-progress" aria-live="off">
      {es.vote.anonymous.progress(vote.answered, Math.max(present, vote.answered))}
      {vote.answered < VOTE_MIN_ANONYMOUS && ` ${es.vote.needMore}`}
    </p>
  );
}

function Results({ vote }: Readonly<{ vote: VoteView }>) {
  const { totals } = vote;
  if (!totals) {
    // Too few people answered for a split to be shown without giving the answers away, so only how many did.
    return (
      <div className="vote-results">
        <h3 className="vote-results-title">{es.vote.results.title}</h3>
        <p className="vote-results-note">{es.vote.results.tooFew}</p>
        <p className="vote-results-note">{es.vote.results.answered(vote.answered)}</p>
        <p className="vote-results-note">{es.vote.results.tooFewNote}</p>
        {!vote.saved && <p className="vote-results-note">{es.vote.results.unsaved}</p>}
      </div>
    );
  }
  const answered = totals.reduce((sum, count) => sum + count, 0);
  const most = Math.max(1, ...totals);
  return (
    <div className="vote-results">
      <h3 className="vote-results-title">{es.vote.results.title}</h3>
      <ol className="vote-bars">
        {vote.options.map((label, index) => {
          const count = totals[index] ?? 0;
          return (
            <li key={label} className="vote-bar" data-leading={(count === most && count > 0) || undefined}>
              <span className="vote-bar-label">{es.vote.results.option(label, count)}</span>
              <span className="vote-bar-track" aria-hidden>
                <span className="vote-bar-fill" style={{ width: `${(count / most) * 100}%`, background: ZONE_SWATCHES[index] }} />
              </span>
            </li>
          );
        })}
      </ol>
      <p className="vote-results-note">{es.vote.results.answered(answered)}</p>
      <p className="vote-results-note">{vote.mode === 'zones' ? es.vote.results.zonesNote : es.vote.results.anonymousNote}</p>
      {!vote.saved && <p className="vote-results-note">{es.vote.results.unsaved}</p>}
    </div>
  );
}
