import type { OfficeRoomState, ServerMessages } from '@retroquack/shared';
import type { Archive } from '../Archive.ts';
import type { ChaosDesk } from '../ChaosDesk.ts';
import type { CoffeeBar } from '../CoffeeBar.ts';
import type { DuckPond } from '../DuckPond.ts';
import type { FacilitatorRole } from '../FacilitatorRole.ts';
import type { FeedbackDesk } from '../FeedbackDesk.ts';
import type { MoveGuard } from '../MoveGuard.ts';
import type { NoteBoard } from '../NoteBoard.ts';
import type { OfficeChairs } from '../OfficeChairs.ts';
import type { OfficeDeps } from '../OfficeDeps.ts';
import type { RetroDesk } from '../RetroDesk.ts';
import type { RetroDirector } from '../RetroDirector.ts';
import type { Throttles } from '../Throttles.ts';
import type { Throwables } from '../Throwables.ts';
import type { VoteBooth } from '../VoteBooth.ts';

/** What the room keeps about each connection. */
export interface Guest {
  guard: MoveGuard;
  /** Where the connection came from, which counts the failed facilitator keys. */
  address: string;
  /** How many notes this connection made in a retro. It is only a number: no note is tied to it, and it goes with the connection. */
  written: { retro: string; count: number };
}

/** Everything that the handlers of a feature may reach. A feature module takes this and returns the handlers of its own messages, so adding a message touches one module and the map of messages in the protocol. */
export interface RoomContext {
  readonly deps: OfficeDeps;
  readonly state: OfficeRoomState;
  readonly guests: Map<string, Guest>;
  readonly throttles: Throttles;
  readonly chaos: ChaosDesk;
  readonly ducks: DuckPond;
  readonly coffee: CoffeeBar;
  readonly chairs: OfficeChairs;
  readonly throwables: Throwables;
  readonly director: RetroDirector;
  readonly retro: RetroDesk;
  readonly notes: NoteBoard;
  readonly votes: VoteBooth;
  readonly archive: Archive;
  readonly role: FacilitatorRole;
  readonly feedback: FeedbackDesk;
  /** Tells everybody in the room. */
  announce<K extends keyof ServerMessages>(type: K, payload: ServerMessages[K]): void;
}
