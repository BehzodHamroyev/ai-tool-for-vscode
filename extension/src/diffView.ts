import fs from 'node:fs';
import path from 'node:path';
import * as vscode from 'vscode';
import { computeProposed } from './proposed.js';

export const PROPOSED_SCHEME = 'hb-ai-proposed';
export const ORIGINAL_SCHEME = 'hb-ai-original';

interface DiffEntry {
  id: string;
  absPath: string;
  proposed: string;
  original: string;
}

/**
 * Taklif qilingan o'zgarishni VS Code'ning native diff oynasida ko'rsatadi.
 * Editor sarlavhasidagi ✓ / ✕ tugmalari pending ruxsatni hal qiladi.
 */
export class DiffViewer implements vscode.TextDocumentContentProvider {
  private readonly entries = new Map<string, DiffEntry>();
  private readonly emitter = new vscode.EventEmitter<vscode.Uri>();
  readonly onDidChange = this.emitter.event;

  provideTextDocumentContent(uri: vscode.Uri): string {
    const id = new URLSearchParams(uri.query).get('id') ?? '';
    const e = this.entries.get(id);
    if (!e) return '';
    return uri.scheme === PROPOSED_SCHEME ? e.proposed : e.original;
  }

  /** Ruxsat so'rovi uchun diff tayyorlaydi. Muvaffaqiyatli bo'lsa true. */
  prepare(id: string, toolName: string, input: Record<string, unknown>, cwd: string): boolean {
    const fp = input['file_path'];
    if (typeof fp !== 'string' || !fp) return false;
    const absPath = path.resolve(cwd, fp);
    let current: string | null = null;
    try {
      const st = fs.statSync(absPath);
      if (st.size > 2 * 1024 * 1024) return false;
      current = fs.readFileSync(absPath, 'utf8');
    } catch {
      current = null;
    }
    const proposed = computeProposed(toolName, input, current);
    if (proposed === null) return false;
    this.entries.set(id, { id, absPath, proposed, original: current ?? '' });
    return true;
  }

  /** Tool bajarilgandan keyin: oldingi holat (snapshot) ↔ diskdagi hozirgi fayl. */
  prepareAfter(id: string, absPath: string, before: string): void {
    this.entries.set(id, { id, absPath, proposed: '', original: before });
  }

  has(id: string): boolean {
    return this.entries.has(id);
  }

  private uri(scheme: string, e: DiffEntry): vscode.Uri {
    return vscode.Uri.from({ scheme, path: `/${path.basename(e.absPath)}`, query: `id=${encodeURIComponent(e.id)}` });
  }

  async open(id: string, preserveFocus = true): Promise<boolean> {
    const e = this.entries.get(id);
    if (!e) return false;
    const exists = fs.existsSync(e.absPath);
    const left = exists ? vscode.Uri.file(e.absPath) : this.uri(ORIGINAL_SCHEME, e);
    const right = this.uri(PROPOSED_SCHEME, e);
    await vscode.commands.executeCommand('vscode.diff', left, right, `${path.basename(e.absPath)} ↔ HB AI taklifi`, {
      preview: true,
      preserveFocus,
    });
    return true;
  }

  /** Bajarilgan o'zgarish: oldingi holat ↔ hozirgi fayl. */
  async openAfter(id: string): Promise<boolean> {
    const e = this.entries.get(id);
    if (!e) return false;
    await vscode.commands.executeCommand(
      'vscode.diff',
      this.uri(ORIGINAL_SCHEME, e),
      vscode.Uri.file(e.absPath),
      `${path.basename(e.absPath)} (HB AI o‘zgarishi)`,
      { preview: true },
    );
    return true;
  }

  /** Faol editordagi taklif diffining id'si (✓/✕ tugmalari uchun). */
  activeId(uri?: vscode.Uri): string | undefined {
    const u = uri ?? vscode.window.activeTextEditor?.document.uri;
    if (!u || u.scheme !== PROPOSED_SCHEME) return undefined;
    return new URLSearchParams(u.query).get('id') ?? undefined;
  }

  /** Diff tab'ini yopadi va yozuvni o'chiradi. */
  async close(id: string): Promise<void> {
    const tabs: vscode.Tab[] = [];
    for (const g of vscode.window.tabGroups.all) {
      for (const t of g.tabs) {
        const inp = t.input;
        if (inp instanceof vscode.TabInputTextDiff && inp.modified.scheme === PROPOSED_SCHEME && new URLSearchParams(inp.modified.query).get('id') === id) {
          tabs.push(t);
        }
      }
    }
    if (tabs.length) await vscode.window.tabGroups.close(tabs, true);
    this.entries.delete(id);
  }

  /** Eski "keyin" yozuvlarini cheklash (xotira). */
  trim(max = 60): void {
    while (this.entries.size > max) {
      const first = this.entries.keys().next().value;
      if (first === undefined) break;
      this.entries.delete(first);
    }
  }
}
