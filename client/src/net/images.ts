import { IMAGE_ERRORS, IMAGE_MAX_BYTES, imageStoredSchema, IMAGES_ROUTE, TICKET_HEADER, type ImageError, type ImageStored } from '@retroquack/shared';

/** An image that the server did not take, with the reason that the interface turns into a message. */
export class ImageProblem extends Error {
  readonly reason: ImageError;

  constructor(reason: ImageError) {
    super(reason);
    this.reason = reason;
  }
}

const HTTP_OK = 200;
const HTTP_PAYLOAD_TOO_LARGE = 413;

function reasonOf(status: number, body: unknown): ImageError {
  const error = (body as { error?: unknown } | null)?.error;
  if (typeof error === 'string' && (IMAGE_ERRORS as readonly string[]).includes(error)) {return error as ImageError;}
  return status === HTTP_PAYLOAD_TOO_LARGE ? 'tooLarge' : 'failed';
}

function parse(status: number, text: string): ImageStored {
  let body: unknown = null;
  try {
    body = JSON.parse(text);
  } catch {
    // An answer that is not JSON is a failure, and says nothing else.
  }
  const stored = imageStoredSchema.safeParse(body);
  if (status === HTTP_OK && stored.success) {return stored.data;}
  throw new ImageProblem(reasonOf(status, body));
}

const ACCEPTED = /^image\/(gif|png|jpeg|webp)$/;

/** Whether a file looks like something that the server takes. The server checks the bytes again: this only spares a long upload that would be refused. */
export function checkFile(file: File): ImageError | null {
  if (file.size > IMAGE_MAX_BYTES) {return 'tooLarge';}
  if (file.type !== '' && !ACCEPTED.test(file.type)) {return 'unsupported';}
  return null;
}

/** Sends a file, and reports how much of it has gone. XMLHttpRequest is used because `fetch` cannot tell how far an upload is. */
export function uploadImage(file: File, ticket: string, onProgress: (share: number) => void, signal?: AbortSignal): Promise<ImageStored> {
  return new Promise((resolve, reject) => {
    const refused = checkFile(file);
    if (refused) {
      reject(new ImageProblem(refused));
      return;
    }
    const request = new XMLHttpRequest();
    request.open('POST', IMAGES_ROUTE);
    request.setRequestHeader(TICKET_HEADER, ticket);
    request.setRequestHeader('Content-Type', 'application/octet-stream');
    request.upload.onprogress = (event) => {
      if (event.lengthComputable) {onProgress(event.loaded / event.total);}
    };
    request.onerror = () => reject(new ImageProblem('failed'));
    request.ontimeout = () => reject(new ImageProblem('tooSlow'));
    request.onabort = () => reject(new DOMException('Cancelled', 'AbortError'));
    request.onload = () => {
      try {
        resolve(parse(request.status, request.responseText));
      } catch (error) {
        reject(error);
      }
    };
    signal?.addEventListener('abort', () => request.abort(), { once: true });
    request.timeout = 60_000;
    request.send(file);
  });
}

/** Asks the server to fetch a GIF from a link. The server decides whether the address is one it may fetch from. */
export async function linkImage(url: string, ticket: string, signal?: AbortSignal): Promise<ImageStored> {
  let response: Response;
  try {
    response = await fetch(`${IMAGES_ROUTE}/link`, { method: 'POST', headers: { 'Content-Type': 'application/json', [TICKET_HEADER]: ticket }, body: JSON.stringify({ url }), ...(signal && { signal }) });
  } catch (error) {
    if ((error as { name?: string }).name === 'AbortError') {throw error;}
    throw new ImageProblem('failed');
  }
  return parse(response.status, await response.text());
}
