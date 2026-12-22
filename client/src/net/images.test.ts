import { IMAGE_MAX_BYTES, IMAGES_ROUTE, TICKET_HEADER } from '@retroquack/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { checkFile, ImageProblem, linkImage, uploadImage } from './images.ts';

const STORED = { hash: 'ef'.repeat(32), animated: false, width: 10, height: 20 };
const HTTP_OK = 200;
const HTTP_TOO_LARGE = 413;
const HTTP_SERVER_ERROR = 500;
const UPLOAD_TIMEOUT_MS = 60_000;

/** A request that a test finishes by hand. */
class FakeRequest {
  static last: FakeRequest;
  method = '';
  url = '';
  headers: Record<string, string> = {};
  sent: unknown = null;
  timeout = 0;
  status = 0;
  responseText = '';
  aborted = false;
  upload: { onprogress: ((event: { lengthComputable: boolean; loaded: number; total: number }) => void) | null } = { onprogress: null };
  onerror: (() => void) | null = null;
  ontimeout: (() => void) | null = null;
  onabort: (() => void) | null = null;
  onload: (() => void) | null = null;

  constructor() {
    FakeRequest.last = this;
  }

  open(method: string, url: string) {
    this.method = method;
    this.url = url;
  }

  setRequestHeader(name: string, value: string) {
    this.headers[name] = value;
  }

  send(body: unknown) {
    this.sent = body;
  }

  abort() {
    this.aborted = true;
    this.onabort?.();
  }

  answer(status: number, text: string) {
    this.status = status;
    this.responseText = text;
    this.onload?.();
  }
}

const file = (type = 'image/png', size = 4) => new File([new Uint8Array(size)], 'duck', { type });

beforeEach(() => vi.stubGlobal('XMLHttpRequest', FakeRequest));
afterEach(() => vi.unstubAllGlobals());

describe('checkFile', () => {
  it('refuses a file that is too large, whatever its type', () => {
    const big = file('image/png', 1);
    Object.defineProperty(big, 'size', { value: IMAGE_MAX_BYTES + 1 });
    expect(checkFile(big)).toBe('tooLarge');
  });

  it('refuses a type that is not an image the server takes, and lets a file of unknown type go to the server', () => {
    expect(checkFile(file('application/pdf'))).toBe('unsupported');
    expect(checkFile(file('image/svg+xml'))).toBe('unsupported');
    expect(checkFile(file(''))).toBeNull();
    for (const type of ['image/gif', 'image/png', 'image/jpeg', 'image/webp']) {
      expect(checkFile(file(type))).toBeNull();
    }
  });
});

describe('uploadImage', () => {
  it('rejects at once with the reason when the file is refused before any upload', async () => {
    await expect(uploadImage(file('text/plain'), 't', vi.fn())).rejects.toMatchObject({ reason: 'unsupported' });
  });

  it('posts the bytes with the ticket, reports progress, and resolves with what the server kept', async () => {
    const progress = vi.fn();
    const upload = uploadImage(file(), 'my-ticket', progress);
    const request = FakeRequest.last;
    expect(request).toMatchObject({ method: 'POST', url: IMAGES_ROUTE, timeout: UPLOAD_TIMEOUT_MS });
    expect(request.headers[TICKET_HEADER]).toBe('my-ticket');
    expect(request.sent).toBeInstanceOf(File);
    request.upload.onprogress?.({ lengthComputable: true, loaded: 1, total: 4 });
    request.upload.onprogress?.({ lengthComputable: false, loaded: 3, total: 0 });
    expect(progress).toHaveBeenCalledOnce();
    expect(progress).toHaveBeenCalledWith(0.25);
    request.answer(HTTP_OK, JSON.stringify(STORED));
    await expect(upload).resolves.toEqual(STORED);
  });

  it('turns an answer of the server into the reason that it gave, or a generic one', async () => {
    const refused = uploadImage(file(), 't', vi.fn());
    FakeRequest.last.answer(HTTP_TOO_LARGE, JSON.stringify({ error: 'corrupt' }));
    await expect(refused).rejects.toMatchObject({ reason: 'corrupt' });

    const large = uploadImage(file(), 't', vi.fn());
    FakeRequest.last.answer(HTTP_TOO_LARGE, '');
    await expect(large).rejects.toMatchObject({ reason: 'tooLarge' });

    const broken = uploadImage(file(), 't', vi.fn());
    FakeRequest.last.answer(HTTP_SERVER_ERROR, '<html>oops</html>');
    await expect(broken).rejects.toBeInstanceOf(ImageProblem);

    const unknown = uploadImage(file(), 't', vi.fn());
    FakeRequest.last.answer(HTTP_SERVER_ERROR, JSON.stringify({ error: 'made-up' }));
    await expect(unknown).rejects.toMatchObject({ reason: 'failed' });

    const wrongShape = uploadImage(file(), 't', vi.fn());
    FakeRequest.last.answer(HTTP_OK, JSON.stringify({ hash: 'nope' }));
    await expect(wrongShape).rejects.toMatchObject({ reason: 'failed' });
  });

  it('maps a network error to a failure and a timeout to tooSlow', async () => {
    const failed = uploadImage(file(), 't', vi.fn());
    FakeRequest.last.onerror?.();
    await expect(failed).rejects.toMatchObject({ reason: 'failed' });

    const slow = uploadImage(file(), 't', vi.fn());
    FakeRequest.last.ontimeout?.();
    await expect(slow).rejects.toMatchObject({ reason: 'tooSlow' });
  });

  it('aborts the request when the caller gives up, and rejects as a cancellation', async () => {
    const controller = new AbortController();
    const upload = uploadImage(file(), 't', vi.fn(), controller.signal);
    controller.abort();
    expect(FakeRequest.last.aborted).toBe(true);
    await expect(upload).rejects.toMatchObject({ name: 'AbortError' });
  });
});

describe('linkImage', () => {
  it('asks the server to fetch the link with the ticket, and returns what it kept', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify(STORED), { status: HTTP_OK }));
    vi.stubGlobal('fetch', fetchMock);
    await expect(linkImage('https://media.giphy.com/duck.gif', 'my-ticket')).resolves.toEqual(STORED);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`${IMAGES_ROUTE}/link`);
    expect(init).toMatchObject({ method: 'POST', body: JSON.stringify({ url: 'https://media.giphy.com/duck.gif' }) });
    expect((init.headers as Record<string, string>)[TICKET_HEADER]).toBe('my-ticket');
    expect(init.signal).toBeUndefined();
  });

  it('passes the signal on and reports the reason of a refusal', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: 'notAllowed' }), { status: HTTP_SERVER_ERROR }));
    vi.stubGlobal('fetch', fetchMock);
    const controller = new AbortController();
    await expect(linkImage('https://example.com/x.gif', 't', controller.signal)).rejects.toMatchObject({ reason: 'notAllowed' });
    expect((fetchMock.mock.calls[0] as [string, RequestInit])[1].signal).toBe(controller.signal);
  });

  it('lets a cancellation through and turns any other network error into a failure', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new DOMException('Cancelled', 'AbortError')));
    await expect(linkImage('https://example.com/x.gif', 't')).rejects.toMatchObject({ name: 'AbortError' });
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('offline')));
    await expect(linkImage('https://example.com/x.gif', 't')).rejects.toMatchObject({ reason: 'failed' });
  });
});
