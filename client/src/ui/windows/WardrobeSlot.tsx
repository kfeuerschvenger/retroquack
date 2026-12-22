import type { Character } from '@retroquack/shared';
import { useCallback } from 'react';
import { WardrobeWindow } from '../../editor/WardrobeWindow.tsx';
import { useOffice } from '../OfficeContext.tsx';
import type { WindowSlot } from '../windows.ts';

/** The wardrobe: changing the look of this person's character, which the office and the memory of the browser both keep. */
export function WardrobeSlot({ open, from, onClose, onFiled }: Readonly<WindowSlot>) {
  const { session, character, onCharacter } = useOffice();
  const save = useCallback(
    (next: Character) => {
      session.changeCharacter(next);
      onCharacter(next);
      onClose();
    },
    [session, onCharacter, onClose],
  );
  return <WardrobeWindow open={open} wardrobe={from} character={character} onSave={save} onClose={onClose} onFiled={onFiled} />;
}
