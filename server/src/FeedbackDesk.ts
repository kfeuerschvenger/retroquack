import { FEEDBACK_PAGE, type FeedbackItem, type FeedbackRefusal, type FeedbackRequest, type ServerMessages } from '@retroquack/shared';
import { log } from './log.ts';
import type { OfficeDeps } from './OfficeDeps.ts';
import type { FeedbackRecord } from './storage/FeedbackStore.ts';
import type { Throttle, Throttles } from './Throttles.ts';
import { APP_VERSION } from './version.ts';

/** Writing an opinion takes minutes, so a second one within half a minute from the same connection is a script. */
const FEEDBACK_INTERVAL_MS = 30_000;
/** Opening the window asks for one page, and "Ver más" asks for the next. */
const FEEDBACK_LIST_INTERVAL_MS = 300;

/** What the desk needs of the room: where a connection came from, which counts the opinions of its address in a day. */
export interface DeskLink {
  /** The address of a connection, or nothing for one that is not in the room. */
  addressOf(session: string): string | undefined;
}

/** An opinion as it leaves the server, built field by field so that nothing else of the row can travel with it. */
function feedbackItem({ id, text, name, version, createdAt }: FeedbackRecord): FeedbackItem {
  return { id, text, name, version, createdAt };
}

/**
 * The suggestion box. An opinion is about the app, so it belongs to no retro and needs no facilitator, and it is open to everybody in every phase. Each method answers with the message to send back, and never sends it: the answer is for the person who asked and nobody else.
 */
export class FeedbackDesk {
  private readonly deps: Pick<OfficeDeps, 'storage' | 'feedbackLimiter'>;
  private readonly link: DeskLink;
  private readonly sendTurn: Throttle;
  private readonly listTurn: Throttle;

  constructor(deps: Pick<OfficeDeps, 'storage' | 'feedbackLimiter'>, throttles: Throttles, link: DeskLink) {
    this.deps = deps;
    this.link = link;
    this.sendTurn = throttles.limit('feedback', FEEDBACK_INTERVAL_MS);
    this.listTurn = throttles.limit('feedbackList', FEEDBACK_LIST_INTERVAL_MS);
  }

  /** Keeps an opinion with the version of the app, and nothing that says who sent it: not the session, not the address and not the character. The name is whatever the person typed, and it is shown with the opinion. A connection that is not in the room gets no answer. */
  send(session: string, request: FeedbackRequest): ServerMessages['feedbackAnswer'] | undefined {
    const address = this.link.addressOf(session);
    if (address === undefined) {return undefined;}
    const refuse = (reason: FeedbackRefusal): ServerMessages['feedbackAnswer'] => ({ action: 'send', ok: false, reason });
    const { storage, feedbackLimiter } = this.deps;
    if (!storage) {return refuse('unavailable');}
    // Both limits are only looked at first and spent once the opinion is kept, so that a full box or a failing disk costs the sender neither the wait nor a place in the day.
    if (!this.sendTurn.ready(session)) {return refuse('throttled');}
    if (!feedbackLimiter.allows(address)) {return refuse('daily');}
    let kept: FeedbackRecord | null;
    try {
      kept = storage.feedback.add({ text: request.text, name: request.name === '' ? null : request.name, version: APP_VERSION });
    } catch (error) {
      log.error('An opinion could not be stored', error);
      return refuse('unavailable');
    }
    if (!kept) {return refuse('full');}
    this.sendTurn.spend(session);
    feedbackLimiter.take(address);
    return { action: 'send', ok: true, opinion: feedbackItem(kept) };
  }

  /** One page of the opinions for a person in the office. The room is the only way to them, and it is reached with the team key. */
  list(session: string, before: number | null): ServerMessages['feedbackList'] {
    // A page is read from the database, so this is what keeps a script from asking for them all at once.
    if (!this.listTurn.take(session)) {return { ok: false, before, reason: 'throttled' };}
    const { storage } = this.deps;
    if (!storage) {return { ok: false, before, reason: 'unavailable' };}
    try {
      const { opinions, more } = storage.feedback.page(before, FEEDBACK_PAGE);
      return { ok: true, before, opinions: opinions.map(feedbackItem), more };
    } catch (error) {
      log.error('The opinions could not be read', error);
      return { ok: false, before, reason: 'unavailable' };
    }
  }
}
