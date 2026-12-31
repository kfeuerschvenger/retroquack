import { isCovered, MarkState, THROW_MARK_MAX, type OfficeRoomState, type Point, type ThrowKind } from '@retroquack/shared';

/** A mark that a throw leaves when it lands. */
export interface Landing extends Point {
  id: number;
  kind: ThrowKind;
}

/**
 * The marks on the floor, kept in the room state. `reveal` shows a new one to the pages that may receive it, which are those that know the later state.
 */
export class FloorMarks {
  private readonly state: OfficeRoomState;
  private readonly reveal: (mark: MarkState) => void;
  private lastId = 0;

  constructor(state: OfficeRoomState, reveal: (mark: MarkState) => void) {
    this.state = state;
    this.reveal = reveal;
  }

  /** The mark that a throw coming to rest at a point is going to leave, or none where furniture would hide it. Its id is known from the start, so that each browser can tell which mark is that of a throw it draws. */
  reserve(kind: ThrowKind, point: Point): Landing | null {
    if (isCovered(point)) {return null;}
    this.lastId += 1;
    return { id: this.lastId, kind, x: point.x, y: point.y };
  }

  add(landing: Landing): void {
    const { floorMarks } = this.state;
    // The map keeps the order in which the marks were added, so its first is the oldest.
    for (const oldest of floorMarks.keys()) {
      if (floorMarks.size < THROW_MARK_MAX) {break;}
      floorMarks.delete(oldest);
    }
    const mark = new MarkState(landing);
    floorMarks.set(String(landing.id), mark);
    this.reveal(mark);
  }

  clear(): void {
    this.state.floorMarks.clear();
  }
}
