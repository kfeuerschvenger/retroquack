import { EMOTES, type Emote } from '@retroquack/shared';
import { useEffect } from 'react';
import { ThrowButtons } from './ThrowButtons.tsx';
import { assetUrl } from '../assetUrl.ts';
import type { OfficeBridge } from '../bridge/officeBridge.ts';
import { es } from './es.ts';

/** Whether a shortcut of the browser or the system is held down with the key. */
function hasModifier(event: KeyboardEvent): boolean {
  return event.ctrlKey || event.metaKey || event.altKey;
}

/** The reactions, as buttons and as the number keys, and the throwables. `refusal` says why nothing can be thrown now. */
export function EmoteBar({ bridge, onEmote, refusal = null }: Readonly<{ bridge: OfficeBridge; onEmote: (emote: Emote) => void; refusal?: string | null }>) {
  useEffect(() => {
    const react = (event: KeyboardEvent) => {
      if (event.repeat || hasModifier(event) || bridge.inputLocked) {return;}
      if (event.target instanceof HTMLInputElement) {return;}
      const emote = EMOTES[Number(event.key) - 1];
      if (emote) {onEmote(emote);}
    };
    globalThis.addEventListener('keydown', react);
    return () => globalThis.removeEventListener('keydown', react);
  }, [bridge, onEmote]);

  return (
    <fieldset aria-label={es.emotes.label} className="emote-bar min-w-0">
      {EMOTES.map((emote, index) => (
        <button
          key={emote}
          type="button"
          title={`${es.emotes[emote]} (${index + 1})`}
          aria-label={es.emotes[emote]}
          aria-keyshortcuts={String(index + 1)}
          className="emote-button"
          onClick={(event) => {
            onEmote(emote);
            // A click leaves the focus here, and then Enter would repeat the reaction instead of opening what is nearby. The keyboard keeps its place.
            if (event.detail > 0) {event.currentTarget.blur();}
          }}
        >
          <img src={assetUrl(`office/emote-${emote}.png`)} alt="" width={40} height={42} />
          <kbd>{index + 1}</kbd>
        </button>
      ))}
      <ThrowButtons bridge={bridge} refusal={refusal} />
    </fieldset>
  );
}
