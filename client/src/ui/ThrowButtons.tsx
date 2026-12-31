import { THROW_KINDS } from '@retroquack/shared';
import { useEffect, useSyncExternalStore } from 'react';
import { assetUrl } from '../assetUrl.ts';
import type { OfficeBridge } from '../bridge/officeBridge.ts';
import { toggleAim } from '../objects/throwables.ts';
import { es } from './es.ts';

/** The picture of each thing that can be thrown. */
const PICTURES = { paper: 'paper-ball', tomato: 'tomato' } as const;
/** Three times the size of the sprite, so that each of its pixels stays square. */
const PICTURE_SIZE = 33;

/** One toggle for each thing that can be thrown. A pressed one waits for a click on the floor, until Escape, the same button or a refusal ends it. */
export function ThrowButtons({ bridge, refusal }: Readonly<{ bridge: OfficeBridge; refusal: string | null }>) {
  const aim = useSyncExternalStore(bridge.subscribe, () => bridge.getState().aim);
  const refused = refusal !== null;

  useEffect(() => {
    if (refused) {bridge.update({ aim: null });}
  }, [bridge, refused]);

  useEffect(() => {
    if (!aim) {return undefined;}
    const cancel = (event: KeyboardEvent) => {
      // An Escape that closed something on top, such as a panel, is not one for the aim.
      if (event.key === 'Escape' && !event.defaultPrevented) {bridge.update({ aim: null });}
    };
    globalThis.addEventListener('keydown', cancel);
    return () => globalThis.removeEventListener('keydown', cancel);
  }, [bridge, aim]);

  return (
    <>
      <span className="throw-divider" aria-hidden="true" />
      {THROW_KINDS.map((kind) => (
        <button
          key={kind}
          type="button"
          title={refusal ?? es.throwables[kind]}
          aria-label={es.throwables[kind]}
          aria-pressed={aim === kind}
          aria-disabled={refused || undefined}
          className="emote-button"
          onClick={(event) => {
            if (!refused) {bridge.update({ aim: toggleAim(aim, kind) });}
            // As with the reactions, a click leaves the focus nowhere.
            if (event.detail > 0) {event.currentTarget.blur();}
          }}
        >
          <img src={assetUrl(`office/${PICTURES[kind]}.png`)} alt="" width={PICTURE_SIZE} height={PICTURE_SIZE} />
        </button>
      ))}
      <output className={aim ? 'throw-hint' : 'sr-only'}>{aim && es.throwables.aim}</output>
    </>
  );
}
