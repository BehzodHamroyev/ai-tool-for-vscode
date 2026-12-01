import fs from 'node:fs';
import path from 'node:path';
import * as vscode from 'vscode';
import type { AutoApprove, PolicySource } from '../../src/agent/permissions.js';
import { emptyRules, mergeRules, RULE_KINDS, validateRule, type RuleKind, type RuleSet } from '../../src/agent/rules.js';

export type RuleScope = 'session' | 'project' | 'user';

const PROJECT_KEY = 'hbAi.projectRules';
const PROJECT_DIRS_KEY = 'hbAi.projectDirectories';

/**
 * Doimiy ruxsat qoidalari:
 *  - project: shu papka uchun, faqat shu kompyuterda (workspaceState) — repoga tushmaydi,
 *    begona repo `.vscode/settings.json` orqali o'ziga ruxsat yozib qo'ya olmaydi;
 *  - user: barcha loyihalar uchun, `hbAi.permissions.*` sozlamasi (application scope).
 */
export class PolicyStore implements PolicySource {
  constructor(private readonly ctx: vscode.ExtensionContext) {}

  private cfg(): vscode.WorkspaceConfiguration {
    return vscode.workspace.getConfiguration('hbAi');
  }

  projectRules(): RuleSet {
    return mergeRules(this.ctx.workspaceState.get<RuleSet>(PROJECT_KEY, emptyRules()));
  }

  userRules(): RuleSet {
    const c = this.cfg();
    return mergeRules({
      allow: c.get<string[]>('permissions.allow', []),
      ask: c.get<string[]>('permissions.ask', []),
      deny: c.get<string[]>('permissions.deny', []),
    });
  }

  rules(): RuleSet {
    return mergeRules(this.projectRules(), this.userRules());
  }

  /** Shu loyiha uchun qo'shilgan papkalar (workspaceState — repoga tushmaydi). */
  projectDirectories(): string[] {
    return this.ctx.workspaceState.get<string[]>(PROJECT_DIRS_KEY, []);
  }

  userDirectories(): string[] {
    return this.cfg()
      .get<string[]>('additionalDirectories', [])
      .filter((d) => typeof d === 'string' && d.trim() !== '');
  }

  additionalDirectories(): string[] {
    return [...new Set([...this.projectDirectories(), ...this.userDirectories()].map((d) => path.resolve(d)))];
  }

  allowAll(): boolean {
    return this.cfg().get<string>('permissionMode', 'default') === 'allowAll';
  }

  /** Xato matni yoki undefined. */
  async addDirectory(scope: 'project' | 'user', dir: string): Promise<string | undefined> {
    const d = dir.trim();
    if (!d || !path.isAbsolute(d)) return 'To‘liq (absolyut) yo‘l kiriting';
    try {
      if (!fs.statSync(d).isDirectory()) return 'Bu papka emas';
    } catch {
      return 'Papka topilmadi';
    }
    const norm = path.resolve(d);
    if (path.parse(norm).root === norm) return 'Butun diskni qo‘shib bo‘lmaydi — aniqroq papka tanlang';
    if (scope === 'project') {
      const cur = this.projectDirectories();
      if (!cur.includes(norm)) await this.ctx.workspaceState.update(PROJECT_DIRS_KEY, [...cur, norm]);
    } else {
      const cur = this.userDirectories();
      if (!cur.includes(norm)) await this.cfg().update('additionalDirectories', [...cur, norm], vscode.ConfigurationTarget.Global);
    }
    return undefined;
  }

  async removeDirectory(scope: 'project' | 'user', dir: string): Promise<void> {
    if (scope === 'project') {
      await this.ctx.workspaceState.update(
        PROJECT_DIRS_KEY,
        this.projectDirectories().filter((d) => d !== dir),
      );
    } else {
      await this.cfg().update(
        'additionalDirectories',
        this.userDirectories().filter((d) => d !== dir),
        vscode.ConfigurationTarget.Global,
      );
    }
  }

  autoApprove(): AutoApprove {
    const a = this.cfg().get<Partial<AutoApprove>>('autoApprove', {});
    return { edits: Boolean(a.edits), commands: Boolean(a.commands), web: Boolean(a.web), mcp: Boolean(a.mcp) };
  }

  async setAutoApprove(next: AutoApprove): Promise<void> {
    await this.cfg().update('autoApprove', next, vscode.ConfigurationTarget.Global);
  }

  /** Xato matni yoki undefined. */
  async add(scope: Exclude<RuleScope, 'session'>, kind: RuleKind, rule: string): Promise<string | undefined> {
    const err = validateRule(rule);
    if (err) return err;
    const r = rule.trim();
    if (scope === 'project') {
      const cur = this.projectRules();
      if (!cur[kind].includes(r)) cur[kind].push(r);
      await this.ctx.workspaceState.update(PROJECT_KEY, cur);
    } else {
      const list = this.cfg().get<string[]>(`permissions.${kind}`, []);
      if (!list.includes(r)) await this.cfg().update(`permissions.${kind}`, [...list, r], vscode.ConfigurationTarget.Global);
    }
    return undefined;
  }

  async remove(scope: Exclude<RuleScope, 'session'>, kind: RuleKind, rule: string): Promise<void> {
    if (scope === 'project') {
      const cur = this.projectRules();
      cur[kind] = cur[kind].filter((x) => x !== rule);
      await this.ctx.workspaceState.update(PROJECT_KEY, cur);
    } else {
      const list = this.cfg().get<string[]>(`permissions.${kind}`, []);
      await this.cfg().update(
        `permissions.${kind}`,
        list.filter((x) => x !== rule),
        vscode.ConfigurationTarget.Global,
      );
    }
  }

  async clearAll(): Promise<void> {
    await this.ctx.workspaceState.update(PROJECT_KEY, undefined);
    await this.ctx.workspaceState.update(PROJECT_DIRS_KEY, undefined);
    await this.cfg().update('additionalDirectories', undefined, vscode.ConfigurationTarget.Global);
    for (const k of RULE_KINDS) await this.cfg().update(`permissions.${k}`, undefined, vscode.ConfigurationTarget.Global);
    await this.cfg().update('autoApprove', undefined, vscode.ConfigurationTarget.Global);
  }
}
