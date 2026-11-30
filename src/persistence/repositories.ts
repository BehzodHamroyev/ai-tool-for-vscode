import crypto from 'node:crypto';
import type { ChatMessage, ChatRole, SessionRecord } from '../app/types.js';
import { truncateText } from '../utils/format.js';
import { redactSecrets } from '../utils/redact.js';
import type { DatabaseHandle } from './database.js';

export interface ActivityRecord {
  id: string;
  sessionId: string;
  messageId: string | null;
  eventType: string;
  toolName: string | null;
  summary: string;
  status: string;
  createdAt: number;
}

const SECRET_SETTING_KEY_RE = /(api_?key|token|secret|password|credential|auth)/i;

export class SessionRepository {
  constructor(private readonly db: DatabaseHandle) {}

  createSession(params: { title: string; cwd: string; model: string; sdkSessionId?: string | null }): SessionRecord {
    const now = Date.now();
    const id = crypto.randomUUID().slice(0, 8);
    const title = truncateText(redactSecrets(params.title), 120);

    this.db
      .prepare(
        `INSERT INTO sessions (id, title, cwd, model, sdk_session_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(id, title, params.cwd, params.model, params.sdkSessionId ?? null, now, now);

    return {
      id,
      title,
      cwd: params.cwd,
      model: params.model,
      sdkSessionId: params.sdkSessionId ?? null,
      createdAt: now,
      updatedAt: now,
    };
  }

  getSession(id: string): SessionRecord | null {
    const row = this.db
      .prepare(
        `SELECT id, title, cwd, model, sdk_session_id as sdkSessionId, created_at as createdAt, updated_at as updatedAt
         FROM sessions WHERE id = ?`,
      )
      .get(id) as SessionRecord | undefined;
    return row ?? null;
  }

  listSessions(limit = 20): SessionRecord[] {
    return this.db
      .prepare(
        `SELECT id, title, cwd, model, sdk_session_id as sdkSessionId, created_at as createdAt, updated_at as updatedAt
         FROM sessions ORDER BY updated_at DESC LIMIT ?`,
      )
      .all(limit) as SessionRecord[];
  }

  updateSessionSdkId(sessionId: string, sdkSessionId: string): void {
    this.db
      .prepare(`UPDATE sessions SET sdk_session_id = ?, updated_at = ? WHERE id = ?`)
      .run(sdkSessionId, Date.now(), sessionId);
  }

  updateSessionMetadata(sessionId: string, patch: { title?: string; cwd?: string; model?: string }): void {
    const existing = this.getSession(sessionId);
    if (!existing) return;

    this.db
      .prepare(`UPDATE sessions SET title = ?, cwd = ?, model = ?, updated_at = ? WHERE id = ?`)
      .run(
        patch.title ? truncateText(redactSecrets(patch.title), 120) : existing.title,
        patch.cwd ?? existing.cwd,
        patch.model ?? existing.model,
        Date.now(),
        sessionId,
      );
  }

  addMessage(sessionId: string, role: ChatRole, content: string, id?: string): ChatMessage {
    const msgId = id ?? crypto.randomUUID();
    const now = Date.now();
    const safeContent = redactSecrets(content);

    this.db
      .prepare(
        `INSERT OR REPLACE INTO messages (id, session_id, role, content, created_at)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .run(msgId, sessionId, role, safeContent, now);

    this.db.prepare(`UPDATE sessions SET updated_at = ? WHERE id = ?`).run(now, sessionId);

    return {
      id: msgId,
      role,
      content: safeContent,
      createdAt: now,
    };
  }

  getMessages(sessionId: string, limit = 100): ChatMessage[] {
    return this.db
      .prepare(
        `SELECT id, role, content, created_at as createdAt
         FROM messages WHERE session_id = ? ORDER BY created_at ASC LIMIT ?`,
      )
      .all(sessionId, limit) as ChatMessage[];
  }

  addActivity(params: Omit<ActivityRecord, 'id' | 'createdAt'> & { id?: string }): void {
    const id = params.id ?? crypto.randomUUID();
    const now = Date.now();
    const safeSummary = truncateText(redactSecrets(params.summary), 240);

    this.db
      .prepare(
        `INSERT OR REPLACE INTO activity (id, session_id, message_id, event_type, tool_name, summary, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        params.sessionId,
        params.messageId,
        params.eventType,
        params.toolName,
        safeSummary,
        params.status,
        now,
      );
  }

  getSetting(key: string): string | null {
    const row = this.db.prepare(`SELECT value FROM settings WHERE key = ?`).get(key) as
      | { value: string }
      | undefined;
    return row?.value ?? null;
  }

  setSetting(key: string, value: string): void {
    if (SECRET_SETTING_KEY_RE.test(key)) {
      throw new Error(`Refusing to persist potentially sensitive setting key: ${key}`);
    }
    this.db
      .prepare(`INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)`)
      .run(key, redactSecrets(value));
  }
}
