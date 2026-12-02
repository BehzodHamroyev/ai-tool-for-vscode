import type { CanUseTool, PermissionResult } from '@anthropic-ai/claude-agent-sdk';
import type { PendingPermissionRequest, PermissionDecision } from '../app/types.js';
import { summarizeToolInput } from '../utils/format.js';
import fs from 'node:fs';
import path from 'node:path';
import { validatePathWithinRoot } from '../utils/paths.js';
import { redactObject } from '../utils/redact.js';
import {
  EDIT_TOOLS,
  emptyRules,
  evaluateRules,
  mergeRules,
  SHELL_TOOLS,
  suggestRule,
  validateRule,
  WEB_TOOLS,
  wholeToolRule,
  type RuleSet,
} from './rules.js';

const LOW_RISK_READ_TOOLS = new Set(['Read', 'Glob', 'Grep', 'LS', 'TaskList', 'TaskGet', 'ToolSearch', 'TodoWrite']);

/** Buyruq boshida yoki `;`, `&`, `|`, `(` dan keyin turgan so'z (masalan `npm run format` mos kelmaydi). */
const CMD = String.raw`(?:^|[;&|(]\s*|\bsudo\s+)`;

const HIGH_RISK_COMMAND_PATTERNS: Array<{ pattern: RegExp; reason: string }> = [
  { pattern: new RegExp(`${CMD}(format|diskpart|bcdedit|cipher|mkfs(\\.\\w+)?|dd)\\b`, 'i'), reason: 'Disk yoki tizim bo‘limiga ta’sir qiluvchi buyruq' },
  { pattern: /\b(reg\s+(add|delete|import)|Set-ItemProperty|Remove-ItemProperty)\b/i, reason: 'Windows Registry o‘zgartirish' },
  { pattern: /\b(Invoke-Expression|iex)\b/i, reason: 'Dinamik kod bajarish (Invoke-Expression)' },
  { pattern: /(curl|wget|Invoke-WebRequest|irm|iwr)[^|\n]*\|\s*(sh|bash|zsh|iex|pwsh|powershell|python\d?|node)\b/i, reason: 'Tarmoqdan yuklab olib to‘g‘ridan-to‘g‘ri bajarish' },
  { pattern: /\bpowershell(\.exe)?\s+.*(-enc|-encodedcommand)\b/i, reason: 'Kodlangan PowerShell buyrug‘i' },
  { pattern: /\b(ANTHROPIC_API_KEY|Get-Credential|cmdkey|printenv|export\s+.*KEY)\b/i, reason: 'Credential yoki maxfiy kalitga murojaat' },
  { pattern: /\bgit\s+push\b[^\n]*(\s--force\b|\s-f\b)/i, reason: 'Majburiy git push (tarixni o‘chirishi mumkin)' },
  { pattern: /\bgit\s+(reset\s+--hard|clean\s+-[a-z]*f)/i, reason: 'Saqlanmagan o‘zgarishlarni o‘chiradigan git buyrug‘i' },
];

export interface HighRiskCheck {
  highRisk: boolean;
  reason?: string;
}

/** Shell buyrug'i ma'lum xavfli naqshlarga mos keladimi. */
/** Keng nishon: ildiz, uy papkasi, wildcard, yuqori papka, disk ildizi, muhit o'zgaruvchisi. */
function isBroadTarget(t: string): boolean {
  const x = t.replace(/^['"]|['"]$/g, '');
  return (
    x.includes('*') ||
    x.includes('?') ||
    /^(\/|~\/?|\.\.?\/?|\$\w+|\$\{\w+\}|%\w+%|[A-Za-z]:[\\/]?)$/.test(x) ||
    /^\.\.([\\/]|$)/.test(x) ||
    /^\/(bin|boot|dev|etc|lib|opt|proc|root|sbin|sys|usr|var|home|Users|System|Library)\b/.test(x) ||
    /^[A-Za-z]:[\\/](Windows|Program Files|Users)\b/i.test(x)
  );
}

/**
 * O'chirish buyruqlarini aniqroq baholaydi: rekursiv o'chirish yoki keng nishon — xavfli;
 * aniq fayl(lar)ni o'chirish (masalan `rm -f /tmp/r.json`) — xavfli emas.
 */
function deletionRisk(command: string): HighRiskCheck {
  const segments = command.split(/\s*(?:&&|\|\||;|\||\r?\n)\s*/);
  for (const seg of segments) {
    const words = seg.trim().split(/\s+/).filter(Boolean);
    while (words[0] === 'sudo' || words[0] === 'command' || words[0] === 'xargs') words.shift();
    const cmd = (words[0] ?? '').toLowerCase().replace(/\.exe$/, '');
    const args = words.slice(1);
    const flags = args.filter((a) => a.startsWith('-') || /^\/[a-z]$/i.test(a));
    const targets = args.filter((a) => !flags.includes(a));
    const broad = targets.some(isBroadTarget);
    if (cmd === 'rm') {
      const recursive = flags.some((f) => /^-[a-z]*r/i.test(f) || f === '--recursive');
      if (recursive) return { highRisk: true, reason: 'Rekursiv o‘chirish (rm -r)' };
      if (broad || targets.length === 0) return { highRisk: true, reason: 'Keng doiradagi o‘chirish (rm)' };
    } else if (cmd === 'remove-item' || cmd === 'ri') {
      if (flags.some((f) => /^-r(ecurse)?$/i.test(f))) return { highRisk: true, reason: 'Rekursiv o‘chirish (Remove-Item -Recurse)' };
      if (broad) return { highRisk: true, reason: 'Keng doiradagi o‘chirish (Remove-Item)' };
    } else if (cmd === 'rmdir' || cmd === 'rd') {
      if (flags.some((f) => /^\/s$/i.test(f) || /^-[a-z]*r/i.test(f)) || broad) {
        return { highRisk: true, reason: 'Papkani ichi bilan o‘chirish (rmdir /s)' };
      }
    } else if (cmd === 'del' || cmd === 'erase') {
      if (flags.some((f) => /^\/s$/i.test(f)) || broad) return { highRisk: true, reason: 'Keng doiradagi o‘chirish (del)' };
    } else if (cmd === 'find' && args.includes('-delete')) {
      return { highRisk: true, reason: 'find -delete bilan ommaviy o‘chirish' };
    }
  }
  return { highRisk: false };
}

export function inspectCommandRisk(command: string): HighRiskCheck {
  const del = deletionRisk(command);
  if (del.highRisk) return del;
  for (const { pattern, reason } of HIGH_RISK_COMMAND_PATTERNS) {
    if (pattern.test(command)) return { highRisk: true, reason };
  }
  return { highRisk: false };
}

/** Tool kirishidan fayl/papka yo'lini oladi. */
export function extractTargetPath(input: Record<string, unknown>): string | undefined {
  const candidate = input['file_path'] ?? input['path'] ?? input['notebook_path'];
  return typeof candidate === 'string' && candidate.length > 0 ? candidate : undefined;
}

/** Avto-ruxsat toifalari (sozlamalardagi tugmalar). */
export interface AutoApprove {
  /** Loyiha ichidagi fayl tahrirlari (Edit/Write/MultiEdit/NotebookEdit). */
  edits: boolean;
  /** Xavfli bo'lmagan terminal buyruqlari. */
  commands: boolean;
  /** WebFetch / WebSearch. */
  web: boolean;
  /** MCP tool'lari (mcp__*). */
  mcp: boolean;
}

export const NO_AUTO_APPROVE: AutoApprove = { edits: false, commands: false, web: false, mcp: false };

/** Doimiy (loyiha/global) qoidalar va avto-ruxsatlarni beruvchi manba — VS Code kengaytmasi to'ldiradi. */
export interface PolicySource {
  rules(): RuleSet;
  autoApprove(): AutoApprove;
  /** Loyiha ichidagidek ishlaydigan qo'shimcha papkalar (absolyut yo'llar). */
  additionalDirectories?(): string[];
  /** "Hammasiga ruxsat" rejimi yoqilganmi (doimiy sozlama). */
  allowAll?(): boolean;
}

/**
 * Loyihadan tashqaridagi fayl uchun qo'shishni taklif qilinadigan papka:
 * fayldan yuqoriga qarab birinchi git ildizi (.git papka yoki worktree'dagi .git fayl),
 * topilmasa faylning o'z papkasi.
 */
export function suggestDirectoryFor(target: string): string {
  const abs = path.resolve(target);
  let dir = fs.existsSync(abs) && fs.statSync(abs).isDirectory() ? abs : path.dirname(abs);
  const start = dir;
  for (let i = 0; i < 30; i++) {
    if (fs.existsSync(path.join(dir, '.git'))) return dir;
    const up = path.dirname(dir);
    if (up === dir) break;
    dir = up;
  }
  return start;
}

export interface PolicyResult {
  autoAllow: boolean;
  autoDeny?: boolean;
  /** Qaysi qoida/sabab qaror qildi (ko'rsatish uchun). */
  reason?: string;
  outsideRoot: boolean;
  highRiskCommand: boolean;
  highRiskReason?: string;
  canAlwaysAllow: boolean;
  suggestedRule?: string;
  suggestedDirectory?: string;
  canAllowAll?: boolean;
}

export class PermissionManager {
  /** Shu suhbat davomidagi qoidalar ("Shu suhbatda ruxsat" tugmalari). */
  private sessionRules: RuleSet = emptyRules();
  /** "Shu suhbatda hammasiga ruxsat" bosilgan. */
  private sessionAllowAll = false;
  private projectRoot: string;
  private source?: PolicySource;

  constructor(projectRoot: string, source?: PolicySource) {
    this.projectRoot = projectRoot;
    this.source = source;
  }

  setPolicySource(source: PolicySource | undefined): void {
    this.source = source;
  }

  setProjectRoot(cwd: string): void {
    this.projectRoot = cwd;
  }

  getProjectRoot(): string {
    return this.projectRoot;
  }

  getSessionRules(): RuleSet {
    return mergeRules(this.sessionRules);
  }

  /** Eski API (terminal UI): sessiyada ruxsat berilgan qoidalar ro'yxati. */
  getSessionAllowedTools(): string[] {
    return [...this.sessionRules.allow].sort();
  }

  addSessionRule(kind: keyof RuleSet, rule: string): string | undefined {
    const err = validateRule(rule);
    if (err) return err;
    const r = rule.trim();
    if (!this.sessionRules[kind].includes(r)) this.sessionRules[kind].push(r);
    return undefined;
  }

  removeSessionRule(kind: keyof RuleSet, rule: string): void {
    this.sessionRules[kind] = this.sessionRules[kind].filter((r) => r !== rule);
  }

  resetSessionAllowances(): void {
    this.sessionRules = emptyRules();
    this.sessionAllowAll = false;
  }

  setSessionAllowAll(value: boolean): void {
    this.sessionAllowAll = value;
  }

  getSessionAllowAll(): boolean {
    return this.sessionAllowAll;
  }

  /** Yo'l loyiha ildizi yoki qo'shimcha papkalardan birining ichidami. */
  isAllowedPath(target: string): boolean {
    if (validatePathWithinRoot(target, this.projectRoot).insideRoot) return true;
    const abs = path.resolve(this.projectRoot, target);
    return (this.source?.additionalDirectories?.() ?? []).some((d) => validatePathWithinRoot(abs, d).insideRoot);
  }

  /** Tool chaqiruvini avtomatik ruxsat/rad etish yoki foydalanuvchidan so'rash kerakligini aniqlaydi. */
  evaluatePolicy(toolName: string, input: Record<string, unknown>, blockedPath?: string): PolicyResult {
    const targetPath = blockedPath ?? extractTargetPath(input);
    const outsideRoot = targetPath ? !this.isAllowedPath(targetPath) : false;
    const allowAll = this.sessionAllowAll || this.source?.allowAll?.() === true;

    let highRiskCommand = false;
    let highRiskReason: string | undefined;
    if (SHELL_TOOLS.has(toolName)) {
      const risk = inspectCommandRisk(typeof input['command'] === 'string' ? input['command'] : '');
      highRiskCommand = risk.highRisk;
      highRiskReason = risk.reason;
    }

    const suggestedRule = suggestRule(toolName, input, this.projectRoot);
    const rules = mergeRules(this.sessionRules, this.source?.rules());
    const match = evaluateRules(rules, toolName, input, this.projectRoot);
    const base = {
      outsideRoot,
      highRiskCommand,
      highRiskReason,
      suggestedRule,
      suggestedDirectory: outsideRoot && targetPath ? suggestDirectoryFor(path.resolve(this.projectRoot, targetPath)) : undefined,
      canAllowAll: !highRiskCommand,
    };

    // 1) deny qoidalari har doim ustun
    if (match?.decision === 'deny') {
      return { ...base, autoAllow: false, autoDeny: true, reason: match.rule, canAlwaysAllow: false };
    }
    // 2) xavfli buyruq — hech narsa ochmaydi, doim so'raladi
    if (highRiskCommand) {
      return { ...base, autoAllow: false, canAlwaysAllow: false };
    }
    // 3) loyihadan (va qo'shimcha papkalardan) tashqari: "hammasiga ruxsat"da faqat o'qish ochiladi
    if (outsideRoot) {
      if (allowAll && LOW_RISK_READ_TOOLS.has(toolName)) return { ...base, autoAllow: true, reason: 'allow-all', canAlwaysAllow: false };
      return { ...base, autoAllow: false, canAlwaysAllow: false };
    }
    // "Hammasiga ruxsat": ask qoidalaridan boshqa hammasi
    if (allowAll && match?.decision !== 'ask') {
      return { ...base, autoAllow: true, reason: 'allow-all', canAlwaysAllow: true };
    }
    // 3) ask qoidasi
    if (match?.decision === 'ask') {
      return { ...base, autoAllow: false, reason: match.rule, canAlwaysAllow: true };
    }
    // 4) allow qoidasi
    if (match?.decision === 'allow') {
      return { ...base, autoAllow: true, reason: match.rule, canAlwaysAllow: true };
    }
    // 5) xavfsiz o'qish tool'lari
    if (LOW_RISK_READ_TOOLS.has(toolName)) {
      return { ...base, autoAllow: true, canAlwaysAllow: true };
    }
    // 6) avto-ruxsat toifalari
    const auto = this.source?.autoApprove() ?? NO_AUTO_APPROVE;
    const byCategory =
      (auto.edits && EDIT_TOOLS.has(toolName)) ||
      (auto.commands && SHELL_TOOLS.has(toolName)) ||
      (auto.web && WEB_TOOLS.has(toolName)) ||
      (auto.mcp && toolName.startsWith('mcp__'));
    if (byCategory) {
      return { ...base, autoAllow: true, reason: 'auto-approve', canAlwaysAllow: true };
    }
    return { ...base, autoAllow: false, canAlwaysAllow: true };
  }

  /** SDK uchun canUseTool: kerak bo'lsa UI'dan so'raydi. */
  createCanUseToolHandler(
    requestUserApproval: (req: PendingPermissionRequest) => Promise<PermissionDecision>,
  ): CanUseTool {
    return async (toolName, input, options): Promise<PermissionResult> => {
      const policy = this.evaluatePolicy(toolName, input, options.blockedPath);

      if (policy.autoDeny) {
        return {
          behavior: 'deny',
          message: `Ruxsat qoidasi bilan taqiqlangan: ${policy.reason ?? toolName}`,
          toolUseID: options.toolUseID,
        };
      }
      if (policy.autoAllow) {
        return { behavior: 'allow', updatedInput: input, toolUseID: options.toolUseID };
      }
      if (options.signal.aborted) {
        return { behavior: 'deny', message: 'Operation aborted by user.', interrupt: true, toolUseID: options.toolUseID };
      }

      const safePreview = JSON.stringify(redactObject(input), null, 2);
      const decision = await new Promise<PermissionDecision>((resolve) => {
        let settled = false;
        const finish = (res: PermissionDecision) => {
          if (settled) return;
          settled = true;
          options.signal.removeEventListener('abort', onAbort);
          resolve(res);
        };
        const onAbort = () => finish({ behavior: 'deny', message: 'Operation aborted by user.' });
        options.signal.addEventListener('abort', onAbort, { once: true });

        Promise.resolve(
          requestUserApproval({
            id: options.toolUseID,
            toolName,
            summary: summarizeToolInput(toolName, input),
            title: options.title,
            blockedPath: options.blockedPath,
            decisionReason: options.decisionReason,
            outsideRoot: policy.outsideRoot,
            highRiskCommand: policy.highRiskCommand,
            highRiskReason: policy.highRiskReason,
            inputPreview: safePreview.length > 1200 ? `${safePreview.slice(0, 1197)}...` : safePreview,
            suggestedRule: policy.canAlwaysAllow ? policy.suggestedRule : undefined,
            wholeToolRule: policy.canAlwaysAllow ? wholeToolRule(toolName) : undefined,
            canAlwaysAllow: policy.canAlwaysAllow,
            suggestedDirectory: policy.suggestedDirectory,
            canAllowAll: policy.canAllowAll,
            rawInput: input,
            resolve: finish,
          }),
        )
          .then((d) => d && finish(d))
          .catch(() => finish({ behavior: 'deny', message: 'Permission prompt failed.' }));
      });

      if (decision.behavior === 'allow') {
        if (decision.scope === 'session-all' && policy.canAllowAll) this.sessionAllowAll = true;
        if (policy.canAlwaysAllow) {
          const scope = decision.scope ?? (decision.alwaysAllowTool ? 'session-tool' : 'once');
          if (scope === 'session-tool') this.addSessionRule('allow', wholeToolRule(toolName));
          if (scope === 'session-rule') {
            const rule = decision.rule?.trim() || policy.suggestedRule || wholeToolRule(toolName);
            if (this.addSessionRule('allow', rule)) this.addSessionRule('allow', policy.suggestedRule ?? wholeToolRule(toolName));
          }
        }
        return { behavior: 'allow', updatedInput: input, toolUseID: options.toolUseID };
      }

      return { behavior: 'deny', message: decision.message || `User denied ${toolName}.`, toolUseID: options.toolUseID };
    };
  }
}
