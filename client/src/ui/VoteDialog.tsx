import { hasVisibleText, REFUSAL, VOTE_NOTES_MAX, VOTE_OPTION_MAX, VOTE_OPTIONS_MAX, VOTE_OPTIONS_MIN, VOTE_QUESTION_MAX, YES_NO_OPTIONS, type RetroAnswer, type VoteMode, type VoteStart } from '@retroquack/shared';
import { Dialog } from 'radix-ui';
import { useState, type FormEvent } from 'react';
import { es } from './es.ts';

/** A note that a vote may be about: its id and its plain text. Only notes that this person can read are offered. */
export interface VoteNote {
  id: string;
  text: string;
}

type Problem = keyof typeof es.vote.problems;
type About = 'question' | 'notes';
type Answers = 'yesNo' | 'several';

/** The text of a note as the label of an option, cut to the length that an option holds. */
function labelOf(text: string): string {
  const plain = text.trim() === '' ? 'Post-it' : text.trim();
  return plain.length > VOTE_OPTION_MAX ? `${plain.slice(0, VOTE_OPTION_MAX - 3)}...` : plain;
}

/** One label for each note, which are told apart by a number when two notes read the same. */
function labelsOf(notes: readonly VoteNote[]): string[] {
  const labels = notes.map((note) => labelOf(note.text));
  return labels.map((label, index) => (labels.filter((other) => other.toLowerCase() === label.toLowerCase()).length > 1 ? `${index + 1}. ${label}`.slice(0, VOTE_OPTION_MAX) : label));
}

function problemOf(answer: RetroAnswer): Problem | null {
  if (answer.ok) return null;
  switch (answer.code) {
    case REFUSAL.conflict:
      return 'conflict';
    case REFUSAL.notFacilitator:
      return 'notFacilitator';
    case REFUSAL.invalid:
      return 'invalid';
    case REFUSAL.absent:
      return 'absent';
    default:
      return 'unavailable';
  }
}

interface Props {
  notes: readonly VoteNote[];
  onStart: (request: VoteStart) => Promise<RetroAnswer>;
  onDone: () => void;
}

/** The form that opens a vote: what it is about, how it is answered and how people vote. The mode says out loud whether the answers are public. */
export function VoteForm({ notes, onStart, onDone }: Props) {
  const [about, setAbout] = useState<About>('question');
  const [answers, setAnswers] = useState<Answers>('yesNo');
  const [question, setQuestion] = useState('');
  const [touched, setTouched] = useState(false);
  const [options, setOptions] = useState(['', '']);
  const [chosen, setChosen] = useState<string[]>([]);
  const [mode, setMode] = useState<VoteMode>('anonymous');
  const [problem, setProblem] = useState<Problem | null>(null);
  const [starting, setStarting] = useState(false);

  const picked = chosen.flatMap((id) => notes.find((note) => note.id === id) ?? []);
  // The question follows the choice of notes until the facilitator writes their own.
  const shownQuestion = about === 'notes' && !touched && picked.length > 0 ? es.vote.dialog.questionNotes(picked.length) : question;

  const toggle = (id: string) => setChosen((current) => (current.includes(id) ? current.filter((other) => other !== id) : current.length < VOTE_NOTES_MAX ? [...current, id] : current));
  const setOption = (index: number, value: string) => setOptions((current) => current.map((option, at) => (at === index ? value : option)));

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (starting) return;
    const text = shownQuestion.trim();
    if (!hasVisibleText(text)) return setProblem('noQuestion');
    let list: string[];
    if (about === 'notes') {
      if (picked.length === 0) return setProblem('noNotes');
      list = picked.length === 1 ? [...YES_NO_OPTIONS] : labelsOf(picked);
    } else {
      list = answers === 'yesNo' ? [...YES_NO_OPTIONS] : options.map((option) => option.trim());
    }
    const distinct = new Set(list.map((option) => option.toLowerCase())).size === list.length;
    if (list.some((option) => !hasVisibleText(option)) || !distinct) return setProblem('noOptions');
    setProblem(null);
    setStarting(true);
    const answer = await onStart({ question: text, mode, options: list, noteIds: about === 'notes' ? picked.map((note) => note.id) : [] });
    setStarting(false);
    if (answer.ok) onDone();
    else setProblem(problemOf(answer));
  };

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-3">
      <Dialog.Title className="font-display text-2xl font-bold">{es.vote.dialog.title}</Dialog.Title>
      <Dialog.Description id="vote-description" className="text-[#4b556b]">
        {es.vote.dialog.description}
      </Dialog.Description>

      <fieldset className="vote-fieldset">
        <legend>{es.vote.dialog.about}</legend>
        <Choice name="about" value="question" checked={about === 'question'} onChange={() => setAbout('question')} label={es.vote.dialog.aboutQuestion} />
        <Choice name="about" value="notes" checked={about === 'notes'} onChange={() => setAbout('notes')} label={es.vote.dialog.aboutNotes} />
      </fieldset>

      {about === 'notes' && (
        <fieldset className="vote-fieldset">
          <legend>{es.vote.dialog.notes}</legend>
          {notes.length === 0 ? (
            <p className="text-sm">{es.vote.dialog.noNotes}</p>
          ) : (
            <div className="vote-notes">
              {notes.map((note) => (
                <label key={note.id} className="vote-note-choice">
                  <input type="checkbox" checked={chosen.includes(note.id)} disabled={!chosen.includes(note.id) && chosen.length >= VOTE_NOTES_MAX} onChange={() => toggle(note.id)} />
                  <span>{labelOf(note.text)}</span>
                </label>
              ))}
            </div>
          )}
          <p className="text-sm text-[#4b556b]">{chosen.length >= VOTE_NOTES_MAX ? es.vote.dialog.notesLimit : picked.length > 1 ? es.vote.dialog.notesOptions : es.vote.dialog.notesYesNo}</p>
        </fieldset>
      )}

      <label className="field">
        <span>{es.vote.dialog.question}</span>
        <input
          type="text"
          value={shownQuestion}
          maxLength={VOTE_QUESTION_MAX}
          onChange={(event) => {
            setTouched(true);
            setQuestion(event.target.value);
          }}
        />
      </label>

      {about === 'question' && (
        <fieldset className="vote-fieldset">
          <legend>{es.vote.dialog.answers}</legend>
          <Choice name="answers" value="yesNo" checked={answers === 'yesNo'} onChange={() => setAnswers('yesNo')} label={es.vote.dialog.yesNo} />
          <Choice name="answers" value="several" checked={answers === 'several'} onChange={() => setAnswers('several')} label={es.vote.dialog.several} />
          {answers === 'several' && (
            <div className="vote-option-fields">
              {options.map((option, index) => (
                <div key={index} className="vote-option-field">
                  <input type="text" className="text-field" aria-label={es.vote.dialog.option(index + 1)} value={option} maxLength={VOTE_OPTION_MAX} onChange={(event) => setOption(index, event.target.value)} />
                  {options.length > VOTE_OPTIONS_MIN && (
                    <button type="button" className="small-button" aria-label={es.vote.dialog.removeOption(index + 1)} onClick={() => setOptions((current) => current.filter((_, at) => at !== index))}>
                      x
                    </button>
                  )}
                </div>
              ))}
              {options.length < VOTE_OPTIONS_MAX && (
                <button type="button" className="small-button self-start" onClick={() => setOptions((current) => [...current, ''])}>
                  {es.vote.dialog.addOption}
                </button>
              )}
            </div>
          )}
        </fieldset>
      )}

      <fieldset className="vote-fieldset">
        <legend>{es.vote.dialog.mode}</legend>
        <Choice name="mode" value="zones" checked={mode === 'zones'} onChange={() => setMode('zones')} label={es.vote.dialog.modeZones} help={es.vote.dialog.modeZonesHelp} />
        <Choice name="mode" value="anonymous" checked={mode === 'anonymous'} onChange={() => setMode('anonymous')} label={es.vote.dialog.modeAnonymous} help={es.vote.dialog.modeAnonymousHelp} />
      </fieldset>

      <p role="alert" className="problem empty:hidden">
        {problem && es.vote.problems[problem]}
      </p>
      <div className="flex justify-end gap-3">
        <Dialog.Close type="button" className="small-button">
          {es.vote.dialog.cancel}
        </Dialog.Close>
        <button type="submit" aria-disabled={starting} className="main-button">
          {starting ? es.vote.dialog.starting : es.vote.dialog.submit}
        </button>
      </div>
    </form>
  );
}

function Choice({ name, value, checked, onChange, label, help }: { name: string; value: string; checked: boolean; onChange: () => void; label: string; help?: string }) {
  return (
    <label className="vote-choice">
      <input type="radio" name={name} value={value} checked={checked} onChange={onChange} />
      <span>
        <strong>{label}</strong>
        {help && <small>{help}</small>}
      </span>
    </label>
  );
}
