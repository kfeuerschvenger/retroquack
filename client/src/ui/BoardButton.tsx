import type { OfficeBridge } from '../bridge/officeBridge.ts';
import { es } from './es.ts';

/** The button of the board that is always on screen, for anyone who would rather not walk to it. */
export function BoardButton({ bridge }: Readonly<{ bridge: OfficeBridge }>) {
  return (
    <button type="button" className="board-button" onClick={() => bridge.emit('open', 'board')}>
      {es.board.open}
    </button>
  );
}
