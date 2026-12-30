import { CHAIRS, PLACES } from '@retroquack/shared';
import type { OfficeRoomState } from '@retroquack/shared';
import type Phaser from 'phaser';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OfficeBridge, type ObjectId } from '../bridge/officeBridge.ts';
import { setMotionSetting } from '../net/motionSetting.ts';
import type { OfficeSession } from '../net/session.ts';
import { ObjectResponses } from './ObjectResponses.ts';
import { ResponseCues } from './responseCues.ts';
import { ResponsePlayer } from './ResponsePlayer.ts';
import type { ResponseName, Step } from './responses.ts';

vi.mock('phaser', () => ({ default: { Math: { Vector2: class { x: number; y: number; constructor(x: number, y: number) { this.x = x; this.y = y; } } } } }));

/** Longer than any response. */
const LATER = 5000;

/** What each object and each extra shows at the moments that are asked, as one line per change. */
function stage() {
  const log: string[] = [];
  const shown = ({ frame, dx = 0, dy = 0 }: Step) => `${frame ?? '-'},${dx},${dy}`;
  const player = new ResponsePlayer({
    object: (id) => ({ pose: (step, sheet) => log.push(`${id} ${sheet ?? 'own'} ${shown(step)}`), rest: () => log.push(`${id} rest`) }),
    extra: (id, name) => ({ show: (step) => log.push(`${id} ${name} ${shown(step)}`), hide: () => log.push(`${id} ${name} off`) }),
  });
  /** Plays a response and answers what changed at each moment of it. */
  const run = (id: ObjectId, name: ResponseName, reduced: boolean, moments: readonly number[]) => {
    log.length = 0;
    player.play(id, name, 0, reduced);
    const seen = [log.splice(0)];
    for (const moment of moments) {
      player.update(moment, reduced);
      seen.push(log.splice(0));
    }
    return seen;
  };
  return { player, log, run };
}

afterEach(() => {
  setMotionSetting('system');
  localStorage.clear();
  vi.restoreAllMocks();
});

describe('the sequence of a response', () => {
  it('sinks the button and springs it back, with its ring from the moment that it is down', () => {
    const { run } = stage();
    const seen = run('redButton', 'press', false, [40, 130, 190, 220]);
    expect(seen).toEqual([
      ['redButton red-button-press 1,0,0', 'redButton ring off'],
      ['redButton red-button-press 2,0,0', 'redButton ring 0,0,0'],
      ['redButton red-button-press 1,0,0', 'redButton ring 1,0,0'],
      ['redButton ring 2,0,0'],
      ['redButton rest', 'redButton ring off'],
    ]);
  });

  it('only sinks the button with reduced motion', () => {
    expect(stage().run('redButton', 'press', true, [189, 190])).toEqual([['redButton red-button-press 2,0,0'], ['redButton red-button-press 2,0,0'], ['redButton rest']]);
  });

  it('jams the button half way and rattles it, without a ring', () => {
    const seen = stage().run('redButton', 'jam', false, [50, 90, 130, 200]);
    expect(seen).toEqual([['redButton red-button-press 1,0,0'], ['redButton red-button-press 1,-1,0'], ['redButton red-button-press 1,1,0'], ['redButton red-button-press 1,0,0'], ['redButton rest']]);
  });

  it('only shows the button half sunk with reduced motion', () => {
    expect(stage().run('redButton', 'jam', true, [199, 200])).toEqual([['redButton red-button-press 1,0,0'], ['redButton red-button-press 1,0,0'], ['redButton rest']]);
  });

  it('makes the coffee machine jump and blink for as long as its steam rises, a second and a half', () => {
    const seen = stage().run('coffee', 'serve', false, [150, 300, 1499, 1500]);
    expect(seen.map(([machine]) => machine)).toEqual([...['1,0,0', '2,0,0', '1,0,0', '2,0,0'].map((pose) => `coffee coffee-counter-shake ${pose}`), 'coffee rest']);
    expect(seen[0]?.[1]).toBe('coffee steam 0,0,0');
    expect(seen[3]?.[1]).toBe('coffee steam 9,0,0');
    expect(seen[4]).toEqual(['coffee rest', 'coffee steam off']);
  });

  it('shows the machine lit and one still steam with reduced motion', () => {
    const lit = ['coffee coffee-counter-shake 3,0,0', 'coffee steam 5,0,0'];
    expect(stage().run('coffee', 'serve', true, [999, 1500])).toEqual([lit, lit, ['coffee rest', 'coffee steam off']]);
  });

  it.each([
    [false, [70, 180, 260], ['1,0,0', '2,0,0', '3,0,0']],
    [true, [70, 180, 260], ['2,-1,0', '2,-1,0', '2,-1,0']],
  ])('pops the duck of the crate (reduced motion: %s)', (reduced, moments, poses) => {
    const seen = stage().run('duckCrate', 'pop', reduced, moments);
    expect(seen).toEqual([...poses.map((pose) => [`duckCrate duck-crate-pop ${pose}`]), ['duckCrate rest']]);
  });

  it.each([
    ['bounce', 'cabinet', [50, 100, 150, 200, 250], [-3, -5, -3, 0, -2]],
    ['dip', 'redChair', [60, 120, 180, 240], [2, 3, 2, 1]],
  ] as const)('moves by whole pixels and ends at rest for a %s, and does nothing with reduced motion', (name, id, moments, lifts) => {
    const { run } = stage();
    expect(run(id, name, false, moments)).toEqual([...lifts.map((dy) => [`${id} own -,0,${dy}`]), [`${id} rest`]]);
    expect(run(id, name, true, [10])).toEqual([[], []]);
  });

  it('is put away when the setting of the animations changes while it plays', () => {
    const { player, log } = stage();
    player.play('coffee', 'serve', 0, false);
    log.length = 0;
    player.update(10, true);
    player.update(20, true);
    expect(log).toEqual(['coffee rest', 'coffee steam off']);
  });

  it('gives way to the next one of the same object', () => {
    const { player, log } = stage();
    player.play('redButton', 'press', 0, false);
    player.update(100, false);
    log.length = 0;
    player.play('redButton', 'jam', 110, false);
    expect(log).toEqual(['redButton rest', 'redButton ring off', 'redButton red-button-press 1,0,0']);
  });

  it('does not start in a hidden tab, so that nothing old shows on the way back', () => {
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    const { player, log } = stage();
    player.play('redButton', 'press', 0, false);
    player.update(10, false);
    expect(log).toEqual([]);
  });
});

/** A shared state with only what the responses are read from. */
function shared() {
  const person = (coffee: number) => ({ coffee });
  const state = {
    chaos: { event: '' },
    ducks: new Map([['resident', { rain: false }]]),
    people: new Map([['me', person(0)], ['other', person(0)]]),
    chairs: new Map(CHAIRS.map(({ id }) => [id, { rider: '' }])),
  };
  return { state, as: state as unknown as OfficeRoomState, person };
}

/** Everything that the state can say happened, at once. */
function everything({ state, person }: ReturnType<typeof shared>) {
  state.chaos.event = 'disco';
  state.ducks.set('duck-1', { rain: false });
  state.people.set('other', person(1));
  state.chairs.set('redChair', { rider: 'other' });
}

describe('what the state says happened', () => {
  it('is the start of an event, a released duck, a cup of somebody else and a rider who gets on', () => {
    const made = shared();
    const cues = new ResponseCues();
    expect(cues.read(made.as, 'me')).toEqual([]);
    everything(made);
    expect(cues.read(made.as, 'me').map(({ id, response }) => `${id} ${response}`).sort()).toEqual(['coffee serve', 'duckCrate pop', 'redButton press', 'redChair dip']);
    expect(cues.read(made.as, 'me')).toEqual([]);
  });

  it('is nothing for who enters later, or comes back after a lost connection', () => {
    const made = shared();
    const cues = new ResponseCues();
    cues.read(made.as, 'me');
    cues.forget();
    everything(made);
    expect(cues.read(made.as, 'me')).toEqual([]);
    expect(new ResponseCues().read(made.as, 'me')).toEqual([]);
  });

  it('is not a cup of this person, a rain duck, a rider who gets off, nor somebody or a chair that just arrived', () => {
    const made = shared();
    const { state, person } = made;
    state.chairs.set('redChair', { rider: 'other' });
    state.chairs.delete('greenChair');
    const cues = new ResponseCues();
    cues.read(made.as, 'me');
    state.people.set('me', person(1));
    state.people.set('newcomer', person(2));
    state.ducks.set('rain-2', { rain: true });
    state.chairs.set('redChair', { rider: '' });
    state.chairs.set('greenChair', { rider: 'other' });
    expect(cues.read(made.as, 'me')).toEqual([]);
  });
});

/** The responses of an office whose scene, session and objects are fakes. */
function office() {
  const made = shared();
  const messages = new Map<string, () => void>();
  let online = true;
  let onConnection = () => {};
  const send = vi.fn();
  const session = {
    id: 'me',
    on: (type: string, listener: () => void) => {
      messages.set(type, listener);
      return () => {};
    },
    subscribe: (listener: () => void) => {
      onConnection = listener;
      return () => {};
    },
    getConnection: () => ({ online }),
    pressRedButton: send,
  } as unknown as OfficeSession;
  const image = { setOrigin: () => image, setDepth: () => image, setVisible: vi.fn(() => image), setFrame: () => image };
  const shake = vi.fn();
  const scene = { add: { image: vi.fn(() => image) }, cameras: { main: { width: 800, height: 600, zoom: 2, shake } } };
  const posed: string[] = [];
  const bridge = new OfficeBridge();
  const responses = new ObjectResponses(scene as unknown as Phaser.Scene, {
    session,
    bridge,
    object: (id) => ({ pose: (step) => posed.push(`${id} ${step.frame}`), rest: () => posed.push(`${id} rest`) }),
  });
  responses.listen();
  responses.sync(made.as);
  const start = () => {
    made.state.chaos.event = 'disco';
    responses.sync(made.as);
  };
  const connect = (value: boolean) => {
    online = value;
    onConnection();
  };
  return { ...made, responses, bridge, posed, shake, send, messages, start, connect, scene };
}

describe('the responses of the office', () => {
  beforeEach(() => setMotionSetting('full'));

  it('shakes the view only for who pressed, by two world pixels for 120 ms', () => {
    const mine = office();
    mine.bridge.emit('pressed', true);
    mine.start();
    expect(mine.shake).toHaveBeenCalledExactlyOnceWith(120, expect.objectContaining({ x: 2 / 1600, y: 2 / 1200 }));
    const theirs = office();
    theirs.start();
    expect(theirs.shake).not.toHaveBeenCalled();
    expect(theirs.posed).toEqual(['redButton 1']);
  });

  it('does not shake with reduced motion', () => {
    setMotionSetting('reduced');
    const made = office();
    made.bridge.emit('pressed', true);
    made.start();
    expect(made.shake).not.toHaveBeenCalled();
    expect(made.posed).toEqual(['redButton 2']);
  });

  it('jams the button for a press that was not sent, and sends nothing', () => {
    const made = office();
    made.bridge.emit('pressed', false);
    expect(made.posed).toEqual(['redButton 1']);
    expect(made.send).not.toHaveBeenCalled();
    expect(made.shake).not.toHaveBeenCalled();
  });

  it.each([
    ['one that was not sent', (made: ReturnType<typeof office>) => made.bridge.emit('pressed', false)],
    ['a lost connection', (made: ReturnType<typeof office>) => {
      made.connect(false);
      made.connect(true);
      made.responses.sync(made.as);
    }],
  ])('does not shake for an event that follows a press and then %s', (_case, after) => {
    const made = office();
    made.bridge.emit('pressed', true);
    after(made);
    made.start();
    expect(made.shake).not.toHaveBeenCalled();
  });

  it('serves this person when the server says so, also without a change of the cups', () => {
    const made = office();
    made.messages.get('coffeeServed')?.();
    expect(made.posed).toEqual(['coffee 1']);
    expect(made.scene.add.image).toHaveBeenCalledWith(PLACES.coffee.at.x - 18, PLACES.coffee.at.y - 70, 'coffee-steam', 0);
  });

  it('plays nothing of what happened while the connection was down', () => {
    const made = office();
    made.connect(false);
    made.connect(true);
    everything(made);
    made.responses.sync(made.as);
    expect(made.posed).toEqual([]);
  });

  it('puts the objects back once their time is up', () => {
    const made = office();
    made.start();
    made.responses.update(performance.now() + LATER);
    expect(made.posed).toEqual(['redButton 1', 'redButton rest']);
  });
});
