import { EMOTES, type Emote } from '@retroquack/shared';
import { useEffect } from 'react';
import { assetUrl } from '../assetUrl.ts';
import type { OfficeBridge } from '../bridge/officeBridge.ts';
import { es } from './es.ts';

/** The reactions, as buttons and as the number keys. */
export function EmoteBar({ bridge, onEmote }: { bridge: OfficeBridge; onEmote: (emote: Emote) => void }) {
  useEffect(() => {
    const react = (event: KeyboardEvent) => {
      if (event.repeat || event.ctrlKey || event.metaKey || event.altKey || bridge.inputLocked) return;
      if (event.target instanceof HTMLInputElement) return;
      const emote = EMOTES[Number(event.key) - 1];
      if (emote) onEmote(emote);
    };
    window.addEventListener('keydown', react);
    return () => window.removeEventListener('keydown', react);
  }, [bridge, onEmote]);

  return (
    <div role="group" aria-label={es.emotes.label} className="emote-bar">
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
            if (event.detail > 0) event.currentTarget.blur();
          }}
        >
          <img src={assetUrl(`office/emote-${emote}.png`)} alt="" width={40} height={42} />
          <kbd>{index + 1}</kbd>
        </button>
      ))}
    </div>
  );
}
