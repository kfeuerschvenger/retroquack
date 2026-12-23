import { CATALOGUE, DIRECTIONS, type Animation, type Look } from '@retroquack/shared';
import { useEffect, useState } from 'react';
import { animationArea } from '../office/paint.ts';
import { useReducedSetting } from '../ui/useMotion.ts';
import { CharacterCanvas } from './CharacterCanvas.tsx';
import { editorTexts } from './texts.ts';

/** The walk cycle is every frame of its row after the standing one. */
const WALK_FRAMES = 8;

const MOVES = {
  idle: { area: animationArea('idle'), steps: [0, 0, 0, 1], rate: 3 },
  walk: { area: animationArea('walk'), steps: Array.from({ length: WALK_FRAMES }, (_, index) => index + 1), rate: 11 },
  sit: { area: animationArea('sit'), steps: [2], rate: 1 },
  emote: { area: animationArea('emote'), steps: [0, 1, 2, 2, 1, 2, 2, 2], rate: 5 },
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
