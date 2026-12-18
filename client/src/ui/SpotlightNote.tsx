import type { Spotlight } from '@retroquack/shared';
import type { NoteItem } from '../net/NoteBook.ts';
import { es } from './es.ts';
import { REGION_TONES } from './regionTones.ts';
import { RichText } from './RichText.tsx';

interface Props {
  spotlight: Spotlight;
  note: NoteItem;
  /** Whether this person facilitates, who is the only one that asks and takes the note away. */
  facilitating: boolean;
  onAsk: (ask: boolean) => void;
  onClose: () => void;
}

/** A note that the facilitator put in front of everybody, enlarged over the board. Whoever wrote it is never shown: the question is put to the whole room. */
export function SpotlightNote({ spotlight, note, facilitating, onAsk, onClose }: Props) {
  return (
    <section className="spotlight" aria-label={es.notes.spotlight.title}>
      <div className={`spotlight-note ${REGION_TONES[note.region].note}`}>
        <p className="sr-only">{es.notes.spotlight.description}</p>
        {note.content && <RichText className="spotlight-text" document={note.content} />}
        <p role="status" className="spotlight-ask empty:hidden">
          {spotlight.ask ? es.notes.spotlight.ask : ''}
        </p>
      </div>
      {facilitating && (
        <div className="spotlight-actions">
          <button type="button" className="small-button" aria-pressed={spotlight.ask} onClick={() => onAsk(!spotlight.ask)}>
            {spotlight.ask ? es.notes.spotlight.askingButton : es.notes.spotlight.askButton}
          </button>
          <button type="button" className="small-button" onClick={onClose}>
            {es.notes.spotlight.close}
          </button>
        </div>
      )}
    </section>
  );
}
