import { GOOSE_DOOR, WALK_SPEED, walkPath, type Floor, type Point } from '@retroquack/shared';

/** Far faster than a dashing duck, so that no duck gets away. */
const SPEED = 330;
/** How long it stands honking at the door before it charges. */
const ARRIVAL_SECONDS = 0.6;
/** How far what it chases has to move from where the path leads before it looks for the way again. Finding a path is the costly part, so it is not done on every tick. */
const REPATH_DISTANCE = 40;

/** Moves the goose: in through its door, after whatever it is given to chase, and back to the door when there is nothing left. */
export class GooseBrain {
  position: Point = GOOSE_DOOR;
  private readonly floor: Floor;
  private path: Point[] = [];
  private rest = ARRIVAL_SECONDS;
  /** Where the path leads. */
  private heading: Point = GOOSE_DOOR;

  constructor(floor: Floor) {
    this.floor = floor;
  }

  /** Whether it stands at its door. */
  get atDoor(): boolean {
    return this.position.x === GOOSE_DOOR.x && this.position.y === GOOSE_DOOR.y;
  }

  /** Walks towards the prey, or towards the door without one. */
  update(seconds: number, prey: Point | null): void {
    this.rest -= seconds;
    if (this.rest > 0) {return;}
    const goal = prey ?? GOOSE_DOOR;
    if (this.path.length === 0 || Math.hypot(goal.x - this.heading.x, goal.y - this.heading.y) > REPATH_DISTANCE) {
      this.heading = goal;
      this.path = this.floor.findPath(this.position, goal);
    }
    const walk = walkPath(this.position, this.path, (seconds * SPEED) / WALK_SPEED);
    this.position = walk.position;
    this.path = walk.path;
  }
}
