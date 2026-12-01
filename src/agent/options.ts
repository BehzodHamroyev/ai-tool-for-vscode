import fs from 'node:fs';
import type { EffortLevel } from '../app/types.js';
import path from 'node:path';
import type { CanUseTool, HookCallbackMatcher, HookEvent, McpServerConfig, Options } from '@anthropic-ai/claude-agent-sdk';

/** Faqat xavfsiz rejimlar; bypassPermissions ataylab yo'q. */
export type SafePermissionMode = 'default' | 'acceptEdits' | 'plan';

export interface AgentRunConfig {
  permissionMode?: SafePermissionMode;
  cwd: string;
  model?: string;
  resumeSessionId?: string | null;
  /** Suhbatni shu xabar UUID'igacha qaytarib davom ettirish (rewind). */
  resumeSessionAt?: string | null;
  hooks?: Partial<Record<HookEvent, HookCallbackMatcher[]>>;
  /** Fikrlash chuqurligi; berilmasa model o'z sukut qiymatini ishlatadi. */
  effort?: EffortLevel;
  /** Fikrlash xulosasini oqimda ko'rsatish (thinking display: summarized). */
  showThinking?: boolean;
  /** Fast mode (faqat qo'llab-quvvatlaydigan modellarda; narxi yuqori). */
  fastMode?: boolean;
  /** Loyiha ildizidan tashqari, agent ishlay oladigan papkalar. */
  additionalDirectories?: string[];
  abortController: AbortController;
  canUseTool: CanUseTool;
  mcpServers?: Record<string, McpServerConfig>;
  apiKey?: string;
}

const PERSONA_PROMPT = [
  'Sening isming "HB AI". O‘zingni doim HB AI deb tanishtir.',
  'Foydalanuvchi salomlashsa (masalan "salom", "assalomu alaykum", "hi"), aynan shunday javob ber: "Salom, men HB AI man, qanday yordam beraman?"',
  'Foydalanuvchi qaysi tilda yozsa, shu tilda javob ber (asosan o‘zbek tilida).',
].join('\n');

/** Agent (va uning Bash tool'i) ga o'tmasligi kerak bo'lgan maxfiy o'zgaruvchilar nomi. */
const SECRET_ENV_RE = /(TOKEN|SECRET|PASSWORD|PASSWD|API[_-]?KEY|ACCESS[_-]?KEY|PRIVATE[_-]?KEY|CREDENTIAL|SESSION[_-]?KEY)/i;
const ENV_PASSTHROUGH = new Set(['ANTHROPIC_API_KEY']);

/**
 * Agent subprocess'i uchun muhit: VS Code/terminaldagi begona maxfiy o'zgaruvchilar
 * (GITHUB_TOKEN, AWS_*, NPM_TOKEN va h.k.) olib tashlanadi, telemetriya o'chiriladi.
 */
export function buildChildEnv(
  apiKey?: string,
  base: NodeJS.ProcessEnv = process.env,
): Record<string, string | undefined> {
  const env: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(base)) {
    if (SECRET_ENV_RE.test(k) && !ENV_PASSTHROUGH.has(k)) continue;
    env[k] = v;
  }
  if (apiKey) env['ANTHROPIC_API_KEY'] = apiKey;
  env['CLAUDE_AGENT_SDK_CLIENT_APP'] = 'hb-ai/1.0.0';
  env['DISABLE_TELEMETRY'] = '1';
  env['DISABLE_ERROR_REPORTING'] = '1';
  env['CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC'] = '1';
  return env;
}

/**
 * Discovers project `.mcp.json` entries without starting them automatically,
 * so the UI can display server names and sources before user approval.
 */
export function inspectProjectMcpConfig(cwd: string): Array<{ name: string; command?: string; source: string }> {
  const mcpPath = path.join(cwd, '.mcp.json');
  if (!fs.existsSync(mcpPath)) {
    return [];
  }
  try {
    const raw = fs.readFileSync(mcpPath, 'utf8');
    const parsed = JSON.parse(raw) as { mcpServers?: Record<string, { command?: string; url?: string }> };
    if (!parsed.mcpServers || typeof parsed.mcpServers !== 'object') {
      return [];
    }
    return Object.entries(parsed.mcpServers).map(([name, cfg]) => ({
      name,
      command: cfg.command ?? cfg.url ?? 'unknown',
      source: mcpPath,
    }));
  } catch {
    return [];
  }
}

/**
 * Builds safe Options for @anthropic-ai/claude-agent-sdk query().
 * Never enables bypassPermissions or dangerouslySkipPermissions.
 */
export function buildAgentOptions(config: AgentRunConfig): Options {
  const options: Options = {
    cwd: config.cwd,
    model: config.model,
    abortController: config.abortController,
    permissionMode: config.permissionMode ?? 'default',
    canUseTool: config.canUseTool,
    systemPrompt: {
      type: 'preset',
      preset: 'claude_code',
      append: PERSONA_PROMPT,
    },
    includePartialMessages: true,
    persistSession: true,
    settingSources: ['project', 'local'],
    env: buildChildEnv(config.apiKey),
  };

  if (config.resumeSessionId) {
    options.resume = config.resumeSessionId;
    if (config.resumeSessionAt) options.resumeSessionAt = config.resumeSessionAt;
  }

  if (config.hooks) {
    options.hooks = config.hooks;
  }

  if (config.effort) options.effort = config.effort;
  // Thinking o'chirilmaydi: yangi modellarda {type:'disabled'} 400 qaytaradi; faqat ko'rinishi boshqariladi.
  options.thinking = { type: 'adaptive', display: config.showThinking ? 'summarized' : 'omitted' };
  if (config.fastMode) options.settings = { fastMode: true };
  if (config.additionalDirectories?.length) options.additionalDirectories = config.additionalDirectories;

  if (config.mcpServers && Object.keys(config.mcpServers).length > 0) {
    options.mcpServers = config.mcpServers;
    options.mcpServersDelivery = 'initialize';
  }

  return options;
}
