export interface Point {
  x: number;
  y: number;
}

/** A solid area on the floor, in world pixels. */
export interface Obstacle {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Bounds {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

const CELL = 8;
/** How deep a point may sink into an edge, which absorbs the rounding of a walk that follows it. */
const SKIN = 1e-6;
const DIAGONAL = Math.SQRT2;
const NEIGHBOURS = [
  [1, 0, 1],
  [-1, 0, 1],
  [0, 1, 1],
  [0, -1, 1],
  [1, 1, DIAGONAL],
  [1, -1, DIAGONAL],
  [-1, 1, DIAGONAL],
  [-1, -1, DIAGONAL],
] as const;

/** The state of one A* search: the cheapest known cost of each cell, how it was reached, and the cells already settled or still to visit. */
interface Search {
  cost: Map<number, number>;
  previous: Map<number, number>;
  closed: Set<number>;
  open: OpenCells;
}

interface Entry {
  cell: number;
  total: number;
  /** When the cell was first opened, which breaks a tie. */
  order: number;
}

const comesBefore = (a: Entry, b: Entry): boolean => a.total < b.total || (a.total === b.total && a.order < b.order);

/** The cells still to visit, as a binary heap with the lowest estimated total first. A cell that is reached more cheaply is added again, and the search skips the dearer entry once the cell is closed. */
class OpenCells {
  private readonly heap: Entry[] = [];
  private readonly orders = new Map<number, number>();

  add(cell: number, total: number): void {
    let order = this.orders.get(cell);
    if (order === undefined) {
      order = this.orders.size;
      this.orders.set(cell, order);
    }
    const entry = { cell, total, order };
    let index = this.heap.length;
    while (index > 0) {
      const parent = Math.floor((index - 1) / 2);
      if (!comesBefore(entry, this.heap[parent])) {break;}
      this.heap[index] = this.heap[parent];
      index = parent;
    }
    this.heap[index] = entry;
  }

  /** Takes out the first cell, or -1 when none is left. */
  take(): number {
    const [first] = this.heap;
    const last = this.heap.pop();
    if (!first || !last) {return -1;}
    if (this.heap.length > 0) {this.sink(last);}
    return first.cell;
  }

  /** Puts an entry at the top and moves it down to its place. */
  private sink(entry: Entry): void {
    const { length } = this.heap;
    let index = 0;
    let child = 1;
    while (child < length) {
      if (child + 1 < length && comesBefore(this.heap[child + 1], this.heap[child])) {child += 1;}
      if (!comesBefore(this.heap[child], entry)) {break;}
      this.heap[index] = this.heap[child];
      index = child;
      child = index * 2 + 1;
    }
    this.heap[index] = entry;
  }
}

/**
 * The walkable floor. Characters are treated as a point, so every obstacle is grown by half the size of their feet.
 */
export class Floor {
  private readonly solids: Obstacle[];
  private readonly columns: number;
  private readonly rows: number;
  private readonly bounds: Bounds;

  constructor(bounds: Bounds, obstacles: readonly Obstacle[], halfWidth = 10, halfHeight = 4) {
    this.bounds = bounds;
    this.solids = obstacles.map((o) => ({
      x: o.x - halfWidth,
      y: o.y - halfHeight,
      width: o.width + halfWidth * 2,
      height: o.height + halfHeight * 2,
    }));
    this.columns = Math.floor((bounds.right - bounds.left) / CELL) + 1;
    this.rows = Math.floor((bounds.bottom - bounds.top) / CELL) + 1;
  }

  isFree(x: number, y: number): boolean {
    const { left, top, right, bottom } = this.bounds;
    // Written so that a NaN, which fails every comparison, counts as outside.
    if (!(x >= left && x <= right && y >= top && y <= bottom)) {return false;}
    return !this.solids.some((o) => x > o.x + SKIN && x < o.x + o.width - SKIN && y > o.y + SKIN && y < o.y + o.height - SKIN);
  }

  /** Moves from a free point by a step, sliding along whatever blocks one of the axes. */
  slide(from: Point, dx: number, dy: number): Point {
    const x = this.isFree(from.x + dx, from.y) ? from.x + dx : from.x;
    const y = this.isFree(x, from.y + dy) ? from.y + dy : from.y;
    return { x, y };
  }

  /** The free point closest to a target, which may be inside furniture. */
  nearestFree(target: Point): Point {
    if (this.isFree(target.x, target.y)) {return target;}
    let best: Point = target;
    let shortest = Infinity;
    for (let index = 0; index < this.columns * this.rows; index += 1) {
      const point = this.pointAt(index);
      const distance = Math.hypot(point.x - target.x, point.y - target.y);
      if (distance < shortest && this.isFree(point.x, point.y)) {
        best = point;
        shortest = distance;
      }
    }
    return best;
  }

  /**
   * Finds a short path around the furniture. Returns the points to visit after `from`, or an empty list when there is no way.
   */
  findPath(from: Point, to: Point): Point[] {
    const goal = this.nearestFree(to);
    if (this.isClear(from, goal)) {return [goal];}
    const start = this.cellNear(from);
    const end = this.cellNear(goal);
    if (start < 0 || end < 0) {return [];}

    const search: Search = { cost: new Map([[start, 0]]), previous: new Map(), closed: new Set(), open: new OpenCells() };
    search.open.add(start, this.distance(start, end));
    for (let current = search.open.take(); current >= 0; current = search.open.take()) {
      if (search.closed.has(current)) {continue;}
      if (current === end) {return this.simplify(from, this.trace(search.previous, end), goal);}
      search.closed.add(current);
      this.expand(search, current, end);
    }
    return [];
  }

  /** Opens the neighbours of a cell that can be reached more cheaply through it. */
  private expand({ cost, previous, closed, open }: Search, current: number, end: number): void {
    const column = current % this.columns;
    const row = Math.floor(current / this.columns);
    for (const [dx, dy, length] of NEIGHBOURS) {
      const next = this.index(column + dx, row + dy);
      if (next < 0 || closed.has(next) || !this.isCellFree(next) || !this.canStep(column, row, dx, dy)) {continue;}
      const total = (cost.get(current) ?? Infinity) + length;
      if (total < (cost.get(next) ?? Infinity)) {
        cost.set(next, total);
        previous.set(next, current);
        open.add(next, total + this.distance(next, end));
      }
    }
  }

  /** A diagonal step is allowed only when both sides are free, so nobody cuts through a corner. */
  private canStep(column: number, row: number, dx: number, dy: number): boolean {
    if (dx === 0 || dy === 0) {return true;}
    return this.isCellFree(this.index(column + dx, row)) && this.isCellFree(this.index(column, row + dy));
  }

  /** Whether a straight walk between two points touches nothing. Every point of a clear walk is free. */
  isClear(a: Point, b: Point): boolean {
    return this.isFree(a.x, a.y) && this.isFree(b.x, b.y) && !this.solids.some((solid) => crosses(a, b, solid));
  }

  private index(column: number, row: number): number {
    const outsideColumns = column < 0 || column >= this.columns;
    const outsideRows = row < 0 || row >= this.rows;
    return outsideColumns || outsideRows ? -1 : row * this.columns + column;
  }

  private pointAt(index: number): Point {
    return { x: this.bounds.left + (index % this.columns) * CELL, y: this.bounds.top + Math.floor(index / this.columns) * CELL };
  }

  private isCellFree(index: number): boolean {
    if (index < 0) {return false;}
    const { x, y } = this.pointAt(index);
    return this.isFree(x, y);
  }

  private distance(a: number, b: number): number {
    const p = this.pointAt(a);
    const q = this.pointAt(b);
    return Math.hypot(p.x - q.x, p.y - q.y) / CELL;
  }

  /** The closest cell that can be reached from a point in a straight line. */
  private cellNear(point: Point): number {
    const column = Math.round((point.x - this.bounds.left) / CELL);
    const row = Math.round((point.y - this.bounds.top) / CELL);
    let best = -1;
    let shortest = Infinity;
    for (let dy = -2; dy <= 2; dy += 1) {
      for (let dx = -2; dx <= 2; dx += 1) {
        const index = this.index(column + dx, row + dy);
        if (!this.isCellFree(index)) {continue;}
        const cell = this.pointAt(index);
        const distance = Math.hypot(cell.x - point.x, cell.y - point.y);
        if (distance < shortest && this.isClear(point, cell)) {
          best = index;
          shortest = distance;
        }
      }
    }
    return best;
  }

  private trace(previous: Map<number, number>, end: number): Point[] {
    const points: Point[] = [];
    for (let index: number | undefined = end; index !== undefined; index = previous.get(index)) {points.unshift(this.pointAt(index));}
    return points;
  }

  /** Drops the points that a straight walk can skip, which removes the zigzag of the grid. */
  private simplify(from: Point, cells: Point[], goal: Point): Point[] {
    const points = [...cells, goal];
    const result: Point[] = [];
    let current = from;
    let index = 0;
    while (index < points.length) {
      let furthest = index;
      for (let next = points.length - 1; next > index; next -= 1) {
        if (this.isClear(current, points[next])) {
          furthest = next;
          break;
        }
      }
      current = points[furthest];
      result.push(current);
      index = furthest + 1;
    }
    return result;
  }
}

/** Whether a segment enters a rectangle. It compares the stretches of the segment that lie between each pair of opposite sides. */
function crosses(a: Point, b: Point, solid: Obstacle): boolean {
  const margin = SKIN / 2;
  let enter = 0;
  let leave = 1;
  for (const [start, end, low, high] of [
    [a.x, b.x, solid.x + margin, solid.x + solid.width - margin],
    [a.y, b.y, solid.y + margin, solid.y + solid.height - margin],
  ]) {
    const length = end - start;
    if (length === 0) {
      if (start <= low || start >= high) {return false;}
      continue;
    }
    const first = (low - start) / length;
    const second = (high - start) / length;
    enter = Math.max(enter, Math.min(first, second));
    leave = Math.min(leave, Math.max(first, second));
  }
  return enter < leave;
}
