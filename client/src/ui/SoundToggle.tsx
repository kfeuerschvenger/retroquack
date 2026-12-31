import { useSyncExternalStore } from 'react';
import type { GongSound } from '../sound/gongSound.ts';
import { es } from './es.ts';
import { PixelIcon } from './PixelIcon.tsx';
import { BAR_ICONS } from './pixelIcons.ts';

/** Mutes the sound of the office for this browser. The pressed state says whether it is muted. */
export function SoundToggle({ sound }: Readonly<{ sound: GongSound }>) {
  const muted = useSyncExternalStore(sound.subscribe, sound.getMuted);
  return (
    <button type="button" className="sound-toggle" aria-pressed={muted} onClick={() => sound.setMuted(!muted)}>
      <PixelIcon icon={muted ? BAR_ICONS.soundOff : BAR_ICONS.soundOn} scale={2} />
      {es.sound.mute}
    </button>
  );
}
