import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { OfficeBridge } from '../bridge/officeBridge.ts';
import { es } from '../ui/es.ts';
import { ObjectLabel } from '../ui/ObjectLabel.tsx';
import { SoundToggle } from '../ui/SoundToggle.tsx';
import { browserContext, GONG_PARTIALS, GongSound, LIMITER, OUTPUT_GAIN, unlockOnGesture, type GongContext } from './gongSound.ts';

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.restoreAllMocks();
});

const param = () => ({ value: 1, setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() });

/** A context that starts suspended, as a browser gives it before a gesture, and records what is built on it. */
function fakeContext() {
  const gains: { gain: ReturnType<typeof param>; connect: () => void }[] = [];
  const oscillators: { frequency: ReturnType<typeof param>; connect: () => void; start: () => void; stop: (at: number) => void }[] = [];
  const limiter = { threshold: param(), knee: param(), ratio: param(), attack: param(), release: param(), connect: vi.fn() };
  const context = {
    state: 'suspended',
    currentTime: 5,
    destination: {},
    resume: vi.fn(async () => {
      context.state = 'running';
    }),
    createGain: () => {
      const node = { gain: param(), connect: vi.fn() };
      gains.push(node);
      return node;
    },
    createDynamicsCompressor: () => limiter,
    createOscillator: () => {
      const node = { type: 'sine', frequency: param(), connect: vi.fn(), start: vi.fn(), stop: vi.fn() };
      oscillators.push(node);
      return node;
    },
  };
  return { context, gains, limiter, oscillators, sound: new GongSound(() => context as unknown as GongContext) };
}

describe('the sound of the gong', () => {
  it('skips a strike until a gesture has resumed the context, which is created once', async () => {
    const { context, oscillators } = fakeContext();
    const create = vi.fn(() => context as unknown as GongContext);
    const sound = new GongSound(create);
    sound.strike();
    expect(create).not.toHaveBeenCalled();
    context.resume.mockImplementationOnce(async () => {});
    sound.unlock();
    sound.strike();
    expect(oscillators).toHaveLength(0);
    sound.unlock();
    sound.unlock();
    expect(create).toHaveBeenCalledOnce();
    expect(context.resume).toHaveBeenCalledTimes(2);
  });

  it('rings every partial from the time of the context and lets it decay', () => {
    const { sound, gains, oscillators } = fakeContext();
    sound.unlock();
    sound.strike();
    expect(oscillators.map((node) => node.frequency.value)).toEqual(GONG_PARTIALS.map((partial) => partial.frequency));
    expect(oscillators[0]?.stop).toHaveBeenCalledWith(5 + GONG_PARTIALS[0].decaySeconds);
    sound.strike();
    // One output for the page, and one envelope for each partial of each strike.
    expect(gains).toHaveLength(1 + 2 * GONG_PARTIALS.length);
  });

  it('raises each partial after its own attack and lets it decay until its own end', () => {
    const { sound, gains } = fakeContext();
    sound.unlock();
    sound.strike();
    const envelopes = gains.slice(1).map(({ gain }) => ({ rise: gain.linearRampToValueAtTime.mock.calls[0], fall: gain.exponentialRampToValueAtTime.mock.calls[0] }));
    expect(envelopes).toEqual(GONG_PARTIALS.map(({ gain, attackSeconds, decaySeconds }) => ({ rise: [gain, 5 + attackSeconds], fall: [expect.any(Number), 5 + decaySeconds] })));
    // The bloom: the body rises later the higher it is, and it rings for seconds.
    const body = GONG_PARTIALS.filter((partial) => partial.type === 'sine');
    expect(body.map((partial) => partial.attackSeconds)).toEqual(body.map((partial) => partial.attackSeconds).sort((a, b) => a - b));
    expect(body[0]?.decaySeconds).toBeGreaterThanOrEqual(8);
  });

  it('resumes a context that was interrupted', () => {
    const { context, sound } = fakeContext();
    context.state = 'interrupted';
    sound.unlock();
    expect(context.resume).toHaveBeenCalledOnce();
  });

  it('is loud, and reaches the speakers only through the limiter', () => {
    const { context, sound, gains, limiter } = fakeContext();
    sound.unlock();
    sound.strike();
    expect(gains[0]?.connect).toHaveBeenCalledExactlyOnceWith(limiter);
    expect(limiter.connect).toHaveBeenCalledExactlyOnceWith(context.destination);
    expect([limiter.threshold.value, limiter.ratio.value]).toEqual([LIMITER.threshold, LIMITER.ratio]);
    expect(OUTPUT_GAIN).toBeGreaterThanOrEqual(0.8);
  });

  it('is silent while muted, remembers it and cuts a gong that rings', () => {
    const { sound, gains, oscillators } = fakeContext();
    sound.unlock();
    sound.strike();
    expect(gains[0]?.gain.value).toBe(OUTPUT_GAIN);
    sound.setMuted(true);
    expect(gains[0]?.gain.value).toBe(0);
    sound.strike();
    expect(oscillators).toHaveLength(GONG_PARTIALS.length);
    expect(new GongSound(() => null).getMuted()).toBe(true);
    sound.setMuted(false);
    expect(gains[0]?.gain.value).toBe(OUTPUT_GAIN);
    expect(new GongSound(() => null).getMuted()).toBe(false);
  });

  it('never throws without Web Audio, without storage or with a broken context', () => {
    expect(browserContext()).toBeNull();
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('refused');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('refused');
    });
    const refused = new GongSound(() => {
      throw new Error('no audio');
    });
    expect(refused.getMuted()).toBe(false);
    refused.setMuted(true);
    expect(refused.getMuted()).toBe(true);
    expect(() => refused.unlock()).not.toThrow();
    const broken = new GongSound(() => ({ state: 'running' }) as GongContext);
    broken.unlock();
    expect(() => broken.strike()).not.toThrow();
  });

  it('unlocks on a click or a key until it is told to stop', () => {
    const sound = new GongSound(() => null);
    const unlock = vi.spyOn(sound, 'unlock');
    const stop = unlockOnGesture(sound, document);
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    document.body.dispatchEvent(new Event('keydown', { bubbles: true }));
    document.body.dispatchEvent(new Event('pointerup', { bubbles: true }));
    stop();
    document.body.dispatchEvent(new Event('keydown', { bubbles: true }));
    expect(unlock).toHaveBeenCalledTimes(3);
  });
});

describe('the gong in the interface', () => {
  it('has a mute toggle that is pressed while muted', async () => {
    render(<SoundToggle sound={new GongSound(() => null)} />);
    await userEvent.click(screen.getByRole('button', { name: es.sound.mute, pressed: false }));
    expect(screen.getByRole('button', { name: es.sound.mute, pressed: true })).toBeTruthy();
  });

  it('says who may ring it and does nothing for anybody else', async () => {
    const bridge = new OfficeBridge();
    const acted = vi.fn();
    bridge.on('act', acted);
    bridge.update({ objects: { gong: { x: 0, y: 0, width: 36, height: 52 } } });
    const { rerender } = render(<ObjectLabel bridge={bridge} id="gong" locked />);
    const label = screen.getByRole('button', { name: new RegExp(es.objects.gong.restricted) });
    expect(label.getAttribute('aria-disabled')).toBe('true');
    await userEvent.click(label, { pointerEventsCheck: 0 });
    expect(acted).not.toHaveBeenCalled();
    rerender(<ObjectLabel bridge={bridge} id="gong" />);
    await userEvent.click(screen.getByRole('button', { name: new RegExp(es.objects.gong.action) }), { pointerEventsCheck: 0 });
    expect(acted).toHaveBeenCalledWith('gong');
  });
});
