/** Yangilanish uchun sof (vscode'siz) yordamchilar — testlanadi. */

export interface ReleaseAsset {
  name: string;
  url: string;
  size: number;
}

export interface ReleaseInfo {
  tag: string;
  version: string;
  name: string;
  body: string;
  publishedAt: string;
  prerelease: boolean;
  draft: boolean;
  htmlUrl: string;
  assets: ReleaseAsset[];
}

const SEMVER_RE = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?/;

/** a > b → 1, a < b → -1, teng → 0. Pre-release (1.0.0-beta) relizdan (1.0.0) kichik. */
export function compareVersions(a: string, b: string): number {
  const pa = SEMVER_RE.exec(a.trim());
  const pb = SEMVER_RE.exec(b.trim());
  if (!pa || !pb) return a.localeCompare(b);
  for (let i = 1; i <= 3; i++) {
    const d = Number(pa[i]) - Number(pb[i]);
    if (d !== 0) return d > 0 ? 1 : -1;
  }
  const ra = pa[4];
  const rb = pb[4];
  if (ra === rb) return 0;
  if (!ra) return 1;
  if (!rb) return -1;
  const xa = ra.split('.');
  const xb = rb.split('.');
  for (let i = 0; i < Math.max(xa.length, xb.length); i++) {
    const sa = xa[i];
    const sb = xb[i];
    if (sa === undefined) return -1;
    if (sb === undefined) return 1;
    const na = /^\d+$/.test(sa) ? Number(sa) : NaN;
    const nb = /^\d+$/.test(sb) ? Number(sb) : NaN;
    if (!Number.isNaN(na) && !Number.isNaN(nb)) {
      if (na !== nb) return na > nb ? 1 : -1;
    } else if (sa !== sb) {
      return sa > sb ? 1 : -1;
    }
  }
  return 0;
}

/** VS Code target nomi: win32-x64, darwin-arm64, darwin-x64, linux-x64, linux-arm64... */
export function platformTarget(platform: string = process.platform, arch: string = process.arch): string | null {
  const archMap: Record<string, string> = { x64: 'x64', arm64: 'arm64', arm: 'armhf' };
  const a = archMap[arch];
  if (!a) return null;
  if (platform === 'win32' || platform === 'darwin' || platform === 'linux') return `${platform}-${a}`;
  return null;
}

/** Release ichidan shu platformaga mos .vsix ni topadi (hb-ai-<target>-<versiya>.vsix). */
export function pickAsset(release: ReleaseInfo, target: string): ReleaseAsset | null {
  const prefix = `hb-ai-${target}-`;
  return release.assets.find((a) => a.name.startsWith(prefix) && a.name.endsWith('.vsix')) ?? null;
}

/** `SHA256SUMS.txt` ("<hex>  <fayl>") ni xaritaga aylantiradi. */
export function parseSums(text: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const line of text.split(/\r?\n/)) {
    const m = /^([a-f0-9]{64})\s+\*?(.+)$/i.exec(line.trim());
    if (m && m[1] && m[2]) out.set(m[2].trim(), m[1].toLowerCase());
  }
  return out;
}

/** GitHub API javobini xavfsiz ReleaseInfo'ga aylantiradi. */
export function normalizeReleases(json: unknown): ReleaseInfo[] {
  if (!Array.isArray(json)) return [];
  const out: ReleaseInfo[] = [];
  for (const r of json as Array<Record<string, unknown>>) {
    const tag = typeof r['tag_name'] === 'string' ? r['tag_name'] : '';
    if (!SEMVER_RE.test(tag)) continue;
    const assets = Array.isArray(r['assets']) ? (r['assets'] as Array<Record<string, unknown>>) : [];
    out.push({
      tag,
      version: tag.replace(/^v/, ''),
      name: typeof r['name'] === 'string' && r['name'] ? r['name'] : tag,
      body: typeof r['body'] === 'string' ? r['body'] : '',
      publishedAt: typeof r['published_at'] === 'string' ? r['published_at'] : '',
      prerelease: r['prerelease'] === true,
      draft: r['draft'] === true,
      htmlUrl: typeof r['html_url'] === 'string' ? r['html_url'] : '',
      assets: assets
        .filter((a) => typeof a['name'] === 'string' && typeof a['browser_download_url'] === 'string')
        .map((a) => ({ name: String(a['name']), url: String(a['browser_download_url']), size: Number(a['size'] ?? 0) })),
    });
  }
  return out.filter((r) => !r.draft).sort((a, b) => compareVersions(b.version, a.version));
}

/** Yuklab olish URL'i faqat shu repo release'laridan bo'lishi kerak. */
export function isTrustedAssetUrl(url: string, repo: string): boolean {
  return url.startsWith(`https://github.com/${repo}/releases/download/`);
}

export const REPO_RE = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
