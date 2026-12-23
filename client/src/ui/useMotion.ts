import { useSyncExternalStore } from 'react';
import { motionSetting, reducedMotion, subscribeMotion, type MotionSetting } from '../net/motionSetting.ts';

/** The setting of this browser, for the control that changes it. */
export function useMotionSetting(): MotionSetting {
  return useSyncExternalStore(subscribeMotion, motionSetting);
}

/** Whether movement is to be kept to a minimum. Components ask here and never ask the system themselves. */
export function useReducedSetting(): boolean {
  return useSyncExternalStore(subscribeMotion, reducedMotion);
}
