import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { PermissionManager, suggestDirectoryFor, type PolicySource } from '../src/agent/permissions.js';
import { emptyRules, type RuleSet } from '../src/agent/rules.js';

const dirs: string[] = [];
const tmp = (p: string) => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), p));
  dirs.push(d);
  return d;
};
afterEach(() => {
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

const src = (o: { rules?: Partial<RuleSet>; dirs?: string[]; allowAll?: boolean } = {}): PolicySource => ({
  rules: () => ({ ...emptyRules(), ...o.rules }),
  autoApprove: () => ({ edits: false, commands: false, web: false, mcp: false }),
  additionalDirectories: () => o.dirs ?? [],
  allowAll: () => o.allowAll ?? false,
});

describe('qo‘shimcha papkalar', () => {
  it('qo‘shilgan papka loyiha ichidagidek: o‘qish so‘ralmaydi, “doim ruxsat” mumkin', () => {
    const root = tmp('hbai-root-');
    const extra = tmp('hbai-wt-');
    const file = path.join(extra, 'a.ts');
    expect(new PermissionManager(root, src()).evaluatePolicy('Read', { file_path: file }).outsideRoot).toBe(true);
    const pm = new PermissionManager(root, src({ dirs: [extra] }));
    const r = pm.evaluatePolicy('Read', { file_path: file });
    expect(r.outsideRoot).toBe(false);
    expect(r.autoAllow).toBe(true);
    expect(pm.evaluatePolicy('Edit', { file_path: file }).canAlwaysAllow).toBe(true);
  });

  it('papka taklifi git ildizini topadi (worktree’dagi .git fayl ham)', () => {
    const wt = tmp('hbai-wt-');
    fs.writeFileSync(path.join(wt, '.git'), 'gitdir: x');
    const deep = path.join(wt, 'services', 'src');
    fs.mkdirSync(deep, { recursive: true });
    expect(suggestDirectoryFor(path.join(deep, 'a.ts'))).toBe(wt);
    const root = tmp('hbai-root-');
    const r = new PermissionManager(root, src()).evaluatePolicy('Read', { file_path: path.join(deep, 'a.ts') });
    expect(r.suggestedDirectory).toBe(wt);
  });
});

describe('hammasiga ruxsat', () => {
  const root = path.resolve('.');

  it('rejim: oddiy amallar so‘ralmaydi, xavfli va ask/deny qoidalari saqlanadi', () => {
    const pm = new PermissionManager(root, src({ allowAll: true, rules: { ask: ['Bash(npm publish:*)'], deny: ['Edit(.env)'] } }));
    expect(pm.evaluatePolicy('Bash', { command: 'npm install' }).autoAllow).toBe(true);
    expect(pm.evaluatePolicy('Edit', { file_path: 'src/a.ts' }).autoAllow).toBe(true);
    expect(pm.evaluatePolicy('Bash', { command: 'rm -rf build' }).autoAllow).toBe(false);
    expect(pm.evaluatePolicy('Bash', { command: 'npm publish' }).autoAllow).toBe(false);
    expect(pm.evaluatePolicy('Edit', { file_path: '.env' }).autoDeny).toBe(true);
  });

  it('loyihadan tashqarida: o‘qish ochiladi, yozish so‘raladi', () => {
    const pm = new PermissionManager(root, src({ allowAll: true }));
    const outside = path.resolve(root, '..', 'x.txt');
    expect(pm.evaluatePolicy('Read', { file_path: outside }).autoAllow).toBe(true);
    expect(pm.evaluatePolicy('Write', { file_path: outside }).autoAllow).toBe(false);
  });

  it('karta tugmasi (session-all): bir bosishda keyingilari so‘ralmaydi, yangi suhbatda qaytadi', async () => {
    const pm = new PermissionManager(root, src());
    const ac = new AbortController();
    let asked = 0;
    const h = pm.createCanUseToolHandler(async () => {
      asked++;
      return { behavior: 'allow', scope: 'session-all' };
    });
    await h('Bash', { command: 'npm test' }, { signal: ac.signal, toolUseID: 'a' });
    await h('Edit', { file_path: 'src/a.ts' }, { signal: ac.signal, toolUseID: 'b' });
    await h('Bash', { command: 'git status' }, { signal: ac.signal, toolUseID: 'c' });
    expect(asked).toBe(1);
    pm.resetSessionAllowances();
    await h('Bash', { command: 'npm test' }, { signal: ac.signal, toolUseID: 'd' });
    expect(asked).toBe(2);
  });

  it('xavfli buyruq kartasida “hammasiga ruxsat” yo‘q', () => {
    const pm = new PermissionManager(root, src());
    expect(pm.evaluatePolicy('Bash', { command: 'rm -rf x' }).canAllowAll).toBe(false);
    expect(pm.evaluatePolicy('Bash', { command: 'ls' }).canAllowAll).toBe(true);
  });
});
