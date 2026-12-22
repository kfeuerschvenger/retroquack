import { REFUSAL, type RetroAction } from '@retroquack/shared';
import type { NoteBoard } from './NoteBoard.ts';
import type { OfficeDeps } from './OfficeDeps.ts';
import type { Peer } from './Peer.ts';
import type { PhaseChange, RetroDirector } from './RetroDirector.ts';
import type { VoteBooth } from './VoteBooth.ts';

/** Who may ask for things about the retro. */
export interface Facilitation {
  holds(session: string): boolean;
}

/**
 * The requests of the facilitator about the retro, and what follows a change of retro or phase. A request is answered first, and what each person may read again follows, so the answer never arrives behind the news that it caused.
 */
export class RetroDesk {
  private readonly deps: Pick<OfficeDeps, 'afterClose'>;
  private readonly facilitation: Facilitation;
  private readonly director: RetroDirector;
  private readonly notes: NoteBoard;
  private readonly votes: VoteBooth;
  /** The changes of retro and phase that a request of the facilitator made while it runs, or `null` when none runs. */
  private held: PhaseChange[] | null = null;

  constructor(deps: Pick<OfficeDeps, 'afterClose'>, facilitation: Facilitation, director: RetroDirector, notes: NoteBoard, votes: VoteBooth) {
    this.deps = deps;
    this.facilitation = facilitation;
    this.director = director;
    this.notes = notes;
    this.votes = votes;
  }

  /** Runs a request about the retro for the facilitator, and refuses it for anybody else. */
  facilitated(client: Peer, action: RetroAction, run: () => number | undefined): void {
    const held: PhaseChange[] = [];
    this.held = held;
    let code: number | undefined;
    try {
      code = this.facilitation.holds(client.sessionId) ? run() : REFUSAL.notFacilitator;
    } finally {
      this.held = null;
    }
    client.send('retroAnswer', code === undefined ? { action, ok: true } : { action, ok: false, code });
    for (const change of held) {this.settle(change);}
  }

  /** Closes the retro. A vote that is still running ends first and is stored with the retro, because once the retro is closed it takes no more votes. */
  close(): number | undefined {
    if (this.director.closable) {this.votes.end();}
    return this.director.close();
  }

  /** The director says that the retro or its phase changed. Inside a request of the facilitator it waits for the answer to leave first, and anywhere else it is settled at once. */
  phaseChanged(change: PhaseChange): void {
    if (this.held) {this.held.push(change);}
    else {this.settle(change);}
  }

  /** What each person may read depends on the retro and its phase, so a change of either tells everybody again. */
  private settle({ reason }: PhaseChange): void {
    this.votes.settle();
    this.notes.reset();
    if (reason === 'closed') {this.deps.afterClose?.();}
  }
}
