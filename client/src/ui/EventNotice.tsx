import { isChaosEvent } from '@retroquack/shared';
import { useEffect, useRef, useState } from 'react';
import { es } from './es.ts';

/** Tells screen readers when an event of the red button starts and ends. */
export function EventNotice({ event }: Readonly<{ event: string }>) {
  const [seen, setSeen] = useState(event);
  const [ended, setEnded] = useState('');
  if (seen !== event) {
    setSeen(event);
    setEnded(seen);
  }
  const region = useRef<HTMLOutputElement>(null);
  const text = announcementOf(event, ended);
  // The region enters the page empty and is written afterwards, because a screen reader announces a change and not what a new region already holds. That is how who joins in the middle of an event hears of it.
  useEffect(() => {
    if (region.current) {region.current.textContent = text;}
  }, [text]);
  return <output ref={region} className="sr-only" />;
}

function announcementOf(event: string, ended: string): string {
  if (isChaosEvent(event)) {return es.chaos.started(es.chaos.names[event]);}
  return isChaosEvent(ended) ? es.chaos.over(es.chaos.names[ended]) : '';
}
