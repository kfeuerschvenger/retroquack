import { BODIES, CATALOGUE, CATEGORIES, DEFAULT_LOOK, dyesOf, findPiece, isRequired, randomLook, type Category, type Look, type Material, type Part } from '@retroquack/shared';
import { Tabs } from 'radix-ui';
import { useId, useMemo, useState, type ReactNode } from 'react';
import { frameArea } from '../office/paint.ts';
import { dyePiece, swatch, wearHead, wearPiece, type SpareHair } from './changes.ts';
import { CharacterCanvas } from './CharacterCanvas.tsx';
import { CharacterPreview } from './CharacterPreview.tsx';
import { COLOUR_NAMES, editorTexts, PART_NAMES, PIECE_NAMES } from './texts.ts';

/** The tabs: the body first, and then one for each category. */
const TABS = ['body', ...CATEGORIES] as const;
type Tab = (typeof TABS)[number];

const FRONT = frameArea('idle', 'down', 0);
const part = (x: number, y: number, size: number) => ({ x: FRONT.x + x, y: FRONT.y + y, width: size, height: size });
/** The part of the character that a thumbnail shows, so that a pair of glasses is as visible as a coat. */
const HEAD = part(14, 4, 36);
const CHEST = part(16, 26, 32);
const LEGS = part(16, 32, 32);
const WHOLE = part(0, 0, 64);
const CLOSE_UPS: Record<Category, typeof FRONT> = {
  head: HEAD, hair: part(10, 2, 44), eyebrows: part(20, 12, 24), beard: part(20, 16, 24), glasses: part(20, 12, 24), hat: part(10, 0, 44), top: CHEST, outerwear: CHEST, shoulders: CHEST, neck: part(20, 26, 24), bottom: LEGS, shoes: part(20, 40, 24), extra: WHOLE,
};

interface Props {
  look: Look;
  onChange: (look: Look) => void;
  /** What goes under the preview: the name and the buttons of each screen. */
  children: ReactNode;
}

/** The character editor. The entry screen and the wardrobe share it. */
export function CharacterEditor({ look, onChange, children }: Props) {
  const [tab, setTab] = useState<Tab>('body');
  const [locked, setLocked] = useState<ReadonlySet<Part>>(new Set());

  const toggleLock = (name: Part) => {
    const next = new Set(locked);
    if (!next.delete(name)) next.add(name);
    setLocked(next);
  };
  const lock = (name: Part) => <LockToggle name={PART_NAMES[name]} locked={locked.has(name)} onToggle={() => toggleLock(name)} />;

  return (
    <div className="editor">
      <div className="flex flex-col gap-3">
        <CharacterPreview look={look} />
        <button type="button" className="dice-button" onClick={() => onChange(randomLook(look, locked))}>
          <DiceIcon />
          {editorTexts.dice}
        </button>
        {children}
      </div>
      <Tabs.Root value={tab} onValueChange={(next) => setTab(next as Tab)} orientation="vertical" className="editor-tabs">
        <Tabs.List aria-label={editorTexts.parts} className="editor-list">
          {TABS.map((name) => (
            <Tabs.Trigger key={name} value={name} className="editor-tab">
              {PART_NAMES[name]}
            </Tabs.Trigger>
          ))}
        </Tabs.List>
        <Tabs.Content value="body" className="editor-panel">
          <PanelTitle title={editorTexts.body}>{lock('body')}</PanelTitle>
          <Bodies look={look} onChange={onChange} />
          <PanelTitle title={editorTexts.skin}>{lock('skin')}</PanelTitle>
          <Colours label={editorTexts.skin} material="body" value={look.skin} onPick={(skin) => onChange({ ...look, skin })} />
          <PanelTitle title={editorTexts.eyes}>{lock('eyes')}</PanelTitle>
          <Colours label={editorTexts.eyes} material="eye" value={look.eyes} onPick={(eyes) => onChange({ ...look, eyes })} />
        </Tabs.Content>
        {CATEGORIES.map((category) => (
          <Tabs.Content key={category} value={category} className="editor-panel">
            <PanelTitle title={PART_NAMES[category]}>{lock(category)}</PanelTitle>
            <DyePicker look={look} category={category} onChange={onChange} />
            <Pieces look={look} category={category} onChange={onChange} />
          </Tabs.Content>
        ))}
      </Tabs.Root>
    </div>
  );
}

function PanelTitle({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between">
      <h3 className="font-display text-xl font-bold">{title}</h3>
      {children}
    </div>
  );
}

function Bodies({ look, onChange }: Pick<Props, 'look' | 'onChange'>) {
  const group = useId();
  return (
    <fieldset className="flex gap-2">
      <legend className="sr-only">{editorTexts.body}</legend>
      {BODIES.map((body) => (
        <Choice key={body} group={group} name={editorTexts.bodies[body]} checked={look.body === body} onPick={() => onChange({ ...look, body })}>
          <Thumbnail look={look} change={(current) => ({ ...current, body })} area={WHOLE} />
        </Choice>
      ))}
    </fieldset>
  );
}

function Pieces({ look, category, onChange }: Pick<Props, 'look' | 'onChange'> & { category: Category }) {
  const group = useId();
  const worn = look.wear[category]?.piece ?? null;
  const [spare, setSpare] = useState<SpareHair>(() => hairOf(look) ?? hairOf(DEFAULT_LOOK)!);
  const put = (current: Look, name: string) => (category === 'head' ? wearHead(current, name, spare) : wearPiece(current, category, name));
  const pick = (name: string) => {
    setSpare(hairOf(look) ?? spare);
    onChange(put(look, name));
  };
  return (
    <fieldset className="pieces">
      <legend className="sr-only">{PART_NAMES[category]}</legend>
      {!isRequired(category) && (
        <Choice group={group} name={editorTexts.none} checked={worn === null} onPick={() => onChange(wearPiece(look, category, null))}>
          <span className="no-piece" />
        </Choice>
      )}
      {Object.keys(CATALOGUE.pieces[category]).map((name) => (
        <Choice key={name} group={group} name={PIECE_NAMES[category][name]} checked={worn === name} onPick={() => pick(name)}>
          <Thumbnail look={look} change={(current) => put(current, name)} area={CLOSE_UPS[category]} id={name} />
        </Choice>
      ))}
    </fieldset>
  );
}

function hairOf({ wear: { hair, eyebrows } }: Look): SpareHair | null {
  return hair || eyebrows ? { ...(hair && { hair }), ...(eyebrows && { eyebrows }) } : null;
}

/** A picture of the character with one change applied. */
function Thumbnail({ look, change, area, id = '' }: { look: Look; change: (look: Look) => Look; area: typeof FRONT; id?: string }) {
  // The change depends only on the look and on the piece, so the function itself is not a reason to paint again.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const changed = useMemo(() => change(look), [look, id]);
  return <CharacterCanvas look={changed} area={area} width={area.width} height={area.height} className="size-18" />;
}

function Choice({ group, name, checked, onPick, children }: { group: string; name: string; checked: boolean; onPick: () => void; children: ReactNode }) {
  return (
    <label className="choice" title={name}>
      <input type="radio" name={group} aria-label={name} checked={checked} onChange={onPick} className="sr-only" />
      {children}
    </label>
  );
}

function DyePicker({ look, category, onChange }: Pick<Props, 'look' | 'onChange'> & { category: Category }) {
  const worn = look.wear[category];
  const piece = worn && findPiece(category, worn.piece);
  if (!piece?.dye || !worn?.dye || dyesOf(category, piece).length === 0) return null;
  return <Colours label={editorTexts.colour} material={piece.dye.material} value={worn.dye} onPick={(dye) => onChange(dyePiece(look, category, dye))} />;
}

function Colours({ label, material, value, onPick }: { label: string; material: Material; value: string; onPick: (name: string) => void }) {
  const group = useId();
  return (
    <fieldset className="flex flex-wrap gap-1.5">
      <legend className="sr-only">{label}</legend>
      {Object.keys(CATALOGUE.palettes[material]).map((name) => (
        <label key={name} className="swatch" title={COLOUR_NAMES[name]} style={{ background: swatch(material, name) }}>
          <input type="radio" name={group} aria-label={COLOUR_NAMES[name]} checked={value === name} onChange={() => onPick(name)} className="sr-only" />
        </label>
      ))}
    </fieldset>
  );
}

function LockToggle({ name, locked, onToggle }: { name: string; locked: boolean; onToggle: () => void }) {
  return (
    <button type="button" aria-pressed={locked} aria-label={editorTexts.lock(name)} title={editorTexts.lock(name)} className="lock-button" onClick={onToggle}>
      <svg viewBox="0 0 12 12" width={24} height={24} shapeRendering="crispEdges" aria-hidden>
        <path fill="currentColor" d={locked ? 'M4 1h4v1h1v3h1v6H2V5h1V2h1zM4 2v3h4V2zM5 7v2h2V7z' : 'M4 1h4v1h1v1H8V2H4v3h6v6H2V5h1V2h1zM5 7v2h2V7z'} fillRule="evenodd" />
      </svg>
    </button>
  );
}

function DiceIcon() {
  return (
    <svg viewBox="0 0 12 12" width={24} height={24} shapeRendering="crispEdges" aria-hidden>
      <path fill="currentColor" fillRule="evenodd" d="M1 1h10v10H1zM3 3v2h2V3zM7 3v2h2V3zM3 7v2h2V7zM7 7v2h2V7z" />
    </svg>
  );
}
