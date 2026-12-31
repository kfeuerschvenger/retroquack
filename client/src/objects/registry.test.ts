import { CHAIR_IDS, CHAIRS, isChairId, PLACES } from '@retroquack/shared';
import { describe, expect, it, vi } from 'vitest';
import { OfficeBridge } from '../bridge/officeBridge.ts';
import type { OfficeSession } from '../net/session.ts';
import { WINDOWS } from '../ui/windows.ts';
import { declarationOf, OBJECT_IDS, OBJECT_SPRITES, runAction, spokenName, triggerObject, usableBy, usableNow, WINDOW_IDS, type ObjectContext } from './registry.ts';

describe('the registry of objects', () => {
  it('declares every place of the layout, in the order in which they are offered', () => {
    expect(OBJECT_IDS).toEqual(Object.keys(PLACES));
    expect(OBJECT_IDS).toEqual(['board', 'cabinet', 'wardrobe', 'news', 'feedback', 'gong', 'redButton', 'duckCrate', 'coffee', 'purpleChair', 'redChair', 'greenChair']);
  });

  it('has a window for each object that opens one, and only for those', () => {
    expect(Object.keys(WINDOWS).sort()).toEqual([...WINDOW_IDS].sort());
    expect(WINDOW_IDS).toEqual(OBJECT_IDS.filter((id) => id !== 'gong' && id !== 'redButton' && id !== 'duckCrate' && id !== 'coffee' && !isChairId(id)));
  });

  it('names the pictures that the scene loads, one open picture for each window', () => {
    for (const id of WINDOW_IDS) {
      const { closed, open } = declarationOf(id).sprites;
      expect(OBJECT_SPRITES).toContain(closed);
      expect(OBJECT_SPRITES).toContain(open);
    }
    expect(new Set(OBJECT_SPRITES).size).toBe(OBJECT_SPRITES.length);
  });

  it('keeps how each object asks for attention', () => {
    expect(OBJECT_IDS.map((id) => [id, declarationOf(id).attention])).toEqual([
      ['board', 'untilUsed'],
      ['cabinet', 'untilUsed'],
      ['wardrobe', 'untilUsed'],
      ['news', 'newsUnseen'],
      ['feedback', 'untilUsed'],
      ['gong', 'untilUsed'],
      ['redButton', 'untilUsed'],
      ['duckCrate', 'untilUsed'],
      ['coffee', 'untilUsed'],
      ...CHAIR_IDS.map((id) => [id, 'untilUsed']),
    ]);
  });
});

describe('the chairs in the registry', () => {
  it('are declared from the layout, alike but for their colour and their row of the sheet', () => {
    const declared = CHAIR_IDS.map(declarationOf);
    expect(declared.map(({ label }) => label.name)).toEqual(['Silla con ruedas', 'Silla con ruedas', 'Silla con ruedas']);
    expect(CHAIRS.map(({ id }) => spokenName(id))).toEqual(['Silla con ruedas morada', 'Silla con ruedas roja', 'Silla con ruedas verde']);
    expect(declared.map(({ sprites }) => sprites.frame)).toEqual([0, 5, 10]);
    expect(declared.map(({ kind, contact }) => [kind, contact])).toEqual(CHAIR_IDS.map(() => ['chair', true]));
  });

  it('are a sheet that the office loads as a sheet, and not as a single picture', () => {
    expect(OBJECT_SPRITES).not.toContain('chairs');
  });
});

describe('using an object', () => {
  it('asks the office for every object alike, whether it opens a window or not', () => {
    const bridge = new OfficeBridge();
    const used = vi.fn();
    const opened = vi.fn();
    bridge.on('use', used);
    bridge.on('open', opened);
    triggerObject(bridge, 'feedback');
    triggerObject(bridge, 'redButton');
    expect(used.mock.calls).toEqual([['feedback'], ['redButton']]);
    expect(opened).not.toHaveBeenCalled();
  });

  it('runs the action of an object that has one, and nothing for a window object', () => {
    // A red button that plays a sound is one declaration, and the office needs nothing else to use it.
    const press = vi.fn();
    const objects = { board: { use: { kind: 'window' } }, redButton: { use: { kind: 'action', run: press } } } as const;
    const context = { session: {} as OfficeSession, bridge: new OfficeBridge() } satisfies ObjectContext;
    runAction('redButton', context, objects);
    expect(press).toHaveBeenCalledWith(context);
    runAction('board', context, objects);
    expect(press).toHaveBeenCalledOnce();
  });
});

describe('the gong', () => {
  const sessionOf = (facilitator: string, focus: boolean) => {
    const setFocus = vi.fn();
    const session = { id: 'me', facilitator, setFocus, state: { chaos: { focus } } } as unknown as OfficeSession;
    return { session, setFocus };
  };

  it('toggles focus mode for the facilitator', () => {
    for (const focus of [false, true]) {
      const { session, setFocus } = sessionOf('me', focus);
      runAction('gong', { session, bridge: new OfficeBridge() });
      expect(setFocus).toHaveBeenCalledWith(!focus);
    }
  });

  it('does nothing for anybody else, who may not use it', () => {
    const { session, setFocus } = sessionOf('other', false);
    runAction('gong', { session, bridge: new OfficeBridge() });
    expect(setFocus).not.toHaveBeenCalled();
    expect(usableBy('gong', false)).toBe(false);
    expect(usableBy('gong', true)).toBe(true);
    expect(usableBy('board', false)).toBe(true);
  });

  it('loads the pictures of its strike', () => {
    expect(OBJECT_SPRITES).toEqual(expect.arrayContaining(['gong-closed', 'gong-strike-1', 'gong-strike-2']));
  });
});

describe('the red button', () => {
  const sessionOf = (restEndsAt: number, { clockSynced = true, event = '' } = {}) => {
    const pressRedButton = vi.fn();
    const session = { id: 'me', facilitator: '', pressRedButton, serverNow: () => 1000, clockSynced, state: { chaos: { focus: false, event, restEndsAt }, retro: { phase: '' } } } as unknown as OfficeSession;
    return { session, pressRedButton };
  };

  it('asks the server for an event, whoever presses it', () => {
    const { session, pressRedButton } = sessionOf(0);
    runAction('redButton', { session, bridge: new OfficeBridge() });
    expect(pressRedButton).toHaveBeenCalledOnce();
    expect(usableBy('redButton', false)).toBe(true);
  });

  it('answers a press that would be refused on this page, and sends nothing', () => {
    const bridge = new OfficeBridge();
    const pressed = vi.fn();
    bridge.on('pressed', pressed);
    for (const restEndsAt of [0, 5000]) {
      const { session, pressRedButton } = sessionOf(restEndsAt);
      runAction('redButton', { session, bridge });
      expect(pressRedButton).toHaveBeenCalledTimes(restEndsAt === 0 ? 1 : 0);
    }
    expect(pressed.mock.calls).toEqual([[true], [false]]);
  });

  it.each([
    ['the rest is about to end', 2000, {}],
    ['the clock of the server is not known yet', 60_000, { clockSynced: false }],
  ])('sends a press that the server may accept, because %s', (_case, restEndsAt, about) => {
    const { session, pressRedButton } = sessionOf(restEndsAt, about);
    runAction('redButton', { session, bridge: new OfficeBridge() });
    expect(pressRedButton).toHaveBeenCalledOnce();
  });

  it('does not send a press while an event runs, however little the page knows the time', () => {
    const { session, pressRedButton } = sessionOf(0, { clockSynced: false, event: 'disco' });
    runAction('redButton', { session, bridge: new OfficeBridge() });
    expect(pressRedButton).not.toHaveBeenCalled();
  });

  it('does not count a refused press as a use, so that its arrow stays', () => {
    expect(usableNow('redButton', sessionOf(0).session)).toBe(true);
    expect(usableNow('redButton', sessionOf(2000).session)).toBe(false);
    expect(usableNow('board', sessionOf(2000).session)).toBe(true);
    expect(usableNow('gong', sessionOf(0).session)).toBe(false);
  });
});

describe('holding the input of the office', () => {
  it('stays locked until every holder has let go, and a holder that lets go twice frees nothing else', () => {
    const bridge = new OfficeBridge();
    const window = bridge.holdInput();
    const dialog = bridge.holdInput();
    expect(bridge.inputLocked).toBe(true);
    window();
    window();
    expect(bridge.inputLocked).toBe(true);
    dialog();
    expect(bridge.inputLocked).toBe(false);
  });
});
