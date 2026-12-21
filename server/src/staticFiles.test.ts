import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { request as httpRequest, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { brotliCompressSync, brotliDecompressSync, gunzipSync, gzipSync } from 'node:zlib';
import express from 'express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cacheControl, mountClient } from './staticFiles.ts';

const SCRIPT = 'console.log("hello");'.repeat(200);
const PNG = Buffer.from('not really a png');
let root: string;
let server: Server;
let base: string;

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'retroquack-static-'));
  mkdirSync(join(root, 'assets', 'office'), { recursive: true });
  writeFileSync(join(root, 'index.html'), '<!doctype html><title>x</title>');
  writeFileSync(join(root, 'index.html.br'), brotliCompressSync(Buffer.from('<!doctype html><title>x</title>')));
  writeFileSync(join(root, 'index.html.gz'), gzipSync(Buffer.from('<!doctype html><title>x</title>')));
  writeFileSync(join(root, 'assets', 'index-AbCd1234.js'), SCRIPT);
  writeFileSync(join(root, 'assets', 'index-AbCd1234.js.br'), brotliCompressSync(Buffer.from(SCRIPT)));
  writeFileSync(join(root, 'assets', 'index-AbCd1234.js.gz'), gzipSync(Buffer.from(SCRIPT)));
  writeFileSync(join(root, 'assets', 'only-gzip.css'), 'body{}');
  writeFileSync(join(root, 'assets', 'only-gzip.css.gz'), gzipSync(Buffer.from('body{}')));
  writeFileSync(join(root, 'assets', 'office', 'desk.png'), PNG);
  const app = express();
  mountClient(app, root);
  server = await new Promise<Server>((resolve) => {
    const listening = app.listen(0, '127.0.0.1', () => resolve(listening));
  });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise((resolve) => server.close(resolve));
  rmSync(root, { recursive: true, force: true });
});

interface Reply {
  answer: { status: number; headers: { get: (name: string) => string | null } };
  body: Buffer;
}

// fetch would decompress the body and hide how it travelled, so the requests go through node:http and keep the bytes as they were sent.
function get(path: string, encoding?: string, method = 'GET'): Promise<Reply> {
  return new Promise((resolve, reject) => {
    const request = httpRequest(base + path, { method, headers: encoding ? { 'accept-encoding': encoding } : {} }, (response) => {
      const chunks: Buffer[] = [];
      response.on('data', (chunk: Buffer) => chunks.push(chunk));
      response.on('end', () => {
        const header = (name: string) => {
          const value = response.headers[name.toLowerCase()];
          return Array.isArray(value) ? value.join(', ') : (value ?? null);
        };
        resolve({ answer: { status: response.statusCode ?? 0, headers: { get: header } }, body: Buffer.concat(chunks) });
      });
    });
    request.on('error', reject);
    request.end();
  });
}

describe('precompressed files', () => {
  it('sends brotli to a browser that accepts it, with the type of the original file', async () => {
    const { answer } = await get('/assets/index-AbCd1234.js', 'br, gzip');
    expect(answer.headers.get('content-encoding')).toBe('br');
    expect(answer.headers.get('vary')).toMatch(/Accept-Encoding/i);
    expect(answer.headers.get('content-type')).toMatch(/javascript/);
    expect(answer.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
  });

  it('sends the bytes of the copy, and its length', async () => {
    const raw = await get('/assets/index-AbCd1234.js', 'identity');
    expect(raw.body.toString()).toBe(SCRIPT);
    const { answer, body } = await get('/assets/index-AbCd1234.js', 'br');
    expect(brotliDecompressSync(body).toString()).toBe(SCRIPT);
    expect(Number(answer.headers.get('content-length'))).toBe(body.length);
    expect(body.length).toBeLessThan(SCRIPT.length);
  });

  it('falls back to gzip, and to the plain file when the browser accepts neither', async () => {
    const zipped = await get('/assets/index-AbCd1234.js', 'gzip');
    expect(zipped.answer.headers.get('content-encoding')).toBe('gzip');
    expect(gunzipSync(zipped.body).toString()).toBe(SCRIPT);
    const plain = await get('/assets/index-AbCd1234.js', 'identity');
    expect(plain.answer.headers.get('content-encoding')).toBeNull();
    expect(plain.answer.headers.get('vary')).toMatch(/Accept-Encoding/i);
    expect(plain.body.toString()).toBe(SCRIPT);
  });

  it('uses the copy that exists', async () => {
    const { answer } = await get('/assets/only-gzip.css', 'br, gzip');
    expect(answer.headers.get('content-encoding')).toBe('gzip');
    expect(answer.headers.get('content-type')).toMatch(/css/);
  });

  it('serves the page for the root address, and keeps it checked on every visit', async () => {
    const { answer, body } = await get('/', 'br');
    expect(answer.headers.get('content-encoding')).toBe('br');
    expect(answer.headers.get('content-type')).toMatch(/html/);
    expect(answer.headers.get('cache-control')).toBe('no-cache');
    expect(brotliDecompressSync(body).toString()).toContain('<title>x</title>');
  });

  it('answers a HEAD request with the same headers', async () => {
    const { answer } = await get('/assets/index-AbCd1234.js', 'br', 'HEAD');
    expect(answer.headers.get('content-encoding')).toBe('br');
  });

  it('never marks an image, which is already compressed', async () => {
    const { answer, body } = await get('/assets/office/desk.png?v=0123abcd', 'br, gzip');
    expect(answer.headers.get('content-encoding')).toBeNull();
    expect(answer.headers.get('vary')).toBeNull();
    expect(body.equals(PNG)).toBe(true);
  });

  it('does not label an error as compressed when the copy vanished after it was found', async () => {
    writeFileSync(join(root, 'gone.js'), SCRIPT);
    writeFileSync(join(root, 'gone.js.br'), brotliCompressSync(Buffer.from(SCRIPT)));
    rmSync(join(root, 'gone.js'));
    const { answer } = await get('/gone.js', 'br');
    expect(answer.status).toBe(200);
    rmSync(join(root, 'gone.js.br'));
    const missing = await get('/gone.js', 'br');
    expect(missing.answer.status).toBe(404);
    expect(missing.answer.headers.get('content-encoding')).toBeNull();
  });

  it('does not leave the folder', async () => {
    const { answer } = await get('/%2e%2e/%2e%2e/package.json', 'br');
    expect(answer.status).toBe(404);
  });
});

describe('cacheControl', () => {
  it('is immutable for files that are named after their content, compressed or not', () => {
    expect(cacheControl('/x/assets/index-AbCd1234.js.br', undefined)).toContain('immutable');
    expect(cacheControl('/x/assets/font-AbCd1234.woff2', undefined)).toContain('immutable');
  });

  it('is immutable for a sprite only when its address carries a version', () => {
    expect(cacheControl('/x/assets/office/desk.png', '3f9a1c20')).toContain('immutable');
    expect(cacheControl('/x/assets/lpc/hair-long.png', '3f9a1c20')).toContain('immutable');
    expect(cacheControl('/x/assets/office/desk.png', undefined)).toBe('no-cache');
    expect(cacheControl('/x/assets/office/desk.png', 'x')).toBe('no-cache');
    expect(cacheControl('/x/brand/favicon.svg', '3f9a1c20')).toBe('no-cache');
  });
});
