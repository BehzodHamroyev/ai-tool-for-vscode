import path from 'node:path';

/**
 * Claude Code uslubidagi ruxsat qoidalari.
 *
 *   Bash                 — butun tool
 *   Bash(npm test)       — aynan shu buyruq
 *   Bash(npm run test:*) — shu prefiks bilan boshlanadigan buyruqlar
 *   Bash(git * --dry-run)— `*` istalgan matn
 *   Edit(src/**)         — loyiha ichidagi glob (Edit barcha tahrir tool'larini qamraydi)
 *   Read(/docs/*.md)     — `/` bilan boshlansa ham loyiha ildiziga nisbatan
 *   WebFetch(domain:github.com)
 *   mcp__server__*       — tool nomida `*`
 *
 * Tartib: deny > ask > allow.
 */

export type RuleKind = 'allow' | 'deny' | 'ask';
export const RULE_KINDS: RuleKind[] = ['allow', 'ask', 'deny'];

export interface RuleSet {
  allow: string[];
  deny: string[];
  ask: string[];
}

export function emptyRules(): RuleSet {
  return { allow: [], deny: [], ask: [] };
}

export function mergeRules(...sets: Array<Partial<RuleSet> | undefined>): RuleSet {
  const out = emptyRules();
  for (const s of sets) {
    if (!s) continue;
    for (const k of RULE_KINDS) {
      for (const r of s[k] ?? []) if (typeof r === 'string' && r.trim() && !out[k].includes(r.trim())) out[k].push(r.trim());
    }
  }
  return out;
}

export const SHELL_TOOLS = new Set(['Bash', 'PowerShell']);
export const EDIT_TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit']);
export const FILE_TOOLS = new Set([...EDIT_TOOLS, 'Read', 'Glob', 'Grep', 'LS']);
export const WEB_TOOLS = new Set(['WebFetch', 'WebSearch']);

export interface ParsedRule {
  tool: string;
  spec?: string;
}

const RULE_RE = /^([A-Za-z0-9_*.-]+)(?:\(([\s\S]*)\))?$/;

export function parseRule(rule: string): ParsedRule | null {
  const m = RULE_RE.exec(rule.trim());
  if (!m || !m[1]) return null;
  const spec = m[2]?.trim();
  return spec === undefined || spec === '' ? { tool: m[1] } : { tool: m[1], spec };
}

/** Foydalanuvchiga ko'rsatiladigan xato matni yoki undefined (to'g'ri). */
export function validateRule(rule: string): string | undefined {
  const r = rule.trim();
  if (!r) return 'Qoida bo‘sh';
  if (r.length > 500) return 'Qoida juda uzun';
  const p = parseRule(r);
  if (!p) return 'Format: Tool yoki Tool(qiymat), masalan Bash(npm test:*)';
  if (p.spec && WEB_TOOLS.has(p.tool) && p.tool === 'WebFetch' && !/^domain:[a-z0-9.-]+$/i.test(p.spec)) {
    return 'WebFetch uchun: WebFetch(domain:misol.com)';
  }
  return undefined;
}

function escapeRe(s: string): string {
  return s.replace(/[.+^${}()|[\]\\]/g, '\\$&');
}

/** `*` → istalgan matn (shell va tool nomlari uchun). */
function wildcardToRegex(pattern: string, flags = ''): RegExp {
  return new RegExp(`^${pattern.split('*').map(escapeRe).join('[\\s\\S]*')}$`, flags);
}

/** Fayl glob: `**` istalgan papkalar, `*` bitta segment ichida, `?` bitta belgi. */
export function globToRegex(glob: string, caseInsensitive: boolean): RegExp {
  let re = '';
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i]!;
    if (c === '*') {
      if (glob[i + 1] === '*') {
        const slash = glob[i + 2] === '/';
        re += slash ? '(?:.*/)?' : '.*';
        i += slash ? 2 : 1;
      } else {
        re += '[^/]*';
      }
    } else if (c === '?') {
      re += '[^/]';
    } else {
      re += escapeRe(c);
    }
  }
  return new RegExp(`^${re}$`, caseInsensitive ? 'i' : '');
}

function toolMatches(ruleTool: string, toolName: string): boolean {
  if (ruleTool === toolName) return true;
  if (ruleTool === 'Edit' && EDIT_TOOLS.has(toolName)) return true;
  if (ruleTool.includes('*')) return wildcardToRegex(ruleTool).test(toolName);
  return false;
}

/** Murakkab buyruqni qismlarga ajratadi; `$(...)`/backtick bo'lsa null (xavfsiz tomonda — mos kelmaydi). */
export function splitShellCommand(cmd: string): string[] | null {
  if (/`|\$\(|<\(|>\(/.test(cmd)) return null;
  return cmd
    .split(/\s*(?:&&|\|\||;|\||\r?\n|&(?!>))\s*/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function matchShellSpec(spec: string, cmd: string): boolean {
  const c = cmd.trim().replace(/\s+/g, ' ');
  if (spec.endsWith(':*')) {
    const prefix = spec.slice(0, -2).trim().replace(/\s+/g, ' ');
    return c === prefix || c.startsWith(`${prefix} `);
  }
  if (spec.includes('*')) return wildcardToRegex(spec.replace(/\s+/g, ' ')).test(c);
  return c === spec.trim().replace(/\s+/g, ' ');
}

function targetPathOf(input: Record<string, unknown>): string | undefined {
  const p = input['file_path'] ?? input['path'] ?? input['notebook_path'];
  return typeof p === 'string' && p ? p : undefined;
}

function matchPathSpec(spec: string, toolName: string, input: Record<string, unknown>, root: string): boolean {
  const ci = process.platform === 'win32';
  const target = targetPathOf(input) ?? (toolName === 'Glob' || toolName === 'Grep' || toolName === 'LS' ? root : undefined);
  if (!target) return false;
  const abs = path.resolve(root, target);
  const s = spec.replace(/\\/g, '/');
  let absSpec: string | undefined;
  if (s.startsWith('//')) absSpec = s.slice(1); // //etc/hosts → /etc/hosts
  else if (s.startsWith('~/')) absSpec = `${(process.env['HOME'] ?? process.env['USERPROFILE'] ?? '').replace(/\\/g, '/')}/${s.slice(2)}`;
  else if (/^[A-Za-z]:\//.test(s)) absSpec = s;
  if (absSpec) {
    return globToRegex(absSpec, ci).test(abs.replace(/\\/g, '/'));
  }
  const rel = path.relative(root, abs).replace(/\\/g, '/');
  if (rel.startsWith('..') || path.isAbsolute(rel)) return false; // nisbiy qoida faqat loyiha ichida
  const pattern = s.replace(/^\.?\//, '');
  return globToRegex(pattern, ci).test(rel || '.');
}

function matchWebSpec(spec: string, input: Record<string, unknown>): boolean {
  const m = /^domain:(.+)$/i.exec(spec);
  if (!m) return false;
  const url = typeof input['url'] === 'string' ? input['url'] : '';
  try {
    const host = new URL(url).hostname.toLowerCase();
    const d = m[1]!.toLowerCase();
    return host === d || host.endsWith(`.${d}`);
  } catch {
    return false;
  }
}

/** Bitta qoida bitta (oddiy) chaqiruvga mos keladimi. Shell uchun `cmd` alohida qism. */
function matchOne(rule: ParsedRule, toolName: string, input: Record<string, unknown>, root: string, cmd?: string): boolean {
  if (!toolMatches(rule.tool, toolName)) return false;
  if (!rule.spec || rule.spec === '*') return true;
  if (SHELL_TOOLS.has(toolName)) return matchShellSpec(rule.spec, cmd ?? String(input['command'] ?? ''));
  if (FILE_TOOLS.has(toolName)) return matchPathSpec(rule.spec, toolName, input, root);
  if (toolName === 'WebFetch') return matchWebSpec(rule.spec, input);
  return false;
}

export interface RuleMatch {
  decision: RuleKind;
  rule: string;
}

/**
 * Qoidalarni baholaydi. Shell buyruqlari `&&`, `|`, `;` bo'yicha bo'linadi:
 *  - deny/ask: istalgan qism mos kelsa yetarli;
 *  - allow: HAR BIR qism allow qoidasiga mos kelishi shart (`npm test && rm -rf` o'tmaydi).
 */
export function evaluateRules(rules: RuleSet, toolName: string, input: Record<string, unknown>, root: string): RuleMatch | undefined {
  const parse = (list: string[]) => list.map((r) => ({ raw: r, p: parseRule(r) })).filter((x): x is { raw: string; p: ParsedRule } => x.p !== null);
  const deny = parse(rules.deny);
  const ask = parse(rules.ask);
  const allow = parse(rules.allow);

  if (SHELL_TOOLS.has(toolName)) {
    const full = String(input['command'] ?? '');
    const parts = splitShellCommand(full);
    const pieces = parts ?? [full];
    for (const kind of [
      ['deny', deny],
      ['ask', ask],
    ] as const) {
      for (const r of kind[1]) {
        // butun tool qoidasi yoki istalgan qism / to'liq buyruq mos kelsa
        if (matchOne(r.p, toolName, input, root, full) || pieces.some((c) => matchOne(r.p, toolName, input, root, c))) {
          return { decision: kind[0], rule: r.raw };
        }
      }
    }
    const wholeTool = allow.find((r) => toolMatches(r.p.tool, toolName) && (!r.p.spec || r.p.spec === '*'));
    if (wholeTool) return { decision: 'allow', rule: wholeTool.raw };
    if (!parts || parts.length === 0) return undefined; // substitution — prefiks qoidalari ishlamaydi
    let used: string | undefined;
    for (const c of parts) {
      const hit = allow.find((r) => matchOne(r.p, toolName, input, root, c));
      if (!hit) return undefined;
      used ??= hit.raw;
    }
    return used ? { decision: 'allow', rule: used } : undefined;
  }

  for (const [kind, list] of [
    ['deny', deny],
    ['ask', ask],
    ['allow', allow],
  ] as const) {
    const hit = list.find((r) => matchOne(r.p, toolName, input, root));
    if (hit) return { decision: kind, rule: hit.raw };
  }
  return undefined;
}

const TWO_WORD_CLIS = new Set([
  'npm', 'pnpm', 'yarn', 'bun', 'npx', 'git', 'cargo', 'go', 'dotnet', 'docker', 'kubectl', 'pip', 'pip3',
  'poetry', 'uv', 'make', 'gradle', 'mvn', 'composer', 'php', 'python', 'python3', 'py', 'node', 'deno', 'gh', 'az', 'aws',
]);

/** Ruxsat kartasida taklif qilinadigan qoida (foydalanuvchi tahrirlashi mumkin). */
export function suggestRule(toolName: string, input: Record<string, unknown>, root: string): string {
  if (SHELL_TOOLS.has(toolName)) {
    const cmd = String(input['command'] ?? '').trim();
    const first = splitShellCommand(cmd)?.[0] ?? cmd;
    const words = first.split(/\s+/).filter(Boolean);
    if (words.length === 0) return toolName;
    const w0 = words[0]!;
    const w1 = words[1];
    if (w1 && TWO_WORD_CLIS.has(w0.toLowerCase()) && !w1.startsWith('-')) {
      // npm run <script> → 3 so'z
      if ((w0 === 'npm' || w0 === 'pnpm' || w0 === 'yarn' || w0 === 'bun') && w1 === 'run' && words[2]) {
        return `${toolName}(${w0} run ${words[2]}:*)`;
      }
      return `${toolName}(${w0} ${w1}:*)`;
    }
    return `${toolName}(${w0}:*)`;
  }
  if (FILE_TOOLS.has(toolName)) {
    const t = targetPathOf(input);
    const ruleTool = EDIT_TOOLS.has(toolName) ? 'Edit' : toolName;
    if (!t) return ruleTool;
    const rel = path.relative(root, path.resolve(root, t)).replace(/\\/g, '/');
    if (rel.startsWith('..') || path.isAbsolute(rel)) return ruleTool;
    return `${ruleTool}(${rel})`;
  }
  if (toolName === 'WebFetch') {
    try {
      return `WebFetch(domain:${new URL(String(input['url'] ?? '')).hostname})`;
    } catch {
      return 'WebFetch';
    }
  }
  return toolName;
}

/** Butun tool qoidasi (Edit oilasi uchun `Edit`). */
export function wholeToolRule(toolName: string): string {
  return EDIT_TOOLS.has(toolName) ? 'Edit' : toolName;
}
