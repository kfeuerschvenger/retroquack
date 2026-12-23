import { MotionConfig } from 'motion/react';
import type { ReactNode } from 'react';
import type { MotionSetting } from '../net/motionSetting.ts';
import { useMotionSetting } from './useMotion.ts';

/** What the animation library is told for each setting. */
const LIBRARY = { system: 'user', full: 'never', reduced: 'always' } as const satisfies Record<MotionSetting, string>;

/** Makes the animation library follow the setting. */
export function MotionRoot({ children }: Readonly<{ children: ReactNode }>) {
  return <MotionConfig reducedMotion={LIBRARY[useMotionSetting()]}>{children}</MotionConfig>;
}
