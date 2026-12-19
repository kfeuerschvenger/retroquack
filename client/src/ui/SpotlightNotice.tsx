import { es } from './es.ts';

interface Props {
  /** A note is on show on the board and this person is not the one who put it there. */
  active: boolean;
  /** The board is open, so the note is already in front of this person. */
  boardOpen: boolean;
  onOpen: () => void;
}

/** Tells somebody who has the board closed that a note is on show there, and takes them to it. It never says whose the note is. */
export function SpotlightNotice({ active, boardOpen, onOpen }: Props) {
  const visible = active && !boardOpen;
  return (
    <>
      {/* Always in the page, so that the sentence is announced when it appears. It is only said while the notice is on screen, which is when the board is closed. */}
      <p role="status" className="sr-only">
        {visible ? es.notes.spotlight.notice : ''}
      </p>
      {visible && (
        <div className="spotlight-notice">
          <p aria-hidden>{es.notes.spotlight.notice}</p>
          <button type="button" className="small-button" onClick={onOpen}>
            {es.notes.spotlight.noticeAction}
          </button>
        </div>
      )}
    </>
  );
}
