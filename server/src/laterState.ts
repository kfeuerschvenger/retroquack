import { RESIDENT_DUCK_ID, StateView, type OfficeRoomState } from '@retroquack/shared';

/**
 * What the pages that know the state added after 0.17.0 receive on top of what everybody receives. All of them share the view, so that it is encoded once for all. What is behind `view()` is added to it here, and a list that gets items later adds each of them to it. A view shows a field of an item of a map only once that item was added, so the resident duck, which never leaves, is added for its nap.
 */
export function laterStateView({ chairs, floorMarks, ducks }: OfficeRoomState): StateView {
  const view = new StateView();
  const resident = ducks.get(RESIDENT_DUCK_ID);
  if (resident) {view.add(resident);}
  for (const seat of chairs.values()) {view.add(seat);}
  for (const mark of floorMarks.values()) {view.add(mark);}
  return view;
}
