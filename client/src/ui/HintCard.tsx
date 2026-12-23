import { motion } from 'motion/react';
import type { HintId } from '../net/seenHints.ts';
import { es } from './es.ts';
import { useReducedSetting } from './useMotion.ts';

/** How far, in pixels, a hint rises into place as it enters and sinks as it leaves. */
const HINT_RISE = 12;

interface Props {
  id: HintId;
  /** The hint of the office floats above the emotes, and the one of the board sits at the bottom of the board. */
  placement: 'office' | 'board';
  onSkip: (id: HintId) => void;
  onSkipAll: () => void;
}

/** One onboarding hint on a sticky note, with the two ways to get rid of it for good. */
export function HintCard({ id, placement, onSkip, onSkipAll }: Readonly<Props>) {
  const rise = useReducedSetting() ? 0 : HINT_RISE;
  return (
    <motion.div
      role="note"
      aria-label={es.hint.label}
      data-hint={id}
      className={placement === 'office' ? 'hint' : 'hint hint-board'}
      initial={{ opacity: 0, y: rise }}
      animate={{ opacity: 1, y: 0, transition: { delay: placement === 'office' ? 0.6 : 0.3 } }}
      exit={{ opacity: 0, y: rise }}
    >
      <p>{es.hint[id]}</p>
      <div className="hint-actions">
        <button type="button" onClick={() => onSkip(id)}>
          {es.hint.skip}
        </button>
        <button type="button" onClick={onSkipAll}>
          {es.hint.skipAll}
        </button>
      </div>
    </motion.div>
  );
}
