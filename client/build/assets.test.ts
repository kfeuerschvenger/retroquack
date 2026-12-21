// @vitest-environment node
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { brotliDecompressSync, gunzipSync } from 'node:zlib';
import { afterEach, describe, expect, it } from 'vitest';
import { assetVersions, folderVersion, precompressTree, versionedStyle } from './assets.ts';

const folders: string[] = [];
function folder(): string {
  const path = mkdtempSync(join(tmpdir(), 'retroquack-build-'));
  folders.push(path);
  return path;
}
afterEach(() => {
  for (const path of folders.splice(0)) rmSync(path, { recursive: true, force: true });
});

describe('versions', () => {
  it('change with the content of a folder and with nothing else', () => {
    const root = folder();
    mkdirSync(join(root, 'office'));
    writeFileSync(join(root, 'office', 'desk.png'), 'one');
    const first = folderVersion(join(root, 'office'));
    expect(folderVersion(join(root, 'office'))).toBe(first);
    expect(first).toMatch(/^[0-9a-f]{10}$/);
    writeFileSync(join(root, 'office', 'desk.png'), 'two');
    const edited = folderVersion(join(root, 'office'));
    expect(edited).not.toBe(first);
    writeFileSync(join(root, 'office', 'sofa.png'), 'two');
    expect(folderVersion(join(root, 'office'))).not.toBe(edited);
  });

  it('are given to the folders of sprites, and a missing folder still has one', () => {
    const root = folder();
    mkdirSync(join(root, 'lpc'));
    expect(Object.keys(assetVersions(root))).toEqual(['office', 'lpc']);
  });

  it('are added to the sprites that a style names, and to nothing else', () => {
    const versions = { office: 'aaaaaaaaaa', lpc: 'bbbbbbbbbb' };
    const css = "a{background:url('/assets/office/wall.png') 0 0/64px} b{background:url(/assets/lpc/body-slim.png)} c{src:url('/assets/fonts/x.woff2')} d{background:url('/assets/office/wall.png?v=1')}";
    expect(versionedStyle(css, versions)).toBe(
      "a{background:url('/assets/office/wall.png?v=aaaaaaaaaa') 0 0/64px} b{background:url(/assets/lpc/body-slim.png?v=bbbbbbbbbb)} c{src:url('/assets/fonts/x.woff2')} d{background:url('/assets/office/wall.png?v=1')}",
    );
  });
});

describe('precompressTree', () => {
  it('writes a copy of the text that decompresses to the same bytes, and leaves images alone', () => {
    const root = folder();
    mkdirSync(join(root, 'assets'));
    const script = 'export const answer = 42;\n'.repeat(100);
    writeFileSync(join(root, 'assets', 'app-12345678.js'), script);
    writeFileSync(join(root, 'index.html'), `<html>${'<p>hello</p>'.repeat(50)}</html>`);
    writeFileSync(join(root, 'assets', 'logo.png'), 'a'.repeat(5000));
    writeFileSync(join(root, 'assets', 'font.woff2'), 'b'.repeat(5000));
    writeFileSync(join(root, 'tiny.js'), 'x=1');
    const done = precompressTree(root);
    expect(done.map((file) => file.replaceAll('\\', '/').split('/').pop()).sort()).toEqual(['app-12345678.js', 'index.html']);
    expect(brotliDecompressSync(readFileSync(join(root, 'assets', 'app-12345678.js.br'))).toString()).toBe(script);
    expect(gunzipSync(readFileSync(join(root, 'assets', 'app-12345678.js.gz'))).toString()).toBe(script);
    expect(existsSync(join(root, 'index.html.br'))).toBe(true);
    for (const skipped of ['assets/logo.png', 'assets/font.woff2', 'tiny.js']) {
      expect(existsSync(join(root, `${skipped}.br`))).toBe(false);
      expect(existsSync(join(root, `${skipped}.gz`))).toBe(false);
    }
  });

  it('keeps no copy that is not smaller than the file', () => {
    const root = folder();
    // Random bytes do not compress.
    writeFileSync(join(root, 'noise.json'), randomBytes(2000));
    precompressTree(root);
    expect(existsSync(join(root, 'noise.json.br'))).toBe(false);
    expect(existsSync(join(root, 'noise.json.gz'))).toBe(false);
  });
});
