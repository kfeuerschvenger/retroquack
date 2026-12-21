import type { ComponentType } from 'react';
import type { ScreenRect } from '../bridge/officeBridge.ts';
import type { WindowId } from '../objects/registry.ts';

/** What the host gives each window: whether it is open, the object that it comes out of, and what to do when it closes and when it is back inside the object. */
export interface WindowSlot {
  open: boolean;
  from: ScreenRect | undefined;
  onClose: () => void;
  onFiled: () => void;
}

type Loader = () => Promise<{ default: ComponentType<WindowSlot> }>;

/**
 * The window of every object that opens one, loaded the first time that it is needed. A window is a module that reads what it needs from the office context, so it takes nothing but its slot. An object that opens a window and has no line here does not compile.
 */
export const WINDOWS: Record<WindowId, Loader> = {
  board: () => import('./windows/BoardSlot.tsx').then((module) => ({ default: module.BoardSlot })),
  cabinet: () => import('./windows/ArchiveSlot.tsx').then((module) => ({ default: module.ArchiveSlot })),
  wardrobe: () => import('./windows/WardrobeSlot.tsx').then((module) => ({ default: module.WardrobeSlot })),
  news: () => import('./windows/NewsSlot.tsx').then((module) => ({ default: module.NewsSlot })),
  feedback: () => import('./windows/FeedbackSlot.tsx').then((module) => ({ default: module.FeedbackSlot })),
};
