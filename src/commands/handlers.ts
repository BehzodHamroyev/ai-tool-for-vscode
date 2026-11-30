import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { DEFAULT_MODELS, type ChatMessage, type UsageInfo } from '../app/types.js';
import type { BehzodAgentClient } from '../agent/client.js';
import type { SessionRepository } from '../persistence/repositories.js';
import { formatCostUsd, formatDuration, formatTokens } from '../utils/format.js';
import { validateDirectory } from '../utils/paths.js';
import type { SlashCommandName } from './parser.js';

export interface CommandContext {
  cwd: string;
  model: string;
  sessionId: string;
  sdkSessionId: string | null;
  usage: UsageInfo;
  messages: ChatMessage[];
  agentClient: BehzodAgentClient;
  repo: SessionRepository;
  onClearUi: () => void;
  onNewSession: () => void;
  onResumeSession: (id: string) => void;
  onChangeCwd: (newCwd: string) => void;
  onChangeModel: (newModel: string) => void;
  onQuit: () => void;
  onShowHelp: () => void;
}

export interface CommandResult {
  systemMessage?: string;
}

/**
 * Copies text to Windows clipboard via clip.exe, falling back safely if unavailable.
 */
export function copyToClipboard(text: string): { ok: boolean; error?: string } {
  if (process.platform === 'win32') {
    try {
      execFileSync('clip', [], { input: text, encoding: 'utf8' });
      return { ok: true };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Clipboard xatosi',
      };
    }
  }
  return { ok: false, error: 'Clipboard faqat Windows clip.exe orqali sozlangan.' };
}

export async function executeSlashCommand(
  name: SlashCommandName,
  args: string[],
  ctx: CommandContext,
): Promise<CommandResult> {
  switch (name) {
    case 'help': {
      ctx.onShowHelp();
      return {};
    }

    case 'quit':
    case 'exit': {
      ctx.onQuit();
      return { systemMessage: 'Dasturdan chiqilmoqda...' };
    }

    case 'clear': {
      ctx.onClearUi();
      return { systemMessage: 'Chat oynasi tozalandi (session tarixi SQLite’da saqlanib qoldi).' };
    }

    case 'new': {
      ctx.onNewSession();
      return {};
    }

    case 'resume': {
      const targetId = args[0];
      if (!targetId) {
        return { systemMessage: 'Foydalanish: /resume <session_id>. Mavjudlar uchun /sessions yozing.' };
      }
      ctx.onResumeSession(targetId);
      return {};
    }

    case 'sessions': {
      const list = ctx.repo.listSessions(10);
      if (list.length === 0) {
        return { systemMessage: 'Saqlangan sessiyalar topilmadi.' };
      }
      const lines = list.map((s) => {
        const active = s.id === ctx.sessionId ? ' (joriy)' : '';
        const sdk = s.sdkSessionId ? `sdk:${s.sdkSessionId.slice(0, 8)}` : 'yangi';
        return `- ${s.id}${active} | ${s.model} | ${sdk} | ${s.title}`;
      });
      return { systemMessage: `Oxirgi sessiyalar:\n${lines.join('\n')}` };
    }

    case 'model': {
      const target = args[0];
      if (!target) {
        const models = await ctx.agentClient.sessionController.getSupportedModels();
        const lines = models.map(
          (m) => `- ${m.id}${m.id === ctx.model ? ' (joriy)' : ''} — ${m.label}: ${m.description}`,
        );
        return {
          systemMessage: `Joriy model: ${ctx.model}\nMavjud modellar:\n${lines.join('\n')}\nO‘zgartirish uchun: /model <model_id>`,
        };
      }
      const known = DEFAULT_MODELS.find((m) => m.id === target);
      ctx.onChangeModel(target);
      return {
        systemMessage: known
          ? `Model o‘zgartirildi: ${known.label} (${known.id})`
          : `Model o‘zgartirildi: ${target}`,
      };
    }

    case 'cost': {
      const u = ctx.usage;
      return {
        systemMessage: [
          'Joriy sessiya usage/cost (SDK ma’lumotlari):',
          `- Input tokens: ${formatTokens(u.inputTokens)}`,
          `- Output tokens: ${formatTokens(u.outputTokens)}`,
          `- Cache read: ${formatTokens(u.cacheReadTokens)}`,
          `- Taxminiy xarajat: ${formatCostUsd(u.totalCostUsd)}`,
          `- Davomiyligi: ${formatDuration(u.durationMs)}`,
          'Eslatma: Rasmiy billing ma’lumotlari uchun https://platform.claude.com/settings/billing sahifasini tekshiring.',
        ].join('\n'),
      };
    }

    case 'pwd': {
      return { systemMessage: `Joriy working directory: ${ctx.cwd}` };
    }

    case 'cd': {
      const rawPath = args.join(' ');
      if (!rawPath) {
        return { systemMessage: `Joriy papka: ${ctx.cwd}\nFoydalanish: /cd <path>` };
      }
      const candidate = path.isAbsolute(rawPath) ? rawPath : path.resolve(ctx.cwd, rawPath);
      const check = validateDirectory(candidate);
      if (!check.ok) {
        return { systemMessage: `Xatolik: ${check.error}` };
      }
      ctx.onChangeCwd(check.resolved);
      return { systemMessage: `Working directory o‘zgartirildi: ${check.resolved}` };
    }

    case 'permissions': {
      if (args[0] === 'reset') {
        ctx.agentClient.permissions.resetSessionAllowances();
        return { systemMessage: 'Sessiya davomidagi barcha "Always allow" ruxsatlari bekor qilindi.' };
      }
      const allowed = ctx.agentClient.permissions.getSessionAllowedTools();
      return {
        systemMessage: [
          'Permission siyosati: default (xavfsiz rejim; bypassPermissions o‘chirilgan)',
          '- Read, Glob, Grep (project root ichida): avtomatik ruxsat',
          '- Write, Edit, Bash, PowerShell, root tashqarisi: foydalanuvchi tasdig‘i shart',
          `- Sessiyada "Always allow" berilgan toollar: ${allowed.length > 0 ? allowed.join(', ') : 'yo‘q'}`,
          'Bekor qilish uchun: /permissions reset',
        ].join('\n'),
      };
    }

    case 'stop': {
      const stopped = await ctx.agentClient.interrupt();
      return {
        systemMessage: stopped
          ? 'Faol agent jarayoni to‘xtatildi.'
          : 'Hozirda faol agent jarayoni ishlamayapti.',
      };
    }

    case 'compact': {
      return {
        systemMessage:
          'Claude Agent SDK avtomatik context compaction’ni boshqaradi; tashqi TUI’dan majburiy /compact komandasi SDK’da alohida method sifatida berilmagan. Yangi toza kontekst uchun /new buyrug‘idan foydalanishingiz mumkin.',
      };
    }

    case 'copy': {
      const lastAssistant = [...ctx.messages].reverse().find((m) => m.role === 'assistant');
      if (!lastAssistant) {
        return { systemMessage: 'Nusxalash uchun assistant javobi topilmadi.' };
      }
      const res = copyToClipboard(lastAssistant.content);
      if (res.ok) {
        return { systemMessage: 'Oxirgi assistant javobi clipboard’ga nusxalandi.' };
      }
      return {
        systemMessage: `Clipboard’ga yozib bo‘lmadi (${res.error ?? 'noma’lum xato'}). Matn:\n\n${lastAssistant.content}`,
      };
    }
  }
}
