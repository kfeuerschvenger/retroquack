import { MOTION_SETTINGS, setMotionSetting } from '../net/motionSetting.ts';
import { es } from './es.ts';
import { useMotionSetting } from './useMotion.ts';

/** How much the office and its windows move, for this browser. */
export function MotionOptions() {
  const current = useMotionSetting();
  return (
    <fieldset className="motion-options">
      <legend>{es.motion.label}</legend>
      {MOTION_SETTINGS.map((setting) => (
        <label key={setting}>
          <input type="radio" name="motion" value={setting} checked={setting === current} onChange={() => setMotionSetting(setting)} />
          {es.motion.options[setting]}
        </label>
      ))}
    </fieldset>
  );
}
