import { CHAIRS, type ChairId } from './layout.ts';

/**
 * The bridge to the pages of 0.17.0, which stay usable while they stay open. Such a page knows a single chair, this one: it reads `chair` of the room state, sends `ride` without naming a chair, loads the single pictures of the purple chair and the splats of the throws that `tools/pixelart/office.py` still writes, and does not send `knowsLaterState` when it enters, so it receives nothing that is behind `view()`.
 *
 * The same pages load by name the pictures of the stopped clock and of the still water cooler, which the office of this version does not draw.
 *
 * The bridge can go once 0.17.1 is deployed and no page of 0.17.0 is left, which is with the release after 0.17.1: remove this constant, the default of the chair in `ride` and all those pictures, and declare `chair` of the state as `t.ref(ChairState).deprecated(false)`. The field keeps its place there, because a page decodes by position and without it the pages of 0.17.1 would read every later field as another. Without the `false` the server does not start. The view and its flag stay, for the state behind them.
 */
export const LEGACY_CHAIR: ChairId = 'purpleChair';

/** The chair that a person sits on, or nothing while they walk. It allocates nothing, so it can be asked on every frame. */
export function chairRiddenBy(chairs: { get: (id: ChairId) => { rider: string } | undefined } | undefined, session: string): ChairId | undefined {
  for (const { id } of CHAIRS) {
    if (chairs?.get(id)?.rider === session) {return id;}
  }
  return undefined;
}
