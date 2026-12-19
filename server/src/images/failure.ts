/** Why an image was not kept. The codes are the ones that the client turns into a message, and `IMAGE_ERRORS` of the shared package lists them. */
export type ImageFailureCode = 'unauthorized' | 'rateLimited' | 'busy' | 'tooLarge' | 'unsupported' | 'corrupt' | 'tooManyFrames' | 'tooSlow' | 'notAllowed' | 'unreachable' | 'full' | 'failed';

export class ImageFailure extends Error {
  readonly code: ImageFailureCode;

  constructor(code: ImageFailureCode, detail?: string) {
    super(detail ? `${code}: ${detail}` : code);
    this.name = 'ImageFailure';
    this.code = code;
  }
}

/** The HTTP status for each failure. */
export const FAILURE_STATUS: Record<ImageFailureCode, number> = {
  unauthorized: 401,
  rateLimited: 429,
  busy: 503,
  tooLarge: 413,
  unsupported: 415,
  corrupt: 422,
  tooManyFrames: 422,
  tooSlow: 504,
  notAllowed: 403,
  unreachable: 502,
  full: 507,
  failed: 500,
};
