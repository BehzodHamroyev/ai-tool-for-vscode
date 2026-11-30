import fs from 'node:fs';
import path from 'node:path';

/** Bitta fayl holati: tahrirdan oldingi mazmun yoki "fayl yo'q edi". */
export interface FileSnapshot {
  existed: boolean;
  content?: string;
  /** Juda katta yoki binary — tiklab bo'lmaydi. */
  skipped?: boolean;
}

/** Bitta foydalanuvchi xabari (turn) davomida o'zgargan fayllarning boshlang'ich holati. */
export interface TurnCheckpoint {
  turnId: string;
  createdAt: number;
  files: Record<string, FileSnapshot>;
}

export interface RestoreResult {
  restored: string[];
  deleted: string[];
  skipped: string[];
}

const MAX_FILE_BYTES = 2 * 1024 * 1024;
const ID_RE = /^[A-Za-z0-9_-]+$/;

export function readSnapshot(absPath: string): FileSnapshot {
  try {
    const st = fs.statSync(absPath);
    if (!st.isFile()) return { existed: true, skipped: true };
    if (st.size > MAX_FILE_BYTES) return { existed: true, skipped: true };
    const buf = fs.readFileSync(absPath);
    if (buf.includes(0)) return { existed: true, skipped: true }; // binary
    return { existed: true, content: buf.toString('utf8') };
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return { existed: false };
    return { existed: true, skipped: true };
  }
}

/**
 * Fayl checkpointlari: Edit/Write'dan OLDIN faylning holati saqlanadi (har turn uchun birinchi marta).
 * Diskda: <dir>/<sessionId>/<turnId>.json. Bash orqali qilingan o'zgarishlar qamrab olinmaydi.
 */
export class CheckpointStore {
  private current: { sessionId: string; cp: TurnCheckpoint } | null = null;

  constructor(private readonly dir: string) {}

  private sessionDir(sessionId: string): string {
    if (!ID_RE.test(sessionId)) throw new Error('Noto‘g‘ri sessiya id');
    return path.join(this.dir, sessionId);
  }

  private file(sessionId: string, turnId: string): string {
    if (!ID_RE.test(turnId)) throw new Error('Noto‘g‘ri turn id');
    return path.join(this.sessionDir(sessionId), `${turnId}.json`);
  }

  /** Yangi turn boshlanishi (foydalanuvchi xabari yuborilganda). */
  begin(sessionId: string, turnId: string): void {
    this.current = { sessionId, cp: { turnId, createdAt: Date.now(), files: {} } };
  }

  end(): void {
    this.current = null;
  }

  /** Fayl o'zgarishidan oldin chaqiriladi. Turn ichida faqat birinchi holat saqlanadi. */
  snapshot(absPath: string): FileSnapshot | undefined {
    if (!this.current) return undefined;
    const key = path.resolve(absPath);
    const { cp, sessionId } = this.current;
    if (!cp.files[key]) {
      cp.files[key] = readSnapshot(key);
      this.write(sessionId, cp);
    }
    return cp.files[key];
  }

  private write(sessionId: string, cp: TurnCheckpoint): void {
    fs.mkdirSync(this.sessionDir(sessionId), { recursive: true });
    fs.writeFileSync(this.file(sessionId, cp.turnId), JSON.stringify(cp), 'utf8');
  }

  list(sessionId: string): TurnCheckpoint[] {
    let names: string[] = [];
    try {
      names = fs.readdirSync(this.sessionDir(sessionId)).filter((n) => n.endsWith('.json'));
    } catch {
      return [];
    }
    const out: TurnCheckpoint[] = [];
    for (const n of names) {
      try {
        out.push(JSON.parse(fs.readFileSync(path.join(this.sessionDir(sessionId), n), 'utf8')) as TurnCheckpoint);
      } catch {
        /* buzilgan fayl — o'tkazib yuboramiz */
      }
    }
    return out.sort((a, b) => a.createdAt - b.createdAt);
  }

  /** `turnId` va undan keyingi turnlarda o'zgargan fayllar (tiklash oldidan ko'rsatish uchun). */
  filesSince(sessionId: string, turnId: string, turnOrder: string[]): string[] {
    const idx = turnOrder.indexOf(turnId);
    const later = new Set(idx >= 0 ? turnOrder.slice(idx) : [turnId]);
    const files = new Set<string>();
    for (const cp of this.list(sessionId)) if (later.has(cp.turnId)) for (const f of Object.keys(cp.files)) files.add(f);
    return [...files];
  }

  /**
   * Fayllarni `turnId` turnidan OLDINGI holatga qaytaradi: shu va keyingi turnlardagi
   * eng birinchi snapshot olinadi. `turnOrder` — suhbatdagi foydalanuvchi xabarlari tartibi.
   */
  restore(sessionId: string, turnId: string, turnOrder: string[]): RestoreResult {
    const idx = turnOrder.indexOf(turnId);
    const later = idx >= 0 ? turnOrder.slice(idx) : [turnId];
    const laterSet = new Set(later);
    const cps = this.list(sessionId)
      .filter((c) => laterSet.has(c.turnId))
      .sort((a, b) => later.indexOf(a.turnId) - later.indexOf(b.turnId));

    const earliest = new Map<string, FileSnapshot>();
    for (const cp of cps) for (const [f, snap] of Object.entries(cp.files)) if (!earliest.has(f)) earliest.set(f, snap);

    const res: RestoreResult = { restored: [], deleted: [], skipped: [] };
    for (const [f, snap] of earliest) {
      try {
        if (snap.skipped) {
          res.skipped.push(f);
        } else if (!snap.existed) {
          if (fs.existsSync(f)) {
            fs.rmSync(f, { force: true });
            res.deleted.push(f);
          }
        } else {
          fs.mkdirSync(path.dirname(f), { recursive: true });
          fs.writeFileSync(f, snap.content ?? '', 'utf8');
          res.restored.push(f);
        }
      } catch {
        res.skipped.push(f);
      }
    }
    this.drop(sessionId, later);
    return res;
  }

  drop(sessionId: string, turnIds: string[]): void {
    for (const t of turnIds) {
      try {
        fs.rmSync(this.file(sessionId, t), { force: true });
      } catch {
        /* yo'q */
      }
    }
  }

  deleteSession(sessionId: string): void {
    try {
      fs.rmSync(this.sessionDir(sessionId), { recursive: true, force: true });
    } catch {
      /* yo'q */
    }
  }

  clearAll(): void {
    fs.rmSync(this.dir, { recursive: true, force: true });
  }
}
