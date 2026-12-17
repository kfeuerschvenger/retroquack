import { PHASES, type ReadyMark } from '@retroquack/shared';
import type { ReactNode } from 'react';
import { formatClock, useCountdown, type RetroView } from '../net/useRetro.ts';
import { es } from './es.ts';

interface Props {
  retro: RetroView;
  /** The time of the server, in milliseconds. */
  now: () => number;
  onMark: (mark: ReadyMark | 'none') => void;
  /** Whether this person facilitates, who sees the names behind the counts. */
  facilitating: boolean;
  /** The controls of the facilitator, drawn inside the same card. */
  children?: ReactNode;
}

/** The phase of the open retro for everybody, with the timer and the marks of private writing. Without an open retro it only holds the controls of the facilitator. */
export function RetroBar({ retro, now, onMark, facilitating, children }: Props) {
  const { phase } = retro;
  const remaining = useCountdown(retro.timerEndsAt, now);
  // The only things announced are a change of phase and the end of the timer. This region is always in the page, so that a change of its text is read once.
  const announcement = phase ? `${es.retro.step(PHASES.indexOf(phase) + 1, PHASES.length)}: ${es.retro.phases[phase]}` : '';

  return (
    <>
      <p role="status" className="sr-only">
        {announcement}
      </p>
      {(phase || children) && (
    <section aria-label={es.retro.label} className="retro-bar">
      {phase && (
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
          {phase === 'writing' && (
            <>
              {remaining !== null && <Countdown remaining={remaining} />}
              <Marks retro={retro} onMark={onMark} facilitating={facilitating} />
            </>
          )}
        </>
      )}
      {children}
    </section>
      )}
    </>
  );
}

function Countdown({ remaining }: { remaining: number }) {
  const over = remaining <= 0;
  return (
    <div className="retro-timer-box" data-over={over || undefined}>
      <p role="timer" className="retro-timer" aria-label={over ? undefined : es.retro.timer.left(formatClock(remaining))}>
        <span aria-hidden>{formatClock(remaining)}</span>
      </p>
      {/* A polite status, so that the end is announced once and the ticking never is. It warns and never blocks anybody. */}
      <p role="status" className="retro-over">
        {over && es.retro.timer.over}
      </p>
    </div>
  );
}

function Marks({ retro, onMark, facilitating }: Pick<Props, 'retro' | 'onMark' | 'facilitating'>) {
  const { mine, names } = retro;
  const toggle = (mark: ReadyMark) => onMark(mine === mark ? 'none' : mark);

  return (
    <div role="group" aria-label={es.retro.marks.label} className="retro-marks">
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
    </div>
  );
}

function Names({ title, names }: { title: string; names: string[] }) {
  return (
    <p>
      <strong>{title}: </strong>
      {names.length > 0 ? names.join(', ') : es.retro.marks.none}
    </p>
  );
}
