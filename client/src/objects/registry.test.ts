import { PLACES } from '@retroquack/shared';
import { describe, expect, it, vi } from 'vitest';
import { OfficeBridge } from '../bridge/officeBridge.ts';
import type { OfficeSession } from '../net/session.ts';
import { WINDOWS } from '../ui/windows.ts';
import { declarationOf, OBJECT_IDS, OBJECT_SPRITES, runAction, triggerObject, usableBy, usableNow, WINDOW_IDS, type ObjectContext } from './registry.ts';

describe('the registry of objects', () => {
  it('declares every place of the layout, in the order in which they are offered', () => {
    expect(OBJECT_IDS).toEqual(Object.keys(PLACES));
    expect(OBJECT_IDS).toEqual(['board', 'cabinet', 'wardrobe', 'news', 'feedback', 'gong', 'redButton', 'duckCrate', 'coffee', 'chair']);
  });

  it('has a window for each object that opens one, and only for those', () => {
    expect(Object.keys(WINDOWS).sort()).toEqual([...WINDOW_IDS].sort());
    expect(WINDOW_IDS).toEqual(OBJECT_IDS.filter((id) => id !== 'gong' && id !== 'redButton' && id !== 'duckCrate' && id !== 'coffee' && id !== 'chair'));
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
      ['chair', 'untilUsed'],
    ]);
  });
});

describe('using an object', () => {
  it('opens the window of an object that has one', () => {
    const bridge = new OfficeBridge();
    const opened = vi.fn();
    const acted = vi.fn();
    bridge.on('open', opened);
    bridge.on('act', acted);
    triggerObject(bridge, 'feedback');
    expect(opened).toHaveBeenCalledWith('feedback');
    expect(acted).not.toHaveBeenCalled();
  });

  it('runs the action of an object that has none, without opening anything', () => {
    // A red button that plays a sound is one declaration, and the office needs nothing else to use it.
    const press = vi.fn();
    const objects = { board: { use: { kind: 'window' } }, redButton: { use: { kind: 'action', run: press } } } as const;
    const bridge = new OfficeBridge();
    const opened = vi.fn();
    const acted = vi.fn();
    bridge.on('open', opened);
    bridge.on('act', acted);
    triggerObject(bridge, 'redButton' as never, objects);
    expect(opened).not.toHaveBeenCalled();
    expect(acted).toHaveBeenCalledWith('redButton');
    const context = { session: {} as OfficeSession, bridge } satisfies ObjectContext;
    runAction('redButton' as never, context, objects);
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
  const sessionOf = (restEndsAt: number) => {
    const pressRedButton = vi.fn();
    const session = { id: 'me', facilitator: '', pressRedButton, serverNow: () => 1000, state: { chaos: { focus: false, event: '', restEndsAt }, retro: { phase: '' } } } as unknown as OfficeSession;
    return { session, pressRedButton };
  };

  it('asks the server for an event, whoever presses it', () => {
    const { session, pressRedButton } = sessionOf(0);
    runAction('redButton', { session, bridge: new OfficeBridge() });
    expect(pressRedButton).toHaveBeenCalledOnce();
    expect(usableBy('redButton', false)).toBe(true);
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
