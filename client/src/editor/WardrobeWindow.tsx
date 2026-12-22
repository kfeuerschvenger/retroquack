import { nameSchema, type Character } from '@retroquack/shared';
import { Dialog } from 'radix-ui';
import { useCallback, useState, type SyntheticEvent } from 'react';
import type { ScreenRect } from '../bridge/officeBridge.ts';
import { CloseTab } from '../ui/CloseTab.tsx';
import { es } from '../ui/es.ts';
import { OfficeWindow } from '../ui/OfficeWindow.tsx';
import { CharacterEditor } from './CharacterEditor.tsx';
import { NameField } from './NameField.tsx';

interface Props {
  open: boolean;
  wardrobe: ScreenRect | undefined;
  character: Character;
  onSave: (character: Character) => void;
  onClose: () => void;
  onFiled: () => void;
}

/** The character editor inside the office. It comes out of the wardrobe. */
export function WardrobeWindow({ open, wardrobe, character, onSave, onClose, onFiled }: Readonly<Props>) {
  return (
    <OfficeWindow open={open} from={wardrobe} maxWidth={980} topSpace={36} description={es.wardrobe.description} onClose={onClose} onFiled={onFiled}>
      <WardrobeForm character={character} onSave={onSave} />
      <CloseTab>{es.wardrobe.cancel}</CloseTab>
    </OfficeWindow>
  );
}

/** The draft lives here, so it starts again from the current character each time the window opens. */
function WardrobeForm({ character, onSave }: Readonly<Pick<Props, 'character' | 'onSave'>>) {
  const [draft, setDraft] = useState(character);
  const [nameless, setNameless] = useState(false);
  const changeLook = useCallback((look: Character['look']) => setDraft((current) => ({ ...current, look })), []);
  const changeName = useCallback((name: string) => setDraft((current) => ({ ...current, name })), []);

  const submit = (event: SyntheticEvent) => {
    event.preventDefault();
    const name = nameSchema.safeParse(draft.name);
    if (name.success) {onSave({ ...draft, name: name.data });}
    else {setNameless(true);}
  };

  return (
    <div className="wardrobe-card">
      <Dialog.Title className="mb-3 font-display text-3xl font-bold">{es.wardrobe.title}</Dialog.Title>
      <CharacterEditor look={draft.look} onChange={changeLook}>
        <form onSubmit={submit} noValidate className="flex flex-col gap-3">
          <NameField value={draft.name} onChange={changeName} />
          <p role="alert" className="problem empty:hidden">
            {nameless && es.entry.problems.noName}
          </p>
          <button type="submit" className="main-button">
            {es.wardrobe.save}
          </button>
        </form>
      </CharacterEditor>
    </div>
  );
}
