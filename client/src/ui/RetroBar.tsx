import { isPrivateWriting, PHASES, type Phase, type ReadyMark } from '@retroquack/shared';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { recallRetroBarCollapsed, rememberRetroBarCollapsed } from '../net/retroBarCollapsed.ts';
import { formatClock, useCountdown, type RetroView } from '../net/useRetro.ts';
import { es } from './es.ts';
import { TimeAdded } from './TimeAdded.tsx';
import { useTimeAdded, type Added } from './useTimeAdded.ts';

/** How long the minimised pill stays highlighted after the phase changes. */
const CHANGE_CUE_MS = 4000;

interface Props {
  retro: RetroView;
  /** The time of the server, in milliseconds. */
  now: () => number;
  onMark: (mark: ReadyMark | 'none') => void;
  /** Whether this person facilitates, who sees the names behind the counts. */
  facilitating: boolean;
  /** Whether the connection is up and its state is current. */
  online?: boolean;
  /** The controls of the facilitator, drawn inside the same card. */
  children?: ReactNode;
}

/** The phase of the open retro for everybody, with the timer and the marks of private writing. Without an open retro it only holds the controls of the facilitator. */
export function RetroBar({ retro, now, onMark, facilitating, online = true, children }: Readonly<Props>) {
  const { phase } = retro;
  const remaining = useCountdown(retro.timerEndsAt, now);
  const [collapsed, setCollapsed] = useState(recallRetroBarCollapsed);
  const { timing, over } = timerOf(phase, remaining);
  const added = useTimeAdded(retro.id, retro.timerEndsAt, now, online);
  const [changed, setChanged] = useState(false);
  const previousPhase = useRef(phase);
  // Only a phase that differs from the one of the last render is a change: mounting, or folding the card, is not.
  useEffect(() => {
    if (previousPhase.current === phase) {return undefined;}
    previousPhase.current = phase;
    setChanged(true);
    const timer = setTimeout(() => setChanged(false), CHANGE_CUE_MS);
    return () => clearTimeout(timer);
  }, [phase]);

  const toggle = () => {
    rememberRetroBarCollapsed(!collapsed);
    setCollapsed(!collapsed);
  };

  return (
    <>
      <Announcements phase={phase} over={over} added={added} />
      {(phase || children) && (
        <section aria-label={es.retro.label} className="retro-bar" data-collapsed={collapsed || undefined}>
          {collapsed && <Pill phase={phase} timing={timing} over={over} changed={changed} />}
          {/* Kept in the page and only hidden, so the state of the controls and their dialogs survives a minimise. */}
          <div className="retro-body" hidden={collapsed}>
            {phase && <PhaseDetails retro={retro} phase={phase} remaining={remaining} onMark={onMark} facilitating={facilitating} />}
            {children}
          </div>
          {/* The same button in the same place of the tree in both states, so that it keeps the focus when it toggles. */}
          <button type="button" className="retro-toggle" aria-expanded={!collapsed} onClick={toggle}>
            <span className="sr-only">{es.retro.panel.toggle}</span>
            <svg aria-hidden viewBox="0 0 12 12" width="12" height="12" className="retro-toggle-icon">
              <path d="M2 8 L6 4 L10 8" fill="none" stroke="currentColor" strokeWidth="2" />
            </svg>
          </button>
        </section>
      )}
      {added && timing !== null && <TimeAdded key={added.serial} minutes={added.minutes} />}
    </>
  );
}

/** What the clock shows while people write privately, which is nothing in any other phase, and whether it ran out. */
function timerOf(phase: Phase | null, remaining: number | null): { timing: number | null; over: boolean } {
  const timing = isPrivateWriting(phase) ? remaining : null;
  return { timing, over: timing !== null && timing <= 0 };
}

/** The only things announced are a change of phase, time added to the timer and its end. These regions are always in the page, so that a change of their text is read once, expanded or not. */
function Announcements({ phase, over, added }: Readonly<{ phase: Phase | null; over: boolean; added: Added | null }>) {
  const announcement = phase ? `${es.retro.step(PHASES.indexOf(phase) + 1, PHASES.length)}: ${es.retro.phases[phase]}` : '';
  return (
    <>
      <output className="sr-only">{announcement}</output>
      {/* Always mounted and independent of the minimised state, so folding or unfolding the card never changes its text and the end of the timer is read once. */}
      <output className="sr-only">{over && es.retro.timer.over}</output>
      {/* A new element for each addition, so that two that read the same are both announced. */}
      <output className="sr-only">{added && <span key={added.serial}>{es.retro.timer.added(added.minutes)}</span>}</output>
    </>
  );
}

/** A change of phase is never missed while minimised: the pill is highlighted for a few seconds, with an outline that needs no motion. */
function Pill({ phase, timing, over, changed }: Readonly<{ phase: Phase | null; timing: number | null; over: boolean; changed: boolean }>) {
  return (
    <p className="retro-pill" data-over={over || undefined} data-changed={changed || undefined}>
      <span className="retro-pill-phase">{phase ? es.retro.phases[phase] : es.retro.panel.noRetro}</span>
      {timing !== null && (
        <span className="retro-pill-time" data-countdown aria-hidden>
          {formatClock(timing)}
        </span>
      )}
    </p>
  );
}

interface PhaseDetailsProps extends Pick<Props, 'retro' | 'onMark' | 'facilitating'> {
  phase: Phase;
  remaining: number | null;
}

/** The step, the phase and the title of the retro, and while people write privately the timer and the marks. */
function PhaseDetails({ retro, phase, remaining, onMark, facilitating }: Readonly<PhaseDetailsProps>) {
  return (
    <>
      <p className="retro-step">
        <span>{es.retro.step(PHASES.indexOf(phase) + 1, PHASES.length)}</span>
        {retro.sprint > 0 && <span> · {es.retro.sprint(retro.sprint)}</span>}
      </p>
      <h2 className="retro-phase">{es.retro.phases[phase]}</h2>
      <p className="retro-title">
        {retro.title}
        {retro.subtitle && <span className="retro-subtitle"> · {retro.subtitle}</span>}
      </p>
      {isPrivateWriting(phase) && (
        <>
          {remaining !== null && <Countdown remaining={remaining} />}
          <Marks retro={retro} onMark={onMark} facilitating={facilitating} />
        </>
      )}
    </>
  );
}

function Countdown({ remaining }: Readonly<{ remaining: number }>) {
  const over = remaining <= 0;
  return (
    <div className="retro-timer-box" data-over={over || undefined}>
      <p role="timer" className="retro-timer" data-countdown aria-label={over ? undefined : es.retro.timer.left(formatClock(remaining))}>
        <span aria-hidden>{formatClock(remaining)}</span>
      </p>
      {/* Only drawn here: the live region that announces the end sits outside the card. It warns and never blocks anybody. */}
      <p className="retro-over">{over && es.retro.timer.over}</p>
    </div>
  );
}

function Marks({ retro, onMark, facilitating }: Readonly<Pick<Props, 'retro' | 'onMark' | 'facilitating'>>) {
  const { mine, names } = retro;
  const toggle = (mark: ReadyMark) => onMark(mine === mark ? 'none' : mark);

  return (
    <fieldset aria-label={es.retro.marks.label} className="retro-marks min-w-0">
      <div className="flex flex-wrap gap-2">
        <button type="button" className="mark-button" aria-pressed={mine === 'ready'} onClick={() => toggle('ready')}>
          {es.retro.marks.ready}
        </button>
        <button type="button" className="mark-button" aria-pressed={mine === 'more'} onClick={() => toggle('more')}>
          {es.retro.marks.more}
        </button>
      </div>
      {/* Not a live region: the counts change whenever anybody clicks, and reading each change aloud would bury everything else. */}
      <p className="retro-counts" aria-live="off">
        <span>{es.retro.marks.readyCount(retro.readyCount)}</span>
        <span>{es.retro.marks.moreCount(retro.moreCount)}</span>
      </p>
      {facilitating && names && (
        <details className="retro-who">
          <summary>{es.retro.marks.who}</summary>
          <Names title={es.retro.marks.readyList} names={names.ready} />
          <Names title={es.retro.marks.moreList} names={names.more} />
          <Names title={es.retro.marks.waitingList} names={names.waiting} />
        </details>
      )}
    </fieldset>
  );
}

function Names({ title, names }: Readonly<{ title: string; names: string[] }>) {
  return (
    <p>
      <strong>{title}: </strong>
      {names.length > 0 ? names.join(', ') : es.retro.marks.none}
    </p>
  );
}
