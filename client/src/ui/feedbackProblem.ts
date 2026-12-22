import { feedbackSchema, type FeedbackRequest } from '@retroquack/shared';
import type { es } from './es.ts';

export type FeedbackProblem = keyof typeof es.feedback.problems;

/** What is wrong with a form, or the request to send when nothing is. The text is checked first because it is the one that is required. */
export function feedbackProblem(text: string, name: string): { request: FeedbackRequest; problem: null } | { request: null; problem: FeedbackProblem } {
  const result = feedbackSchema.safeParse({ text, name });
  if (result.success) {return { request: result.data, problem: null };}
  return { request: null, problem: result.error.issues.some((issue) => issue.path[0] === 'text') ? 'noText' : 'badName' };
}
