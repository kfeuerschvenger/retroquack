import { useState, useSyncExternalStore } from 'react';
import type { GongSound } from '../sound/gongSound.ts';
import { Dropdown } from './Dropdown.tsx';
import { es } from './es.ts';
import { InfoLinks } from './InfoLinks.tsx';
import { MotionOptions } from './MotionOptions.tsx';
import { useInputLock } from './OfficeContext.tsx';
import { PixelIcon } from './PixelIcon.tsx';
import { BAR_ICONS } from './pixelIcons.ts';
import { SoundToggle } from './SoundToggle.tsx';

const MUTED_NOTE = 'prefs-muted';

type Panel = 'settings' | 'info';

/** The settings and the information of the app, one button each, with one panel open at most. */
export function PrefsBar({ sound, version }: Readonly<{ sound: GongSound; version: string | null }>) {
  const [open, setOpen] = useState<Panel | null>(null);
  const muted = useSyncExternalStore(sound.subscribe, sound.getMuted);
  // The keys that choose an option are the keys that walk and react, so the office waits while a panel is open.
  useInputLock(open !== null);
  const dropdown = (panel: Panel) => ({
    open: open === panel,
    onOpenChange: (next: boolean) => setOpen((held) => {
      if (next) {return panel;}
      return held === panel ? null : held;
    }),
  });
  return (
    <div className="office-prefs">
      {/* The cog shows that the sound is off, so that nobody wonders why the gong is silent. */}
      <Dropdown {...dropdown('settings')} label={es.prefs.settings} describedBy={muted ? MUTED_NOTE : undefined} icon={<PixelIcon icon={muted ? BAR_ICONS.cogMuted : BAR_ICONS.cog} scale={2} />}>
        <SoundToggle sound={sound} />
        <MotionOptions />
      </Dropdown>
      {muted && <span id={MUTED_NOTE} className="sr-only">{es.prefs.muted}</span>}
      <Dropdown {...dropdown('info')} label={es.prefs.info} icon={<PixelIcon icon={BAR_ICONS.info} scale={2} />}>
        {version && <p className="text-sm">{es.appVersion(version)}</p>}
        <InfoLinks />
      </Dropdown>
    </div>
  );
}
