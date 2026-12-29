import { useEffect, useRef, useState } from 'react';
import { es } from './es.ts';

/** Tells screen readers when the goose arrives and when it leaves. */
export function GooseNotice({ present }: Readonly<{ present: boolean }>) {
  const [visited, setVisited] = useState(present);
  if (present && !visited) {setVisited(true);}
  const region = useRef<HTMLOutputElement>(null);
  const gone = visited ? es.chaos.goose.left : '';
  const text = present ? es.chaos.goose.arrived : gone;
  // The region enters the page empty and is written afterwards, because a screen reader announces a change and not what a new region already holds.
  useEffect(() => {
    if (region.current) {region.current.textContent = text;}
  }, [text]);
  return <output ref={region} className="sr-only" />;
}
