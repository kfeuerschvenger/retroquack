import { nameSchema, type Character } from '@retroquack/shared';
import { useCallback, useState, type SyntheticEvent } from 'react';
import type { Entry } from '../net/remembered.ts';
import { EntryError, type Problem } from '../net/session.ts';
import { es } from '../ui/es.ts';
import { CharacterEditor } from './CharacterEditor.tsx';
import { NameField } from './NameField.tsx';

interface Props {
  initial: Entry;
  /** Shown when the last visit ended by itself. */
  problem: Problem | null;
  /** Enters the office. It rejects with an EntryError when that is not possible. */
  onEnter: (entry: Entry) => Promise<void>;
}

type Message = keyof typeof es.entry.problems;

/** The first screen: who you are, what you look like and the key of the team. */
export function EntryScreen({ initial, problem, onEnter }: Readonly<Props>) {
  const [character, setCharacter] = useState<Character>(initial.character);
  const [key, setKey] = useState(initial.key);
  const [message, setMessage] = useState<Message | null>(problem);
  const [entering, setEntering] = useState(false);

  const changeLook = useCallback((look: Character['look']) => setCharacter((current) => ({ ...current, look })), []);
  const changeName = useCallback((name: string) => setCharacter((current) => ({ ...current, name })), []);

  const submit = async (event: SyntheticEvent) => {
    event.preventDefault();
    if (entering) {return;}
    const name = nameSchema.safeParse(character.name);
    if (!name.success) {
      setMessage('noName');
      return;
    }
    if (!key.trim()) {
      setMessage('noKey');
      return;
    }
    setMessage(null);
    setEntering(true);
    try {
      await onEnter({ key: key.trim(), character: { ...character, name: name.data } });
    } catch (error) {
      setMessage(error instanceof EntryError ? error.problem : 'unreachable');
      setEntering(false);
    }
  };

  return (
    <main className="entry">
      <div className="entry-card">
        <header className="mb-4 flex flex-wrap items-center gap-x-6 gap-y-2">
          {/* The lockup is drawn on a 161x42 pixel grid and shown at exactly twice that, so every drawn pixel covers a whole number of screen pixels. */}
          <h1>
            <img className="brand-lockup" src="/brand/lockup-light.svg" width={322} height={84} alt={es.entry.title} draggable={false} />
          </h1>
          <p className="text-lg text-[#4b556b]">{es.entry.subtitle}</p>
        </header>
        <CharacterEditor look={character.look} onChange={changeLook}>
          <form onSubmit={submit} noValidate className="flex flex-col gap-3">
            <NameField value={character.name} onChange={changeName} />
            <label className="field">
              <span>{es.entry.key}</span>
              <input type="password" value={key} autoComplete="off" aria-describedby="key-help" onChange={(event) => setKey(event.target.value)} />
            </label>
            <p id="key-help" className="-mt-2 text-sm text-[#4b556b]">
              {es.entry.keyHelp}
            </p>
            <p role="alert" className="problem empty:hidden">
              {message && es.entry.problems[message]}
            </p>
            <button type="submit" aria-disabled={entering} className="main-button">
              {entering ? es.entry.entering : es.entry.enter}
            </button>
          </form>
        </CharacterEditor>
      </div>
      <a className="credits" href="/creditos.html" target="_blank" rel="noreferrer">
        {es.credits}
      </a>
    </main>
  );
}
