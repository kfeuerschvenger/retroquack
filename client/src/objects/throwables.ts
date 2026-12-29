import { isPhase, isPrivateWriting, type ThrowKind } from '@retroquack/shared';
import { es } from '../ui/es.ts';

/** Why nothing can be thrown, in the words of its button, or null when it can. The server decides, and this only says what it will answer. */
export function throwRefusal(focus: boolean, phase: string): string | null {
  if (focus) {return es.chaos.refused.focus;}
  return isPhase(phase) && isPrivateWriting(phase) ? es.chaos.refused.writing : null;
}

/** The aim after the button of a kind is pressed: that kind, or none when it was already aimed. */
export const toggleAim = (current: ThrowKind | null, kind: ThrowKind): ThrowKind | null => (current === kind ? null : kind);
