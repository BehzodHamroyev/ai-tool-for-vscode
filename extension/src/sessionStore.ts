import fs from 'node:fs';
import path from 'node:path';
import { redactSecrets } from '../../src/utils/redact.js';
import type { SessionMeta, StoredSession } from './protocol.js';

/**
 * Suhbatlarni diskda saqlaydi: <dir>/index.json (meta ro'yxat) + <dir>/<id>.json (to'liq suhbat).
 * `globalStorageUri` ichida ishlatiladi — workspaceState hajm cheklovidan qochish uchun.
 */
export class SessionStore {
  constructor(private readonly dir: string) {
    fs.mkdirSync(dir, { recursive: true });
  }

  private indexPath(): string {
    return path.join(this.dir, 'index.json');
  }

  private filePath(id: string): string {
    // id faqat UUID bo'lishi kerak; yo'l o'tishdan himoya.
    if (!/^[A-Za-z0-9-]+$/.test(id)) throw new Error('Noto‘g‘ri sessiya id');
    return path.join(this.dir, `${id}.json`);
  }

  private readIndex(): SessionMeta[] {
    try {
      const raw = JSON.parse(fs.readFileSync(this.indexPath(), 'utf8')) as SessionMeta[];
      return Array.isArray(raw) ? raw : [];
    } catch {
      return [];
    }
  }

  private writeIndex(items: SessionMeta[]): void {
    fs.writeFileSync(this.indexPath(), JSON.stringify(items), 'utf8');
  }

  list(cwd?: string): SessionMeta[] {
    return this.readIndex()
      .filter((s) => !cwd || s.cwd === cwd)
      .sort((a, b) => b.updatedAt - a.updatedAt);
  }

  get(id: string): StoredSession | null {
    try {
      return JSON.parse(fs.readFileSync(this.filePath(id), 'utf8')) as StoredSession;
    } catch {
      return null;
    }
  }

  save(session: StoredSession): void {
    const meta: SessionMeta = {
      id: session.id,
      title: session.title,
      cwd: session.cwd,
      model: session.model,
      sdkSessionId: session.sdkSessionId,
      createdAt: session.createdAt,
      updatedAt: session.updatedAt,
      messageCount: session.messages.length,
    };
    // Diskka yozishdan oldin tasodifan kiritilgan kalit/token'lar yashiriladi.
    const safe = {
      ...session,
      title: redactSecrets(session.title),
      messages: session.messages.map((m) => ({ ...m, content: redactSecrets(m.content) })),
      messageCount: meta.messageCount,
    };
    meta.title = safe.title;
    fs.writeFileSync(this.filePath(session.id), JSON.stringify(safe), 'utf8');
    const items = this.readIndex().filter((s) => s.id !== session.id);
    items.push(meta);
    this.writeIndex(items);
  }

  delete(id: string): void {
    try {
      fs.rmSync(this.filePath(id), { force: true });
    } catch {
      /* ignore */
    }
    this.writeIndex(this.readIndex().filter((s) => s.id !== id));
  }

  rename(id: string, title: string): void {
    const s = this.get(id);
    if (!s) return;
    s.title = title;
    this.save(s);
  }
}
