import type { ArchivedBoard, ArchivedBoardAnswer, ArchiveList } from '@retroquack/shared';

/** Why a board is not on screen: the archive no longer has it, or the office did not answer. */
export type ArchiveFailure = 'absent' | 'unavailable';

export interface ArchiveState {
  /** The closed retros, or null until the office answers. */
  list: ArchiveList | null;
  /** The list could not be had. */
  listFailed: boolean;
  /** The boards that were opened. A closed board never changes, so one stays here for as long as the page lives. */
  boards: Readonly<Record<string, ArchivedBoard>>;
  /** The boards that could not be opened, and why. */
  failures: Readonly<Record<string, ArchiveFailure>>;
  /** The boards that were asked for and have not come yet. */
  loading: readonly string[];
}

type Send = (type: string, payload: object) => void;

const NOTHING: ArchiveState = { list: null, listFailed: false, boards: {}, failures: {}, loading: [] };
const ANSWER_TIMEOUT_MS = 10_000;
/** A little more than the interval at which the office takes a request of the same kind. */
const RETRY_MS = 150;

/** A copy of the failures without the one of a board. */
function without(failures: ArchiveState['failures'], id: string): ArchiveState['failures'] {
  return Object.fromEntries(Object.entries(failures).filter(([key]) => key !== id));
}

/**
 * The closed retros that this browser has been told about. It asks the office for the list and for one board at a time, and keeps what it gets. Nothing here is written to the page storage: the archive is read from the office each time the page loads.
 */
export class ArchiveBook {
  private readonly send: Send;
  private snapshot: ArchiveState = NOTHING;
  private readonly listeners = new Set<() => void>();
  /** The boards whose request was refused for coming too soon and was made again. */
  private readonly asked = new Set<string>();
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();

  constructor(send: Send) {
    this.send = send;
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = (): ArchiveState => this.snapshot;

  /** Asks for the list of closed retros again, which is what a folder that opens wants: a retro may have closed since the last time. */
  refresh(): void {
    this.set({ listFailed: false });
    this.send('requestArchive', {});
    this.watch('list', () => this.set({ listFailed: true }));
    // The office drops a list that is asked for twice in a moment, so a list that has not come is asked for once more.
    this.timers.set('list-again', setTimeout(() => this.send('requestArchive', {}), RETRY_MS));
  }

  /** Asks for the board of a closed retro, unless it is here or on its way. */
  open(id: string): void {
    const { boards, loading } = this.snapshot;
    if (boards[id] || loading.includes(id)) return;
    this.set({ failures: without(this.snapshot.failures, id), loading: [...loading, id] });
    this.asked.delete(id);
    this.send('requestArchivedBoard', { id });
    this.watch(id, () => this.fail(id, 'unavailable'));
  }

  /** Asks again for a board that could not be had. */
  retry(id: string): void {
    this.open(id);
  }

  applyList(list: ArchiveList): void {
    this.unwatch('list');
    this.unwatch('list-again');
    // A board is kept only while the list still says that it closed when it did, so what is shown is always what the office closed.
    const closedAt = new Map(list.retros.map((entry) => [entry.id, entry.closedAt]));
    const boards = Object.fromEntries(Object.entries(this.snapshot.boards).filter(([id, board]) => closedAt.get(id) === board.closedAt));
    this.set({ list, listFailed: false, boards });
  }

  applyBoard(answer: ArchivedBoardAnswer): void {
    if (!answer.ok && answer.reason === 'throttled') {
      // A request that came too soon is made once more after a moment. Only a second refusal is a failure.
      if (this.asked.has(answer.id)) return this.fail(answer.id, 'unavailable');
      this.asked.add(answer.id);
      this.unwatch(answer.id);
      this.timers.set(answer.id, setTimeout(() => {
        this.send('requestArchivedBoard', { id: answer.id });
        this.watch(answer.id, () => this.fail(answer.id, 'unavailable'));
      }, RETRY_MS));
      return;
    }
    if (answer.ok) {
      this.unwatch(answer.board.id);
      const failures = without(this.snapshot.failures, answer.board.id);
      this.set({ boards: { ...this.snapshot.boards, [answer.board.id]: answer.board }, failures, loading: this.snapshot.loading.filter((id) => id !== answer.board.id) });
    } else {
      this.fail(answer.id, answer.reason === 'absent' ? 'absent' : 'unavailable');
    }
  }

  private fail(id: string, reason: ArchiveFailure): void {
    this.unwatch(id);
    this.set({ failures: { ...this.snapshot.failures, [id]: reason }, loading: this.snapshot.loading.filter((other) => other !== id) });
  }

  /** Gives up on an answer that does not come, so that a folder never waits for ever. */
  private watch(key: string, onTimeout: () => void): void {
    this.unwatch(key);
    this.timers.set(key, setTimeout(onTimeout, ANSWER_TIMEOUT_MS));
  }

  private unwatch(key: string): void {
    clearTimeout(this.timers.get(key));
    this.timers.delete(key);
  }

  private set(change: Partial<ArchiveState>): void {
    this.snapshot = { ...this.snapshot, ...change };
    this.listeners.forEach((listener) => listener());
  }
}
