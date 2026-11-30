import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { CheckpointStore } from '../extension/src/checkpoints.js';
import { computeProposed } from '../extension/src/proposed.js';
import {
  compareVersions,
  isTrustedAssetUrl,
  normalizeReleases,
  parseSums,
  pickAsset,
  platformTarget,
} from '../extension/src/updateUtils.js';

const dirs: string[] = [];
function tmp(prefix: string): string {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  dirs.push(d);
  return d;
}
afterEach(() => {
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

describe('CheckpointStore', () => {
  it('turn boshidagi holatni saqlaydi va tiklaydi (tahrir + yangi fayl)', () => {
    const work = tmp('hbai-work-');
    const store = new CheckpointStore(tmp('hbai-cp-'));
    const a = path.join(work, 'a.txt');
    const b = path.join(work, 'b.txt');
    fs.writeFileSync(a, 'v1');

    store.begin('s1', 't1');
    store.snapshot(a);
    fs.writeFileSync(a, 'v2');
    store.snapshot(a); // ikkinchi snapshot birinchisini almashtirmaydi
    fs.writeFileSync(a, 'v3');
    store.end();

    store.begin('s1', 't2');
    store.snapshot(a);
    fs.writeFileSync(a, 'v4');
    store.snapshot(b); // yangi fayl
    fs.writeFileSync(b, 'new');
    store.end();

    expect(store.filesSince('s1', 't2', ['t1', 't2']).sort()).toEqual([a, b].map((x) => path.resolve(x)).sort());

    // t2 ga qaytish: a = v3, b o'chadi
    const r2 = store.restore('s1', 't2', ['t1', 't2']);
    expect(fs.readFileSync(a, 'utf8')).toBe('v3');
    expect(fs.existsSync(b)).toBe(false);
    expect(r2.deleted.length).toBe(1);

    // t1 ga qaytish: a = v1
    fs.writeFileSync(a, 'changed');
    store.restore('s1', 't1', ['t1', 't2']);
    expect(fs.readFileSync(a, 'utf8')).toBe('v1');
    expect(store.list('s1')).toEqual([]);
  });

  it('binary faylni tiklamaydi, id ni tekshiradi', () => {
    const work = tmp('hbai-work-');
    const store = new CheckpointStore(tmp('hbai-cp-'));
    const bin = path.join(work, 'x.bin');
    fs.writeFileSync(bin, Buffer.from([1, 0, 2]));
    store.begin('s2', 't1');
    store.snapshot(bin);
    store.end();
    expect(store.restore('s2', 't1', ['t1']).skipped).toEqual([path.resolve(bin)]);
    expect(() => store.begin('../evil', 't')).not.toThrow(); // begin faqat xotirada
    expect(() => store.snapshot(bin)).toThrow();
  });
});

describe('computeProposed', () => {
  it('Edit, replace_all, MultiEdit, Write, yangi fayl', () => {
    expect(computeProposed('Edit', { old_string: 'a', new_string: 'b' }, 'a a')).toBe('b a');
    expect(computeProposed('Edit', { old_string: 'a', new_string: 'b', replace_all: true }, 'a a')).toBe('b b');
    expect(computeProposed('Edit', { old_string: 'zz', new_string: 'b' }, 'a')).toBeNull();
    expect(computeProposed('Edit', { old_string: '', new_string: 'hi' }, null)).toBe('hi');
    expect(computeProposed('Write', { content: 'x' }, 'old')).toBe('x');
    expect(
      computeProposed('MultiEdit', { edits: [{ old_string: 'a', new_string: 'b' }, { old_string: 'b c', new_string: 'd' }] }, 'a c'),
    ).toBe('d');
    // $ belgilari replace() maxsus naqshlari sifatida talqin qilinmasligi kerak
    expect(computeProposed('Edit', { old_string: 'x', new_string: '$&$1' }, 'x')).toBe('$&$1');
  });
});

describe('updateUtils', () => {
  it('compareVersions', () => {
    expect(compareVersions('0.3.0', '0.2.9')).toBe(1);
    expect(compareVersions('v1.0.0', '1.0.0')).toBe(0);
    expect(compareVersions('1.0.0-beta.2', '1.0.0')).toBe(-1);
    expect(compareVersions('1.0.0-beta.10', '1.0.0-beta.2')).toBe(1);
    expect(compareVersions('0.10.0', '0.9.0')).toBe(1);
  });

  it('platformTarget / pickAsset', () => {
    expect(platformTarget('win32', 'x64')).toBe('win32-x64');
    expect(platformTarget('darwin', 'arm64')).toBe('darwin-arm64');
    expect(platformTarget('freebsd', 'x64')).toBeNull();
    const rel = normalizeReleases([
      {
        tag_name: 'v0.3.0',
        assets: [
          { name: 'hb-ai-win32-x64-0.3.0.vsix', browser_download_url: 'https://github.com/o/r/releases/download/v0.3.0/hb-ai-win32-x64-0.3.0.vsix', size: 1 },
          { name: 'hb-ai-darwin-arm64-0.3.0.vsix', browser_download_url: 'https://github.com/o/r/releases/download/v0.3.0/hb-ai-darwin-arm64-0.3.0.vsix', size: 1 },
        ],
      },
    ])[0]!;
    expect(pickAsset(rel, 'darwin-arm64')?.name).toBe('hb-ai-darwin-arm64-0.3.0.vsix');
    expect(pickAsset(rel, 'darwin-x64')).toBeNull();
  });

  it('normalizeReleases: draft va noto‘g‘ri teglar tashlanadi, yangisi birinchi', () => {
    const list = normalizeReleases([
      { tag_name: 'v0.2.1', assets: [] },
      { tag_name: 'v0.3.0', assets: [] },
      { tag_name: 'nightly', assets: [] },
      { tag_name: 'v0.4.0', draft: true, assets: [] },
    ]);
    expect(list.map((r) => r.version)).toEqual(['0.3.0', '0.2.1']);
  });

  it('parseSums va ishonchli URL', () => {
    const h = 'a'.repeat(64);
    expect(parseSums(`${h}  hb-ai-win32-x64-0.3.0.vsix\n`).get('hb-ai-win32-x64-0.3.0.vsix')).toBe(h);
    expect(isTrustedAssetUrl('https://github.com/o/r/releases/download/v1/x.vsix', 'o/r')).toBe(true);
    expect(isTrustedAssetUrl('https://evil.com/o/r/releases/download/v1/x.vsix', 'o/r')).toBe(false);
    expect(isTrustedAssetUrl('https://github.com/o/r2/releases/download/v1/x.vsix', 'o/r')).toBe(false);
  });
});
