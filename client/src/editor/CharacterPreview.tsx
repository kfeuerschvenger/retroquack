import { CATALOGUE, DIRECTIONS, type Animation, type Look } from '@retroquack/shared';
import { useEffect, useState } from 'react';
import { OFFICE_PLAYBACK } from '../office/officeSheet.ts';
import { animationArea } from '../office/paint.ts';
import { useReducedSetting } from '../ui/useMotion.ts';
import { CharacterCanvas } from './CharacterCanvas.tsx';
import { editorTexts } from './texts.ts';

const { idle, walk, sit, emote } = OFFICE_PLAYBACK;

const MOVES = {
  idle: { area: animationArea('idle'), steps: idle.steps, rate: idle.frameRate },
  walk: { area: animationArea('walk'), steps: walk.steps, rate: walk.frameRate },
  sit: { area: animationArea('sit'), steps: sit.steps, rate: sit.frameRate },
  // The wave loops here, so it leaves out the last frame, which lowers the arm once a single wave ends.
  emote: { area: animationArea('emote'), steps: emote.steps.slice(0, -1), rate: emote.frameRate },
} satisfies Partial<Record<Animation, object>>;
type Move = keyof typeof MOVES;

const FRAME = CATALOGUE.frame;
/** The directions of the turn button, clockwise as seen from above. */
const TURN = ['down', 'left', 'up', 'right'] as const;

/** The character in movement, with a button to turn it. */
export function CharacterPreview({ look }: Readonly<{ look: Look }>) {
  const still = useReducedSetting();
  const [move, setMove] = useState<Move>('idle');
  const [side, setSide] = useState(0);
  const [tick, setTick] = useState(0);
  const { area, steps, rate } = MOVES[move];

  useEffect(() => {
    if (still || steps.length === 1) {return undefined;}
    const timer = setInterval(() => setTick((value) => value + 1), 1000 / rate);
    return () => clearInterval(timer);
  }, [still, steps, rate]);

  return (
    <div>
      <div className="preview-stage">
        <div role="img" aria-label={editorTexts.preview}>
          <CharacterCanvas
            look={look}
            area={area}
            x={steps[tick % steps.length] * FRAME}
            y={DIRECTIONS.indexOf(TURN[side]) * FRAME}
            width={FRAME}
            height={FRAME}
            className="size-64"
          />
        </div>
        <button type="button" className="preview-turn" onClick={() => setSide((side + 1) % TURN.length)}>
          {editorTexts.turn}
        </button>
      </div>
      <fieldset aria-label={editorTexts.animations.label} className="mt-2 grid min-w-0 grid-cols-4">
        {(Object.keys(MOVES) as Move[]).map((name) => (
          <button key={name} type="button" aria-pressed={move === name} className="move-button" onClick={() => setMove(name)}>
            {editorTexts.animations[name]}
          </button>
        ))}
      </fieldset>
    </div>
  );
}
