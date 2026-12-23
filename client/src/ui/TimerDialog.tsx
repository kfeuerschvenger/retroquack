import { TIMER_MAX_MINUTES, TIMER_MIN_MINUTES, TIMER_PRESETS } from '@retroquack/shared';
import { AnimatePresence, motion } from 'motion/react';
import { Dialog } from 'radix-ui';
import { useCallback, useEffect, useRef, useState, type SyntheticEvent } from 'react';
import { countdownRect } from './countdownRect.ts';
import { es } from './es.ts';
import { useReducedSetting } from './useMotion.ts';
import type { RetroActions } from './RetroControls.tsx';
import { useRequest } from './useRequest.ts';
import { BACKDROP, LANDING, landingOn, type Landing } from './windowMotion.ts';

/** The longest that a started timer is waited for, so that the window closes even if the state never says that it runs. */
const CLOCK_WAIT_MS = 500;

interface Props {
  open: boolean;
  /** Whether the state of the retro already has the timer, which is when its clock is on screen. */
  running: boolean;
  onStart: RetroActions['onStartTimer'];
  onClose: () => void;
}

/** The window that starts the timer. Once the timer runs it flies into the clock. Dismissing it closes it at once. */
export function TimerDialog({ open, running, onStart, onClose }: Readonly<Props>) {
  const still = useReducedSetting();
  const card = useRef<HTMLDivElement>(null);
  const [started, setStarted] = useState(false);
  const [landing, setLanding] = useState<Landing>('cut');
  const markStarted = useCallback(() => setStarted(true), []);

  // The answer can arrive after the window was dismissed, and there is nothing left to close then. Forgotten while rendering, so that it cannot close the next window.
  if (started && !open) {setStarted(false);}

  useEffect(() => {
    if (!started || !open) {return undefined;}
    const land = () => {
      setLanding(landingOn(card.current?.getBoundingClientRect() ?? null, countdownRect(), still));
      setStarted(false);
      onClose();
    };
    // The answer of the server arrives before the state that draws the clock.
    const timer = setTimeout(land, running ? 0 : CLOCK_WAIT_MS);
    return () => clearTimeout(timer);
  }, [started, open, running, still, onClose]);

  const changeOpen = useCallback(
    (next: boolean) => {
      if (next) {return;}
      setLanding('cut');
      onClose();
    },
    [onClose],
  );

  return (
    <Dialog.Root open={open} onOpenChange={changeOpen}>
      <AnimatePresence custom={landing}>
        {open && (
          <Dialog.Portal forceMount key="timer">
            <Dialog.Overlay asChild forceMount>
              <motion.div className="fixed inset-0 bg-[#271920]/45" variants={BACKDROP} custom={landing} exit="exit" />
            </Dialog.Overlay>
            <Dialog.Content asChild forceMount aria-describedby="timer-description">
              <motion.div ref={card} className="small-card" variants={LANDING} custom={landing} exit="exit">
                <TimerForm onStart={onStart} onDone={markStarted} />
              </motion.div>
            </Dialog.Content>
          </Dialog.Portal>
        )}
      </AnimatePresence>
    </Dialog.Root>
  );
}

function TimerForm({ onStart, onDone }: Readonly<{ onStart: RetroActions['onStartTimer']; onDone: () => void }>) {
  const [custom, setCustom] = useState('');
  const { run, pending: starting, message, fail } = useRequest(es.retro.problems);

  const start = async (minutes: number) => {
    if (starting) {return;}
    if (!Number.isInteger(minutes) || minutes < TIMER_MIN_MINUTES || minutes > TIMER_MAX_MINUTES) {
      fail('badMinutes');
      return;
    }
    if (await run(() => onStart(minutes))) {onDone();}
  };

  const submit = (event: SyntheticEvent) => {
    event.preventDefault();
    void start(custom.trim() === '' ? Number.NaN : Number(custom));
  };

  return (
    <div className="flex flex-col gap-3">
      <Dialog.Title className="font-display text-2xl font-bold">{es.retro.timerDialog.title}</Dialog.Title>
      <Dialog.Description id="timer-description" className="text-[#4b556b]">
        {es.retro.timerDialog.description}
      </Dialog.Description>
      <div className="flex flex-wrap gap-2">
        {TIMER_PRESETS.map((minutes) => (
          <button key={minutes} type="button" className="small-button" aria-disabled={starting} onClick={() => void start(minutes)}>
            {es.retro.timerDialog.preset(minutes)}
          </button>
        ))}
      </div>
      <form onSubmit={submit} noValidate className="flex flex-col gap-3">
        <label className="field">
          <span>{es.retro.timerDialog.custom}</span>
          <input type="number" inputMode="numeric" min={TIMER_MIN_MINUTES} max={TIMER_MAX_MINUTES} value={custom} onChange={(event) => setCustom(event.target.value)} />
        </label>
        <p role="alert" className="problem empty:hidden">
          {message}
        </p>
        <div className="flex justify-end gap-3">
          <Dialog.Close type="button" className="small-button">
            {es.retro.timerDialog.cancel}
          </Dialog.Close>
          <button type="submit" aria-disabled={starting} className="main-button">
            {es.retro.timerDialog.start}
          </button>
        </div>
      </form>
    </div>
  );
}
