import { REFUSAL, VOTE_MIN_ANONYMOUS, type RetroAnswer, type VoteAnswer, type VoteView } from '@retroquack/shared';
import { useState, type ReactNode } from 'react';
import type { ZoneStanding } from '../net/useVote.ts';
import { es } from './es.ts';
import { ZONE_SWATCHES } from './voteTallies.ts';

type Problem = keyof typeof es.vote.problems;

/** What to tell somebody about a refusal. Any other refusal is something that they cannot act on. */
function problemOfCode(code: number): Problem {
  switch (code) {
    case REFUSAL.conflict:
      return 'conflict';
    case REFUSAL.notFacilitator:
      return 'notFacilitator';
    case REFUSAL.absent:
      return 'absent';
    case REFUSAL.invalid:
      return 'invalid';
    default:
      return 'unavailable';
  }
}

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
export function VotePanel({ vote, placement, facilitating, voted, standing, present, subject, onCast, onGo, onEnd, onDismiss }: Props) {
  const [problem, setProblem] = useState<Problem | null>(null);
  const [pending, setPending] = useState(false);
  const zones = vote.mode === 'zones';
  const open = vote.status === 'open';

  const run = async (request: () => Promise<RetroAnswer>) => {
    if (pending) return;
    setPending(true);
    setProblem(null);
    const answer = await request();
    setPending(false);
    if (!answer.ok) setProblem(problemOfCode(answer.code));
  };

  const cast = async (option: number) => {
    if (pending || voted) return;
    setPending(true);
    setProblem(null);
    const answer = await onCast(option);
    setPending(false);
    // A vote that was answered before is already counted, so telling it again is the answer.
    if (!answer.ok && answer.reason !== 'already') setProblem(answer.reason);
  };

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
      {open ? (
        <>
          <p className="vote-notice" data-mode={vote.mode}>
            {zones ? es.vote.publicNotice : es.vote.anonymousNotice}
          </p>
          {zones ? (
            <Zones vote={vote} standing={standing} onGo={onGo}>
              {facilitating && endButton}
            </Zones>
          ) : voted ? (
            <Answered vote={vote} present={present} />
          ) : (
            <Buttons vote={vote} present={present} pending={pending} onCast={cast} />
          )}
          {!zones && <p className="vote-fineprint">{`${es.vote.fineprintAnonymous} ${es.vote.fineprint}`}</p>}
        </>
      ) : (
        <Results vote={vote} />
      )}
      {facilitating && !inline && (
        <div className="vote-actions">
          {open ? (
            endButton
          ) : (
            <button type="button" className="small-button" aria-disabled={pending} onClick={() => void run(onDismiss)}>
              {es.vote.dismiss}
            </button>
          )}
        </div>
      )}
      <p role="alert" className="problem empty:hidden">
        {problem && es.vote.problems[problem]}
      </p>
    </section>
  );
}

function Zones({ vote, standing, onGo, children }: { vote: VoteView; standing: ZoneStanding; onGo: (option: number) => void; children?: ReactNode }) {
  const here = vote.options[standing.mine];
  return (
    <>
      <ul aria-label={es.vote.zones.group} className="vote-zones">
        {vote.options.map((label, index) => (
          <li key={index} className="vote-zone" data-here={standing.mine === index || undefined}>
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
        <p role="status" className="vote-here">
          {here ? es.vote.zones.here(here) : es.vote.zones.outside}
        </p>
        {children}
      </div>
    </>
  );
}

function Buttons({ vote, present, pending, onCast }: { vote: VoteView; present: number; pending: boolean; onCast: (option: number) => void }) {
  return (
    <>
      <div role="group" aria-label={es.vote.anonymous.group} className="vote-answers">
        {vote.options.map((label, index) => (
          <button key={index} type="button" className="vote-answer" aria-disabled={pending} onClick={() => onCast(index)}>
            <span className="vote-swatch" style={{ background: ZONE_SWATCHES[index] }} aria-hidden />
            {label}
          </button>
        ))}
      </div>
      <Progress vote={vote} present={present} />
    </>
  );
}

function Answered({ vote, present }: { vote: VoteView; present: number }) {
  return (
    <>
      <p role="status" className="vote-voted">
        {es.vote.anonymous.voted}
      </p>
      <Progress vote={vote} present={present} />
    </>
  );
}

/** How many answered, and never how they split. It is not a live region: it changes with every vote, and reading each change aloud would bury everything else. */
function Progress({ vote, present }: { vote: VoteView; present: number }) {
  return (
    <p className="vote-progress" aria-live="off">
      {es.vote.anonymous.progress(vote.answered, Math.max(present, vote.answered))}
      {vote.answered < VOTE_MIN_ANONYMOUS && ` ${es.vote.needMore}`}
    </p>
  );
}

function Results({ vote }: { vote: VoteView }) {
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
            <li key={index} className="vote-bar" data-leading={(count === most && count > 0) || undefined}>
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
