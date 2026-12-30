/** One object as far as its turn to ask for attention goes. */
export interface Asker {
  readonly kind: string | undefined;
  readonly wasUsed: boolean;
}

/**
 * Objects of one kind ask for attention as one, so that three chairs show one arrow. A use of any of them quiets all, and of those that may be used the first in order shows it. An object without a kind answers for itself. It is filled again on each frame instead of made again.
 */
export class AttentionTurns {
  /** The kinds that get no turn any more in this frame. */
  private readonly quiet = new Set<string>();

  /** Starts a frame over all the objects, before any of them takes a turn: only the kinds of which one was used are quiet. */
  start(items: readonly Asker[]): void {
    this.quiet.clear();
    for (const { kind, wasUsed } of items) {
      if (kind && wasUsed) {this.quiet.add(kind);}
    }
  }

  /** Whether an object that may be used shows that it waits for its first use, which only one of a kind does in a frame. */
  take({ kind, wasUsed }: Asker): boolean {
    if (!kind) {return !wasUsed;}
    if (this.quiet.has(kind)) {return false;}
    this.quiet.add(kind);
    return true;
  }
}
