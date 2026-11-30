import type { CanUseTool, PermissionResult, PermissionUpdate } from '@anthropic-ai/claude-agent-sdk';
import type { PendingPermissionRequest, PermissionDecision } from '../app/types.js';
import { summarizeToolInput } from '../utils/format.js';
import { validatePathWithinRoot } from '../utils/paths.js';
import { redactObject } from '../utils/redact.js';

const LOW_RISK_READ_TOOLS = new Set([
  'Read',
  'Glob',
  'Grep',
  'LS',
  'TaskList',
  'TaskGet',
  'ToolSearch',
]);

const NEVER_AUTO_ALLOW_TOOLS = new Set([
  'Bash',
  'PowerShell',
  'Write',
  'Edit',
  'NotebookEdit',
]);

const HIGH_RISK_COMMAND_PATTERNS: Array<{ pattern: RegExp; reason: string }> = [
  { pattern: /\brm\s+(-[a-z]*[rf]|--recursive|--force)/i, reason: 'Rekursiv yoki majburiy fayl o‘chirish (rm)' },
  { pattern: /\bRemove-Item\b/i, reason: 'PowerShell Remove-Item buyrug‘i' },
  { pattern: /\b(rmdir|rd|del|erase)\b/i, reason: 'Fayl yoki papka o‘chirish buyrug‘i' },
  { pattern: /\b(format|diskpart|bcdedit|cipher)\b/i, reason: 'Disk yoki tizim bo‘limiga ta’sir qiluvchi buyruq' },
  { pattern: /\b(reg\s+(add|delete|import)|Set-ItemProperty|Remove-ItemProperty)\b/i, reason: 'Windows Registry o‘zgartirish' },
  { pattern: /\b(Invoke-Expression|iex)\b/i, reason: 'Dinamik kod bajarish (Invoke-Expression)' },
  { pattern: /(curl|wget|Invoke-WebRequest|irm|iwr)[^|\n]*\|/i, reason: 'Tarmoqdan yuklab olib to‘g‘ridan-to‘g‘ri bajarish' },
  { pattern: /\bpowershell(\.exe)?\s+.*(-enc|-encodedcommand)\b/i, reason: 'Kodlangan PowerShell buyrug‘i' },
  { pattern: /\b(ANTHROPIC_API_KEY|Get-Credential|cmdkey|printenv|export\s+.*KEY)\b/i, reason: 'Credential yoki maxfiy kalitga murojaat' },
];

export interface HighRiskCheck {
  highRisk: boolean;
  reason?: string;
}

/**
 * Checks whether a shell command matches known destructive or high-risk patterns.
 */
export function inspectCommandRisk(command: string): HighRiskCheck {
  for (const { pattern, reason } of HIGH_RISK_COMMAND_PATTERNS) {
    if (pattern.test(command)) {
      return { highRisk: true, reason };
    }
  }
  return { highRisk: false };
}

/**
 * Extracts a target file/directory path from tool input if present.
 */
export function extractTargetPath(input: Record<string, unknown>): string | undefined {
  const candidate = input['file_path'] ?? input['path'] ?? input['notebook_path'];
  return typeof candidate === 'string' && candidate.length > 0 ? candidate : undefined;
}

export class PermissionManager {
  private sessionAllowedTools = new Set<string>();
  private projectRoot: string;

  constructor(projectRoot: string) {
    this.projectRoot = projectRoot;
  }

  setProjectRoot(cwd: string): void {
    this.projectRoot = cwd;
  }

  getProjectRoot(): string {
    return this.projectRoot;
  }

  getSessionAllowedTools(): string[] {
    return Array.from(this.sessionAllowedTools).sort();
  }

  resetSessionAllowances(): void {
    this.sessionAllowedTools.clear();
  }

  /**
   * Evaluates whether a tool call can be auto-allowed, or requires user confirmation.
   */
  evaluatePolicy(
    toolName: string,
    input: Record<string, unknown>,
    blockedPath?: string,
  ): {
    autoAllow: boolean;
    outsideRoot: boolean;
    highRiskCommand: boolean;
    highRiskReason?: string;
    canAlwaysAllow: boolean;
  } {
    const targetPath = blockedPath ?? extractTargetPath(input);
    let outsideRoot = Boolean(blockedPath);

    if (targetPath) {
      const check = validatePathWithinRoot(targetPath, this.projectRoot);
      if (!check.insideRoot) {
        outsideRoot = true;
      }
    }

    let highRiskCommand = false;
    let highRiskReason: string | undefined;

    if (toolName === 'Bash' || toolName === 'PowerShell') {
      const cmd = typeof input['command'] === 'string' ? input['command'] : '';
      const risk = inspectCommandRisk(cmd);
      highRiskCommand = risk.highRisk;
      highRiskReason = risk.reason;
    }

    // Never auto-allow if outside project root or high-risk command
    if (outsideRoot || highRiskCommand) {
      return {
        autoAllow: false,
        outsideRoot,
        highRiskCommand,
        highRiskReason,
        canAlwaysAllow: false,
      };
    }

    // Low-risk read tools inside project root are auto-allowed
    if (LOW_RISK_READ_TOOLS.has(toolName)) {
      return {
        autoAllow: true,
        outsideRoot: false,
        highRiskCommand: false,
        canAlwaysAllow: true,
      };
    }

    // Session-level allowance (only for non-Bash, non-high-risk tools)
    if (!NEVER_AUTO_ALLOW_TOOLS.has(toolName) && this.sessionAllowedTools.has(toolName)) {
      return {
        autoAllow: true,
        outsideRoot: false,
        highRiskCommand: false,
        canAlwaysAllow: true,
      };
    }

    return {
      autoAllow: false,
      outsideRoot: false,
      highRiskCommand: false,
      canAlwaysAllow: toolName !== 'Bash' && toolName !== 'PowerShell',
    };
  }

  /**
   * Creates an SDK-compatible CanUseTool callback that prompts the UI when needed.
   */
  createCanUseToolHandler(
    requestUserApproval: (req: PendingPermissionRequest) => Promise<PermissionDecision>,
  ): CanUseTool {
    return async (toolName, input, options): Promise<PermissionResult> => {
      const policy = this.evaluatePolicy(toolName, input, options.blockedPath);

      if (policy.autoAllow) {
        return {
          behavior: 'allow',
          updatedInput: input,
          toolUseID: options.toolUseID,
        };
      }

      if (options.signal.aborted) {
        return {
          behavior: 'deny',
          message: 'Operation aborted by user.',
          interrupt: true,
          toolUseID: options.toolUseID,
        };
      }

      const safePreview = JSON.stringify(redactObject(input), null, 2);
      const summary = summarizeToolInput(toolName, input);

      const decision = await new Promise<PermissionDecision>((resolve) => {
        let settled = false;
        const finish = (res: PermissionDecision) => {
          if (settled) return;
          settled = true;
          options.signal.removeEventListener('abort', onAbort);
          resolve(res);
        };
        const onAbort = () => {
          finish({ behavior: 'deny', message: 'Operation aborted by user.' });
        };
        options.signal.addEventListener('abort', onAbort, { once: true });

        Promise.resolve(
          requestUserApproval({
            id: options.toolUseID,
            toolName,
            summary,
            title: options.title,
            blockedPath: options.blockedPath,
            decisionReason: options.decisionReason,
            outsideRoot: policy.outsideRoot,
            highRiskCommand: policy.highRiskCommand,
            highRiskReason: policy.highRiskReason,
            inputPreview: safePreview.length > 400 ? `${safePreview.slice(0, 397)}...` : safePreview,
            resolve: finish,
          }),
        )
          .then((returnedDecision) => {
            if (returnedDecision) {
              finish(returnedDecision);
            }
          })
          .catch(() => {
            finish({ behavior: 'deny', message: 'Permission prompt failed.' });
          });
      });

      if (decision.behavior === 'allow') {
        let updatedPermissions: PermissionUpdate[] | undefined;
        if (decision.alwaysAllowTool && policy.canAlwaysAllow) {
          this.sessionAllowedTools.add(toolName);
          if (options.suggestions && options.suggestions.length > 0) {
            updatedPermissions = options.suggestions;
          }
        }
        return {
          behavior: 'allow',
          updatedInput: input,
          updatedPermissions,
          toolUseID: options.toolUseID,
        };
      }

      return {
        behavior: 'deny',
        message: decision.message || `User denied ${toolName}.`,
        toolUseID: options.toolUseID,
      };
    };
  }
}
