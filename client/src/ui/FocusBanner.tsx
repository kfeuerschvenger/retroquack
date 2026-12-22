import { useState } from 'react';
import { es } from './es.ts';

/** Says that focus mode is on, and tells screen readers when it turns off. */
export function FocusBanner({ active }: Readonly<{ active: boolean }>) {
  const [seen, setSeen] = useState(active);
  // Only a change from on to off is worth saying: a page that opens with focus off says nothing.
  const [ended, setEnded] = useState(false);
  if (seen !== active) {
    setSeen(active);
    setEnded(!active);
  }
  return (
    <>
      {/* Always in the page, so that the sentence is announced when it changes. */}
      <output className="sr-only">{announcementOf(active, ended)}</output>
      {active && (
        <p className="focus-banner" aria-hidden>
          {es.focus.banner}
        </p>
      )}
    </>
  );
}

function announcementOf(active: boolean, ended: boolean): string {
  if (active) {return es.focus.banner;}
  return ended ? es.focus.over : '';
}
