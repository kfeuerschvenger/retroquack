import { describe, expect, it } from 'vitest';
import { dissolvesStacks, isPrivateWriting, neighbourPhase, notesRevealed, PHASE, PHASE_RULES, PHASES, retroEditable, reviewingActions, type Phase } from './retro.ts';
import { votingAllowed } from './vote.ts';

describe('phase rules', () => {
  it('names every phase after itself, in the order that they are walked', () => {
    expect(Object.entries(PHASE).every(([name, phase]) => name === phase)).toBe(true);
    expect([...PHASES]).toEqual(Object.values(PHASE));
  });

  it('links each phase to the one before and after it in the order of the list', () => {
    PHASES.forEach((phase, index) => {
      expect(PHASE_RULES[phase].next).toBe(PHASES[index + 1] ?? null);
      expect(PHASE_RULES[phase].back).toBe(PHASES[index - 1] ?? null);
      expect(neighbourPhase(phase, 'next')).toBe(PHASES[index + 1]);
      expect(neighbourPhase(phase, 'back')).toBe(PHASES[index - 1]);
    });
  });

  it('answers each predicate for every phase', () => {
    const column = (predicate: (phase: Phase) => boolean) => PHASES.filter((phase) => predicate(phase));
    expect(column(notesRevealed)).toEqual(['reveal', 'discussion', 'closing']);
    expect(column(votingAllowed)).toEqual(['reveal', 'discussion', 'closing']);
    expect(column(dissolvesStacks)).toEqual(['waiting', 'writing']);
    expect(column(isPrivateWriting)).toEqual(['writing']);
    expect(column(retroEditable)).toEqual(['waiting']);
    expect(column(reviewingActions)).toEqual(['closing']);
  });

  it('answers false for every predicate while no retro is open', () => {
    expect([null, undefined].flatMap((phase) => [isPrivateWriting(phase), retroEditable(phase), reviewingActions(phase), votingAllowed(phase ?? undefined)])).toEqual(Array(8).fill(false));
  });

  it('takes the stacks apart exactly in the phases that keep notes hidden', () => {
    expect(PHASES.every((phase) => dissolvesStacks(phase) === !notesRevealed(phase))).toBe(true);
  });
});
