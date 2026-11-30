import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import * as vscode from 'vscode';
import {
  compareVersions,
  isTrustedAssetUrl,
  normalizeReleases,
  parseSums,
  pickAsset,
  platformTarget,
  REPO_RE,
  type ReleaseInfo,
} from './updateUtils.js';

const DEFAULT_REPO = 'BehzodHamroyev/ai-tool-for-vscode';
const LAST_CHECK_KEY = 'hbAi.updates.lastCheck';
const SKIP_KEY = 'hbAi.updates.skipVersion';
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * GitHub Releases orqali yangilanish: tekshirish, eng so'nggi yoki istalgan versiyani
 * yuklab olish (SHA256 bilan tekshiriladi) va VS Code'ga o'rnatish.
 */
export class Updater {
  constructor(private readonly ctx: vscode.ExtensionContext) {}

  get currentVersion(): string {
    return String((this.ctx.extension.packageJSON as { version?: string }).version ?? '0.0.0');
  }

  repo(): string {
    const r = vscode.workspace.getConfiguration('hbAi').get<string>('updates.repository', DEFAULT_REPO).trim();
    return REPO_RE.test(r) ? r : DEFAULT_REPO;
  }

  releasesUrl(): string {
    return `https://github.com/${this.repo()}/releases`;
  }

  private includePrerelease(): boolean {
    return vscode.workspace.getConfiguration('hbAi').get<boolean>('updates.includePrerelease', false);
  }

  async fetchReleases(): Promise<ReleaseInfo[]> {
    const res = await fetch(`https://api.github.com/repos/${this.repo()}/releases?per_page=30`, {
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'hb-ai-vscode-extension' },
      signal: AbortSignal.timeout(15_000),
    });
    if (res.status === 404) throw new Error('Release topilmadi (repo private bo‘lishi yoki hali release chiqmagan bo‘lishi mumkin).');
    if (!res.ok) throw new Error(`GitHub javobi: ${res.status}`);
    const all = normalizeReleases(await res.json());
    return this.includePrerelease() ? all : all.filter((r) => !r.prerelease);
  }

  /** Ishga tushishda: sozlama yoqilgan bo'lsa, kuniga bir marta jim tekshiradi. */
  async checkOnStartup(): Promise<void> {
    if (!vscode.workspace.getConfiguration('hbAi').get<boolean>('updates.checkOnStartup', true)) return;
    const last = this.ctx.globalState.get<number>(LAST_CHECK_KEY, 0);
    if (Date.now() - last < DAY_MS) return;
    await this.ctx.globalState.update(LAST_CHECK_KEY, Date.now());
    try {
      await this.check(false);
    } catch {
      /* jim rejimda tarmoq xatolari ko'rsatilmaydi */
    }
  }

  /** `manual` — foydalanuvchi o'zi bosgan (natijani har doim ko'rsatadi). */
  async check(manual: boolean): Promise<void> {
    let releases: ReleaseInfo[];
    try {
      releases = await this.fetchReleases();
    } catch (e) {
      if (manual) void vscode.window.showErrorMessage(`HB AI: yangilanishni tekshirib bo‘lmadi — ${(e as Error).message}`);
      return;
    }
    const latest = releases[0];
    if (!latest || compareVersions(latest.version, this.currentVersion) <= 0) {
      if (manual) void vscode.window.showInformationMessage(`HB AI: sizda eng so‘nggi versiya (${this.currentVersion}).`);
      return;
    }
    if (!manual && this.ctx.globalState.get<string>(SKIP_KEY) === latest.version) return;

    const choice = await vscode.window.showInformationMessage(
      `HB AI ${latest.version} chiqdi (sizda ${this.currentVersion}).`,
      'O‘rnatish',
      'Nima yangi?',
      'Bu versiyani o‘tkazib yuborish',
    );
    if (choice === 'O‘rnatish') await this.install(latest);
    else if (choice === 'Nima yangi?') {
      await vscode.env.openExternal(vscode.Uri.parse(latest.htmlUrl || this.releasesUrl()));
    } else if (choice === 'Bu versiyani o‘tkazib yuborish') await this.ctx.globalState.update(SKIP_KEY, latest.version);
  }

  /** Versiyalar ro'yxatidan tanlab o'rnatish (yangilash yoki eski versiyaga qaytish). */
  async pickVersion(): Promise<void> {
    let releases: ReleaseInfo[];
    try {
      releases = await vscode.window.withProgress(
        { location: vscode.ProgressLocation.Notification, title: 'HB AI: versiyalar ro‘yxati olinmoqda…' },
        () => this.fetchReleases(),
      );
    } catch (e) {
      void vscode.window.showErrorMessage(`HB AI: versiyalarni olib bo‘lmadi — ${(e as Error).message}`);
      return;
    }
    const target = platformTarget();
    type Item = vscode.QuickPickItem & { release?: ReleaseInfo };
    const items: Item[] = releases.map((r) => {
      const cmp = compareVersions(r.version, this.currentVersion);
      const tag = cmp === 0 ? '$(check) joriy' : cmp > 0 ? '$(arrow-up) yangi' : '$(history) eski';
      const has = target ? pickAsset(r, target) !== null : false;
      return {
        label: `${r.version}${r.prerelease ? ' (beta)' : ''}`,
        description: `${tag} · ${r.publishedAt ? new Date(r.publishedAt).toLocaleDateString() : ''}`,
        detail: has ? firstLine(r.body) : `$(warning) ${target ?? 'bu platforma'} uchun fayl yo‘q`,
        release: has ? r : undefined,
      };
    });
    if (items.length === 0) {
      void vscode.window.showInformationMessage('HB AI: hali release chiqmagan.');
      return;
    }
    const pick = await vscode.window.showQuickPick(items, {
      title: `HB AI — versiyani tanlang (sizda ${this.currentVersion})`,
      placeHolder: 'O‘rnatmoqchi bo‘lgan versiya',
      matchOnDetail: true,
    });
    if (!pick) return;
    if (!pick.release) {
      void vscode.window.showWarningMessage('HB AI: bu versiyada sizning platformangiz uchun fayl yo‘q.');
      return;
    }
    await this.install(pick.release);
  }

  async install(release: ReleaseInfo): Promise<void> {
    const target = platformTarget();
    const asset = target ? pickAsset(release, target) : null;
    if (!target || !asset) {
      void vscode.window.showErrorMessage(`HB AI ${release.version}: ${target ?? process.platform} uchun .vsix topilmadi.`);
      return;
    }
    const repo = this.repo();
    if (!isTrustedAssetUrl(asset.url, repo)) {
      void vscode.window.showErrorMessage('HB AI: yuklab olish manzili ishonchli emas, o‘rnatish bekor qilindi.');
      return;
    }

    const dir = path.join(this.ctx.globalStorageUri.fsPath, 'updates');
    fs.mkdirSync(dir, { recursive: true });
    const dest = path.join(dir, path.basename(asset.name));

    try {
      await vscode.window.withProgress(
        { location: vscode.ProgressLocation.Notification, title: `HB AI ${release.version} yuklanmoqda`, cancellable: true },
        async (progress, token) => {
          const ac = new AbortController();
          token.onCancellationRequested(() => ac.abort());
          const res = await fetch(asset.url, { signal: ac.signal, headers: { 'User-Agent': 'hb-ai-vscode-extension' } });
          if (!res.ok || !res.body) throw new Error(`yuklab olish xatosi: ${res.status}`);
          const total = Number(res.headers.get('content-length') ?? asset.size ?? 0);
          let got = 0;
          let lastPct = 0;
          const hash = crypto.createHash('sha256');
          const src = Readable.fromWeb(res.body as unknown as import('node:stream/web').ReadableStream<Uint8Array>);
          src.on('data', (chunk: Buffer) => {
            hash.update(chunk);
            got += chunk.length;
            if (total > 0) {
              const pct = Math.floor((got / total) * 100);
              if (pct > lastPct) {
                progress.report({ increment: pct - lastPct, message: `${(got / 1048576).toFixed(0)} / ${(total / 1048576).toFixed(0)} MB` });
                lastPct = pct;
              }
            }
          });
          await pipeline(src, fs.createWriteStream(dest));
          await this.verify(release, asset.name, hash.digest('hex'));
        },
      );
    } catch (e) {
      fs.rmSync(dest, { force: true });
      if ((e as Error).name === 'AbortError') return;
      void vscode.window.showErrorMessage(`HB AI: ${(e as Error).message}`);
      return;
    }

    try {
      await vscode.commands.executeCommand('workbench.extensions.installExtension', vscode.Uri.file(dest));
    } catch (e) {
      const pick = await vscode.window.showErrorMessage(
        `HB AI ${release.version} o‘rnatilmadi: ${(e as Error).message}. Faylni qo‘lda o‘rnatishingiz mumkin (Extensions: Install from VSIX…).`,
        'Faylni ko‘rsatish',
      );
      if (pick) await vscode.commands.executeCommand('revealFileInOS', vscode.Uri.file(dest));
      return;
    }
    await this.ctx.globalState.update(SKIP_KEY, undefined);
    const reload = await vscode.window.showInformationMessage(
      `HB AI ${release.version} o‘rnatildi. Kuchga kirishi uchun oynani qayta yuklang.`,
      'Qayta yuklash',
    );
    if (reload) await vscode.commands.executeCommand('workbench.action.reloadWindow');
  }

  /** Release'dagi SHA256SUMS.txt bilan solishtiradi; fayl bo'lmasa foydalanuvchidan so'raydi. */
  private async verify(release: ReleaseInfo, fileName: string, actual: string): Promise<void> {
    const sums = release.assets.find((a) => a.name === 'SHA256SUMS.txt');
    if (!sums || !isTrustedAssetUrl(sums.url, this.repo())) {
      const ok = await vscode.window.showWarningMessage(
        `HB AI ${release.version} uchun SHA256 tekshiruv fayli yo‘q (eski release). Baribir o‘rnatilsinmi?`,
        { modal: true },
        'O‘rnatish',
      );
      if (ok !== 'O‘rnatish') throw Object.assign(new Error('bekor qilindi'), { name: 'AbortError' });
      return;
    }
    const res = await fetch(sums.url, { headers: { 'User-Agent': 'hb-ai-vscode-extension' }, signal: AbortSignal.timeout(15_000) });
    if (!res.ok) throw new Error('SHA256SUMS.txt yuklab bo‘lmadi');
    const expected = parseSums(await res.text()).get(fileName);
    if (!expected) throw new Error(`SHA256SUMS.txt ichida ${fileName} yo‘q`);
    if (expected !== actual) throw new Error('fayl butunligi tekshiruvdan o‘tmadi (SHA256 mos emas) — o‘rnatilmadi');
  }

  clearCache(): void {
    fs.rmSync(path.join(this.ctx.globalStorageUri.fsPath, 'updates'), { recursive: true, force: true });
  }
}

function firstLine(body: string): string {
  const line = body
    .split(/\r?\n/)
    .map((l) => l.replace(/^[-*#\s]+/, '').trim())
    .find(Boolean);
  return line ? (line.length > 100 ? `${line.slice(0, 97)}…` : line) : '';
}
