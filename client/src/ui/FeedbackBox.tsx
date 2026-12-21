import { FEEDBACK_NAME_MAX, FEEDBACK_TEXT_MAX, type FeedbackAnswer, type FeedbackItem, type FeedbackPage, type FeedbackRequest } from '@retroquack/shared';
import { Dialog } from 'radix-ui';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { ScreenRect } from '../bridge/officeBridge.ts';
import { CloseTab } from './CloseTab.tsx';
import { es } from './es.ts';
import { feedbackProblem, type FeedbackProblem } from './feedbackProblem.ts';
import { OfficeWindow } from './OfficeWindow.tsx';

const MAX_WIDTH = 560;

interface Props {
  open: boolean;
  box: ScreenRect | undefined;
  /** Sends the opinion and answers with what the server said. */
  onSend: (request: FeedbackRequest) => Promise<FeedbackAnswer>;
  /** Asks for one page of the opinions, the newest first, older than the one with this id, or the first page for null. */
  onLoad: (before: number | null) => Promise<FeedbackPage>;
  onClose: () => void;
  onFiled: () => void;
}

/** The date of an opinion as a person reads it, in the language of the interface. */
function readableDate(createdAt: string): string {
  const date = new Date(createdAt);
  return Number.isNaN(date.getTime()) ? createdAt.slice(0, 10) : date.toLocaleDateString('es', { dateStyle: 'long' });
}

/** The two lists joined, the newest first, with each opinion once. An opinion that was just sent can be in both when the first page arrives after it. */
function merge(current: readonly FeedbackItem[], incoming: readonly FeedbackItem[]): FeedbackItem[] {
  const byId = new Map<number, FeedbackItem>();
  for (const item of [...current, ...incoming]) byId.set(item.id, item);
  return [...byId.values()].sort((a, b) => b.id - a.id);
}

/** The suggestion box: a window that comes out of it with a form, and under the form the opinions that everybody in the office has left. */
export function FeedbackBox({ open, box, onSend, onLoad, onClose, onFiled }: Props) {
  return (
    <OfficeWindow open={open} from={box} maxWidth={MAX_WIDTH} topSpace={36} description={es.feedback.description} onClose={onClose} onFiled={onFiled}>
      <FeedbackCard onSend={onSend} onLoad={onLoad} />
      <CloseTab>{es.feedback.close}</CloseTab>
    </OfficeWindow>
  );
}

/** Mounted afresh each time the window opens, so that a form never starts with what the last person typed and the list is read again. */
function FeedbackCard({ onSend, onLoad }: Pick<Props, 'onSend' | 'onLoad'>) {
  const [text, setText] = useState('');
  const [name, setName] = useState('');
  const [problem, setProblem] = useState<FeedbackProblem | null>(null);
  const [sending, setSending] = useState(false);
  const [items, setItems] = useState<FeedbackItem[]>([]);
  const [more, setMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [listProblem, setListProblem] = useState<keyof typeof es.feedback.list.problems | null>(null);
  /** The opinion that this person just sent, marked in the list. */
  const [fresh, setFresh] = useState<number | null>(null);
  /** The opinion that gets the focus after a page is added to the list. */
  const [focusId, setFocusId] = useState<number | null>(null);
  const confirmation = useRef<HTMLParagraphElement>(null);
  const mounted = useRef(true);

  /** Takes in the answer to a request for a page, unless the window was closed while it was on its way. A page that was asked for with the button hands the focus to its first opinion, because the button may be gone by then. */
  const take = (page: FeedbackPage, paging = false) => {
    if (!mounted.current) return;
    setLoading(false);
    if (!page.ok) return setListProblem(page.reason);
    setItems((current) => merge(current, page.opinions));
    setMore(page.more);
    setLoaded(true);
    if (paging && page.opinions[0]) setFocusId(page.opinions[0].id);
  };

  const load = (before: number | null) => {
    if (loading) return;
    setLoading(true);
    setListProblem(null);
    void onLoad(before).then((page) => take(page, true));
  };

  useEffect(() => {
    mounted.current = true;
    // The list is read once for each time that the window opens, and `loading` starts true for that read.
    void onLoad(null).then(take);
    return () => {
      mounted.current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The new opinion is on the list by the time that this runs, so the focus goes to the message that says so.
  useEffect(() => {
    if (fresh !== null) confirmation.current?.focus();
  }, [fresh]);

  useEffect(() => {
    if (focusId !== null) document.getElementById(`feedback-item-${focusId}`)?.focus();
  }, [focusId]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (sending) return;
    const checked = feedbackProblem(text, name);
    if (checked.problem) return setProblem(checked.problem);
    setProblem(null);
    setSending(true);
    const answer = await onSend(checked.request);
    if (!mounted.current) return;
    setSending(false);
    if (!answer.ok) return setProblem(answer.reason);
    setItems((current) => merge(current, [answer.opinion]));
    setFresh(answer.opinion.id);
    setText('');
    setName('');
  };

  const invalidText = problem === 'noText';
  const oldest = items.at(-1)?.id ?? null;
  return (
    <div className="feedback-card flex flex-col gap-3">
      <Dialog.Title className="font-display text-3xl font-bold">{es.feedback.title}</Dialog.Title>
      <p className="text-[#4b556b]">{es.feedback.intro}</p>
      <form className="flex flex-col gap-3" noValidate onSubmit={submit}>
        <label className="field">
          <span>{es.feedback.text}</span>
          <textarea
            rows={3}
            maxLength={FEEDBACK_TEXT_MAX}
            value={text}
            aria-required
            aria-invalid={invalidText}
            aria-describedby={invalidText ? 'feedback-problem feedback-counter' : 'feedback-counter'}
            onChange={(event) => {
              setText(event.target.value);
              // A reminder to write something has done its job once something is written.
              if (invalidText) setProblem(null);
            }}
          />
        </label>
        <small id="feedback-counter" className="-mt-2 self-end text-[#4b556b]">
          {es.feedback.counter(text.length, FEEDBACK_TEXT_MAX)}
        </small>
        <label className="field">
          <span>{es.feedback.name}</span>
          <input
            type="text"
            maxLength={FEEDBACK_NAME_MAX}
            value={name}
            autoComplete="off"
            aria-invalid={problem === 'badName'}
            aria-describedby={problem === 'badName' ? 'feedback-problem feedback-name-help' : 'feedback-name-help'}
            onChange={(event) => {
              setName(event.target.value);
              if (problem === 'badName') setProblem(null);
            }}
          />
        </label>
        <small id="feedback-name-help" className="-mt-2 text-[#4b556b]">
          {es.feedback.nameHelp}
        </small>
        <p id="feedback-problem" role="alert" className="problem empty:hidden">
          {problem && es.feedback.problems[problem]}
        </p>
        <div className="flex justify-end">
          <button type="submit" aria-disabled={sending} className="main-button">
            {sending ? es.feedback.sending : es.feedback.send}
          </button>
        </div>
      </form>
      {fresh !== null && (
        <p ref={confirmation} role="status" tabIndex={-1} className="feedback-sent">
          {es.feedback.sent}
        </p>
      )}
      <section aria-labelledby="feedback-list-title" className="feedback-list">
        <h3 id="feedback-list-title" className="font-display text-xl font-bold">
          {es.feedback.list.title}
        </h3>
        {loaded && items.length === 0 && <p className="text-[#4b556b]">{es.feedback.list.empty}</p>}
        {items.length > 0 && (
          <ul className="flex flex-col gap-2">
            {items.map((item) => (
              <li key={item.id} id={`feedback-item-${item.id}`} tabIndex={-1} className="feedback-item" data-fresh={item.id === fresh ? '' : undefined}>
                <p className="feedback-item-head">
                  <strong>{item.name ?? es.feedback.list.anonymous}</strong>
                  <time dateTime={item.createdAt}>{readableDate(item.createdAt)}</time>
                  <span>{es.feedback.list.version(item.version)}</span>
                  {item.id === fresh && <span className="feedback-fresh">{es.feedback.list.fresh}</span>}
                </p>
                <p className="feedback-item-text">{item.text}</p>
              </li>
            ))}
          </ul>
        )}
        {loading && (
          <p role="status" className="text-[#4b556b]">
            {es.feedback.list.loading}
          </p>
        )}
        {listProblem && (
          <p role="alert" className="problem">
            {es.feedback.list.problems[listProblem]}
          </p>
        )}
        {(more || listProblem) && (
          <button type="button" className="small-button self-start" aria-disabled={loading} onClick={() => load(listProblem && !loaded ? null : oldest)}>
            {listProblem ? es.feedback.list.retry : es.feedback.list.more}
          </button>
        )}
      </section>
    </div>
  );
}
