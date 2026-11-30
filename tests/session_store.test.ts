import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { StoredSession } from '../extension/src/protocol.js';
import { SessionStore } from '../extension/src/sessionStore.js';

const dirs: string[] = [];
function tmpStore(): SessionStore {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hbai-sessions-'));
  dirs.push(dir);
  return new SessionStore(dir);
}
afterEach(() => {
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

function session(id: string, updatedAt: number, cwd = '/p'): StoredSession {
  return {
    id,
    title: `T ${id}`,
    cwd,
    model: 'sonnet',
    sdkSessionId: null,
    createdAt: updatedAt,
    updatedAt,
    messageCount: 0,
    messages: [{ id: 'm1', role: 'user', content: 'salom', createdAt: updatedAt }],
  };
}

describe('SessionStore', () => {
  it('saves, lists newest first, loads, renames and deletes', () => {
    const store = tmpStore();
    store.save(session('a', 1));
    store.save(session('b', 2));
    expect(store.list().map((s) => s.id)).toEqual(['b', 'a']);
    expect(store.list()[0]?.messageCount).toBe(1);
    expect(store.get('a')?.messages[0]?.content).toBe('salom');

    store.rename('a', 'Yangi nom');
    expect(store.get('a')?.title).toBe('Yangi nom');
    expect(store.list().find((s) => s.id === 'a')?.updatedAt).toBe(1);

    store.delete('a');
    expect(store.get('a')).toBeNull();
    expect(store.list().map((s) => s.id)).toEqual(['b']);
  });

  it('filters by cwd and does not duplicate on re-save', () => {
    const store = tmpStore();
    store.save(session('a', 1, '/x'));
    store.save(session('a', 3, '/x'));
    store.save(session('b', 2, '/y'));
    expect(store.list('/x')).toHaveLength(1);
    expect(store.list()).toHaveLength(2);
  });

  it('rejects path traversal ids', () => {
    const store = tmpStore();
    expect(store.get('../evil')).toBeNull();
  });

  it('diskka yozishda kalitlarni yashiradi', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hbai-redact-'));
    dirs.push(dir);
    const store = new SessionStore(dir);
    const sess = session('abc', 1);
    sess.messages = [{ id: 'm1', role: 'user', content: 'mening kalitim sk-ant-api03-abcdefghijklmnop123456', createdAt: 1 }];
    store.save(sess);
    const raw = fs.readFileSync(path.join(dir, 'abc.json'), 'utf8');
    expect(raw).not.toContain('abcdefghijklmnop123456');
    expect(raw).toContain('REDACTED');
  });
});
