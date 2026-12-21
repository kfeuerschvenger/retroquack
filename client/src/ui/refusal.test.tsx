import { REFUSAL } from '@retroquack/shared';
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { es } from './es.ts';
import { refusalKey } from './refusal.ts';
import { useRequest } from './useRequest.ts';

describe('refusalKey', () => {
  it('reads each code against the copy that the window has', () => {
    expect(refusalKey(REFUSAL.notFacilitator, es.retro.problems)).toBe('notFacilitator');
    expect(refusalKey(REFUSAL.absent, es.board.problems)).toBe('absent');
    expect(refusalKey(REFUSAL.invalid, es.vote.problems)).toBe('invalid');
    expect(refusalKey(REFUSAL.wrongKey, es.facilitator.problems)).toBe('wrongKey');
    expect(refusalKey(REFUSAL.tooManyAttempts, es.facilitator.problems)).toBe('tooManyAttempts');
  });

  it('tells taken from conflict by the copy, because both are 409', () => {
    expect(refusalKey(REFUSAL.taken, es.facilitator.problems)).toBe('taken');
    expect(refusalKey(REFUSAL.conflict, es.retro.problems)).toBe('conflict');
  });

  it('says that the office is not available for a code that the copy has no line for', () => {
    expect(refusalKey(REFUSAL.invalid, es.board.problems)).toBe('unavailable');
    expect(refusalKey(REFUSAL.wrongKey, es.retro.problems)).toBe('unavailable');
    expect(refusalKey(REFUSAL.unavailable, es.retro.problems)).toBe('unavailable');
    expect(refusalKey(999, es.retro.problems)).toBe('unavailable');
  });
});

describe('useRequest', () => {
  it('is pending while the request is on its way, keeps a second one out, and shows why it was refused', async () => {
    const { result } = renderHook(() => useRequest(es.retro.problems));
    let finish: (answer: { ok: false; code: number }) => void = () => {};
    let first!: Promise<boolean>;
    act(() => {
      first = result.current.run(() => new Promise((resolve) => (finish = resolve)));
    });
    expect(result.current.pending).toBe(true);
    let second = true;
    await act(async () => {
      second = await result.current.run(async () => ({ ok: true }));
    });
    expect(second).toBe(false);
    await act(async () => {
      finish({ ok: false, code: REFUSAL.notFacilitator });
      await first;
    });
    expect(result.current.pending).toBe(false);
    expect(result.current.problem).toBe('notFacilitator');
    expect(result.current.message).toBe(es.retro.problems.notFacilitator);
  });

  it('clears the problem with the next request, and reads the reason of a feature that answers with one', async () => {
    const { result } = renderHook(() => useRequest(es.vote.problems));
    await act(async () => void (await result.current.run(async () => ({ ok: false, reason: 'closed' }))));
    expect(result.current.problem).toBe('closed');
    await act(async () => {
      expect(await result.current.run(async () => ({ ok: true }))).toBe(true);
    });
    expect(result.current.problem).toBeNull();
    expect(result.current.message).toBeNull();
  });
});
