import { hasVisibleText, VOTE_NOTES_MAX, VOTE_OPTION_MAX, VOTE_OPTIONS_MAX, VOTE_OPTIONS_MIN, VOTE_QUESTION_MAX, YES_NO_OPTIONS, type RetroAnswer, type VoteMode, type VoteStart } from '@retroquack/shared';
import { Dialog } from 'radix-ui';
import { useCallback, useRef, useState, type SyntheticEvent } from 'react';
import { es } from './es.ts';
import { useRequest } from './useRequest.ts';

/** A note that a vote may be about: its id and its plain text. Only notes that this person can read are offered. */
export interface VoteNote {
  id: string;
  text: string;
}

type About = 'question' | 'notes';
type Answers = 'yesNo' | 'several';

/** What closes a label that was cut short. */
const CUT_MARK = '...';

/** One written answer of a vote. Its key is what tells it apart from the others, so a row that is removed never hands its place to the next one. */
interface Option {
  key: number;
  text: string;
}

const blankOption = (key: number): Option => ({ key, text: '' });

/** The text of a note as the label of an option, cut to the length that an option holds. */
function labelOf(text: string): string {
  const plain = text.trim() === '' ? 'Post-it' : text.trim();
  return plain.length > VOTE_OPTION_MAX ? `${plain.slice(0, VOTE_OPTION_MAX - CUT_MARK.length)}${CUT_MARK}` : plain;
}

/** One label for each note, which are told apart by a number when two notes read the same. */
function labelsOf(notes: readonly VoteNote[]): string[] {
  const labels = notes.map((note) => labelOf(note.text));
  return labels.map((label, index) => (labels.filter((other) => other.toLowerCase() === label.toLowerCase()).length > 1 ? `${index + 1}. ${label}`.slice(0, VOTE_OPTION_MAX) : label));
}

/** The notes that a vote is about after one is ticked or unticked. A note beyond the limit is not added. */
function toggled(chosen: string[], id: string): string[] {
  if (chosen.includes(id)) {return chosen.filter((other) => other !== id);}
  return chosen.length < VOTE_NOTES_MAX ? [...chosen, id] : chosen;
}

/** What the form holds, as far as it decides the vote that it opens. */
interface Draft {
  about: About;
  answers: Answers;
  question: string;
  options: string[];
  picked: VoteNote[];
  mode: VoteMode;
}

/** Why a draft cannot be a vote yet: the key of the line that says so. */
type Refusal = 'noQuestion' | 'noNotes' | 'noOptions';

/** The options of the vote: yes or no, one for each note that was picked, or the ones that were written. */
function optionsOf({ about, answers, options, picked }: Draft): string[] {
  if (about === 'notes') {return picked.length === 1 ? [...YES_NO_OPTIONS] : labelsOf(picked);}
  return answers === 'yesNo' ? [...YES_NO_OPTIONS] : options.map((option) => option.trim());
}

/** The vote that a draft asks for, or the reason why it cannot be asked yet. */
function requestOf(draft: Draft): VoteStart | Refusal {
  const text = draft.question.trim();
  if (!hasVisibleText(text)) {return 'noQuestion';}
  if (draft.about === 'notes' && draft.picked.length === 0) {return 'noNotes';}
  const list = optionsOf(draft);
  const distinct = new Set(list.map((option) => option.toLowerCase())).size === list.length;
  if (list.some((option) => !hasVisibleText(option)) || !distinct) {return 'noOptions';}
  return { question: text, mode: draft.mode, options: list, noteIds: draft.about === 'notes' ? draft.picked.map((note) => note.id) : [] };
}

interface Props {
  notes: readonly VoteNote[];
  onStart: (request: VoteStart) => Promise<RetroAnswer>;
  onDone: () => void;
}

/** The form that opens a vote: what it is about, how it is answered and how people vote. The mode says out loud whether the answers are public. */
export function VoteForm({ notes, onStart, onDone }: Readonly<Props>) {
  const [about, setAbout] = useState<About>('question');
  const [answers, setAnswers] = useState<Answers>('yesNo');
  const [question, setQuestion] = useState('');
  const [touched, setTouched] = useState(false);
  const [options, setOptions] = useState<Option[]>([blankOption(0), blankOption(1)]);
  const nextOptionKey = useRef(options.length);
  const [chosen, setChosen] = useState<string[]>([]);
  const [mode, setMode] = useState<VoteMode>('anonymous');
  const { run, pending: starting, message, fail } = useRequest(es.vote.problems);

  const picked = chosen.flatMap((id) => notes.find((note) => note.id === id) ?? []);
  // The question follows the choice of notes until the facilitator writes their own.
  const followsNotes = about === 'notes' && !touched && picked.length > 0;
  const shownQuestion = followsNotes ? es.vote.dialog.questionNotes(picked.length) : question;

  const toggle = useCallback((id: string) => setChosen((current) => toggled(current, id)), []);
  const setOption = useCallback((key: number, text: string) => setOptions((current) => current.map((option) => (option.key === key ? { key, text } : option))), []);
  const removeOption = useCallback((key: number) => setOptions((current) => current.filter((option) => option.key !== key)), []);
  const addOption = useCallback(() => {
    const key = nextOptionKey.current;
    nextOptionKey.current += 1;
    setOptions((current) => [...current, blankOption(key)]);
  }, []);

  const submit = async (event: SyntheticEvent) => {
    event.preventDefault();
    if (starting) {return;}
    const request = requestOf({ about, answers, question: shownQuestion, options: options.map((option) => option.text), picked, mode });
    if (typeof request === 'string') {
      fail(request);
      return;
    }
    if (await run(() => onStart(request))) {onDone();}
  };

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-3">
      <Dialog.Title className="font-display text-2xl font-bold">{es.vote.dialog.title}</Dialog.Title>
      <Dialog.Description id="vote-description" className="text-[#4b556b]">
        {es.vote.dialog.description}
      </Dialog.Description>

      <fieldset className="vote-fieldset">
        <legend>{es.vote.dialog.about}</legend>
        <Choice name="about" value="question" checked={about === 'question'} onSelect={setAbout} label={es.vote.dialog.aboutQuestion} />
        <Choice name="about" value="notes" checked={about === 'notes'} onSelect={setAbout} label={es.vote.dialog.aboutNotes} />
      </fieldset>

      {about === 'notes' && <NotesFieldset notes={notes} chosen={chosen} picked={picked.length} onToggle={toggle} />}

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
        <AnswersFieldset
          answers={answers}
          options={options}
          onAnswers={setAnswers}
          onOption={setOption}
          onRemove={removeOption}
          onAdd={addOption}
        />
      )}

      <fieldset className="vote-fieldset">
        <legend>{es.vote.dialog.mode}</legend>
        <Choice name="mode" value="zones" checked={mode === 'zones'} onSelect={setMode} label={es.vote.dialog.modeZones} help={es.vote.dialog.modeZonesHelp} />
        <Choice name="mode" value="anonymous" checked={mode === 'anonymous'} onSelect={setMode} label={es.vote.dialog.modeAnonymous} help={es.vote.dialog.modeAnonymousHelp} />
      </fieldset>

      <p role="alert" className="problem empty:hidden">
        {message}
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

interface NotesFieldsetProps {
  notes: readonly VoteNote[];
  chosen: string[];
  /** How many of the chosen notes are among the ones offered. */
  picked: number;
  onToggle: (id: string) => void;
}

/** The notes that a vote may be about, and what the choice means for its answers. */
function NotesFieldset({ notes, chosen, picked, onToggle }: Readonly<NotesFieldsetProps>) {
  const full = chosen.length >= VOTE_NOTES_MAX;
  let hint: string = es.vote.dialog.notesYesNo;
  if (full) {hint = es.vote.dialog.notesLimit;}
  else if (picked > 1) {hint = es.vote.dialog.notesOptions;}
  return (
    <fieldset className="vote-fieldset">
      <legend>{es.vote.dialog.notes}</legend>
      {notes.length === 0 ? (
        <p className="text-sm">{es.vote.dialog.noNotes}</p>
      ) : (
        <div className="vote-notes">
          {notes.map((note) => {
            const ticked = chosen.includes(note.id);
            return (
              <label key={note.id} className="vote-note-choice">
                <input type="checkbox" checked={ticked} disabled={!ticked && full} onChange={() => onToggle(note.id)} />
                <span>{labelOf(note.text)}</span>
              </label>
            );
          })}
        </div>
      )}
      <p className="text-sm text-[#4b556b]">{hint}</p>
    </fieldset>
  );
}

interface AnswersFieldsetProps {
  answers: Answers;
  options: Option[];
  onAnswers: (answers: Answers) => void;
  onOption: (key: number, text: string) => void;
  onRemove: (key: number) => void;
  onAdd: () => void;
}

/** How a vote about a question is answered: yes or no, or the options that are written here. */
function AnswersFieldset({ answers, options, onAnswers, onOption, onRemove, onAdd }: Readonly<AnswersFieldsetProps>) {
  return (
    <fieldset className="vote-fieldset">
      <legend>{es.vote.dialog.answers}</legend>
      <Choice name="answers" value="yesNo" checked={answers === 'yesNo'} onSelect={onAnswers} label={es.vote.dialog.yesNo} />
      <Choice name="answers" value="several" checked={answers === 'several'} onSelect={onAnswers} label={es.vote.dialog.several} />
      {answers === 'several' && <OptionFields options={options} onOption={onOption} onRemove={onRemove} onAdd={onAdd} />}
    </fieldset>
  );
}

function OptionFields({ options, onOption, onRemove, onAdd }: Readonly<{ options: Option[]; onOption: (key: number, text: string) => void; onRemove: (key: number) => void; onAdd: () => void }>) {
  return (
    <div className="vote-option-fields">
      {options.map((option, index) => (
        <div key={option.key} className="vote-option-field">
          <input type="text" className="text-field" aria-label={es.vote.dialog.option(index + 1)} value={option.text} maxLength={VOTE_OPTION_MAX} onChange={(event) => onOption(option.key, event.target.value)} />
          {options.length > VOTE_OPTIONS_MIN && (
            <button type="button" className="small-button" aria-label={es.vote.dialog.removeOption(index + 1)} onClick={() => onRemove(option.key)}>
              x
            </button>
          )}
        </div>
      ))}
      {options.length < VOTE_OPTIONS_MAX && (
        <button type="button" className="small-button self-start" onClick={onAdd}>
          {es.vote.dialog.addOption}
        </button>
      )}
    </div>
  );
}

/** A radio button with its label. It tells which value it stands for when it is picked, so the caller needs no function of its own for each one. */
function Choice<V extends string>({ name, value, checked, onSelect, label, help }: Readonly<{ name: string; value: V; checked: boolean; onSelect: (value: V) => void; label: string; help?: string }>) {
  return (
    <label className="vote-choice">
      <input type="radio" name={name} value={value} checked={checked} onChange={() => onSelect(value)} />
      <span>
        <strong>{label}</strong>
        {help && <small>{help}</small>}
      </span>
    </label>
  );
}
