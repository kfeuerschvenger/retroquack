import type { ArchivedVote, VoteView } from '@retroquack/shared';
import { es } from './es.ts';

/** The tint of each zone as the office draws it, so that a swatch in the interface matches the floor. */
export const ZONE_SWATCHES = ['#1f78e0', '#468a47', '#f0a826', '#c0507e'] as const;

/** What an ended vote came to, in one sentence: the option that leads, a tie, nobody, or that too few people voted for the result to be shown. */
export function voteOutcome(vote: VoteView): string {
  const { totals, options } = vote;
  if (!totals) {return es.vote.outcome.hidden;}
  const most = Math.max(0, ...totals);
  if (most === 0) {return es.vote.outcome.none;}
  const leading = options.filter((_option, index) => totals[index] === most);
  const [first] = leading;
  return leading.length === 1 && first ? es.vote.outcome.leading(first, most) : es.vote.outcome.tie(leading, most);
}

/**
 * What the vote on show came to for each note that it was about, by note id, once it ended. A vote about one note tallies both answers on it, and a vote with one option per note tallies each option on its own note.
 */
export function voteTallies(vote: VoteView | null): Map<string, string> {
  const tallies = new Map<string, string>();
  if (vote?.status !== 'ended' || !vote.totals) {return tallies;}
  const { totals, options, noteIds } = vote;
  const [only] = noteIds;
  if (noteIds.length === 1 && only !== undefined && only !== '') {
    tallies.set(only, options.map((option, index) => `${option} ${totals[index] ?? 0}`).join(' · '));
  } else if (noteIds.length > 1 && noteIds.length === options.length) {
    for (const [index, id] of noteIds.entries()) {tallies.set(id, es.vote.tally.votes(totals[index] ?? 0));}
  }
  return tallies;
}

/** What the votes of a closed retro came to for each note that they were about. A note that two votes were about keeps the answer of the later one. */
export function archivedTallies(votes: readonly ArchivedVote[]): Map<string, string> {
  const tallies = new Map<string, string>();
  for (const { id, question, mode, options, noteIds, totals, answered, eligible } of votes) {
    for (const [noteId, tally] of voteTallies({ id, question, mode, options, noteIds, status: 'ended', answered, totals, eligible, saved: true })) {tallies.set(noteId, tally);}
  }
  return tallies;
}
