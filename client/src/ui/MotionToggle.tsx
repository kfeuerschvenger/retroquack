import { MOTION_SETTINGS, setMotionSetting } from '../net/motionSetting.ts';
import { es } from './es.ts';
import { useMotionSetting } from './useMotion.ts';

/** How much the office and its windows move, for this browser. Each press takes the next setting, and the text of the button, which is also its name, says which one holds. */
export function MotionToggle() {
  const setting = useMotionSetting();
  const next = MOTION_SETTINGS[(MOTION_SETTINGS.indexOf(setting) + 1) % MOTION_SETTINGS.length] ?? MOTION_SETTINGS[0];
  return (
    <button type="button" className="motion-toggle" onClick={() => setMotionSetting(next)}>
      {es.motion.current(es.motion.options[setting])}
    </button>
  );
}
