import { StateView, type OfficeRoomState } from '@retroquack/shared';

/**
 * What the pages that know the state added after 0.17.0 receive on top of what everybody receives. All of them share the view, so that it is encoded once for all. A list of the state behind `view()` is added to it here, and one that gets items later adds each of them to it.
 */
export function laterStateView({ chairs, floorMarks }: OfficeRoomState): StateView {
  const view = new StateView();
  for (const seat of chairs.values()) {view.add(seat);}
  for (const mark of floorMarks.values()) {view.add(mark);}
  return view;
}
