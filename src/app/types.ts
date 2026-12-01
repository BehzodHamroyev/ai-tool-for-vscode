import { z } from 'zod';

/**
 * Validated runtime environment configuration.
 * API key is checked for presence only and never stored in logs or SQLite.
 */
export const EnvSchema = z.object({
  ANTHROPIC_API_KEY: z.string().min(1, 'ANTHROPIC_API_KEY is required'),
});

export type ConnectionStatus = 'connected' | 'running' | 'waiting_permission' | 'error' | 'disconnected';

export type ChatRole = 'user' | 'assistant' | 'system';

export interface ChatMessage {
  id: string;
  role: ChatRole;
  content: string;
  createdAt: number;
  streaming?: boolean;
  /** Xabarga qo'shilgan kontekst yorliqlari (ochiq fayl, rasm nomlari) — faqat ko'rsatish uchun. */
  context?: string[];
}

export type ToolStatus = 'running' | 'completed' | 'failed' | 'denied';

export interface DiffPreview {
  filePath: string;
  hunks: string[];
  addedLines: number;
  removedLines: number;
}

export interface ToolActivityItem {
  id: string;
  toolName: string;
  summary: string;
  status: ToolStatus;
  startedAt: number;
  finishedAt?: number;
  outputSummary?: string;
  filePath?: string;
  diff?: DiffPreview;
  subagentId?: string;
}

export interface SubagentActivityItem {
  taskId: string;
  description: string;
  subagentType?: string;
  status: 'running' | 'completed' | 'failed' | 'stopped';
  startedAt: number;
  finishedAt?: number;
  summary?: string;
}

export interface UsageInfo {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheCreationTokens: number;
  totalCostUsd?: number;
  durationMs?: number;
  numTurns?: number;
}

export interface PendingPermissionRequest {
  id: string;
  toolName: string;
  summary: string;
  title?: string;
  blockedPath?: string;
  decisionReason?: string;
  outsideRoot: boolean;
  highRiskCommand: boolean;
  highRiskReason?: string;
  inputPreview: string;
  /** Kartada taklif qilinadigan qoida, masalan `Bash(npm test:*)`. */
  suggestedRule?: string;
  /** Butun tool qoidasi (`Bash`, `Edit`...). */
  wholeToolRule?: string;
  /** "Doim ruxsat" variantlari ko'rsatiladimi (xavfli/tashqi amallar uchun yo'q). */
  canAlwaysAllow?: boolean;
  /** Loyihadan tashqaridagi yo'l uchun qo'shishni taklif qilinadigan papka. */
  suggestedDirectory?: string;
  /** "Hammasiga ruxsat" tugmasi ko'rsatiladimi (xavfli buyruqlar uchun yo'q). */
  canAllowAll?: boolean;
  /** Asl tool kirishi (diff ko'rsatish uchun; UI'ga yuborilmaydi). */
  rawInput?: Record<string, unknown>;
  resolve: (decision: PermissionDecision) => void;
}

/**
 * - once: faqat shu safar
 * - session-rule: shu suhbat davomida `rule` (yoki taklif qilingan qoida)
 * - session-tool: shu suhbat davomida butun tool
 * `alwaysAllowTool` — eski (terminal UI) moslik: session-tool bilan bir xil.
 */
export type PermissionScope = 'once' | 'session-rule' | 'session-tool' | 'session-all';

export type PermissionDecision =
  | { behavior: 'allow'; scope?: PermissionScope; rule?: string; alwaysAllowTool?: boolean }
  | { behavior: 'deny'; message: string };

/**
 * Normalized internal UI events produced from @anthropic-ai/claude-agent-sdk messages.
 */
export type NormalizedAgentEvent =
  | { type: 'session_started'; sdkSessionId: string; model: string; cwd: string; tools: string[]; mcpServers: Array<{ name: string; status: string }> }
  | { type: 'assistant_text_delta'; text: string }
  | { type: 'thinking_delta'; text: string }
  | { type: 'assistant_message'; text: string; uuid: string }
  | { type: 'tool_started'; toolUseId: string; toolName: string; summary: string; filePath?: string; subagentId?: string }
  | { type: 'tool_input'; toolUseId: string; toolName: string; input: Record<string, unknown> }
  | { type: 'tool_completed'; toolUseId: string; toolName: string; outputSummary?: string; diff?: DiffPreview }
  | { type: 'tool_failed'; toolUseId: string; toolName: string; errorSummary: string }
  | { type: 'permission_requested'; request: PendingPermissionRequest }
  | { type: 'subagent_started'; taskId: string; description: string; subagentType?: string }
  | { type: 'subagent_finished'; taskId: string; status: 'completed' | 'failed' | 'stopped'; summary?: string }
  | { type: 'usage_updated'; usage: UsageInfo }
  | { type: 'session_finished'; sdkSessionId: string; resultText?: string; isError: boolean }
  | { type: 'agent_error'; title: string; message: string; guidance: string[] }
  | { type: 'unknown_event'; rawType: string };

export interface SessionRecord {
  id: string;
  title: string;
  cwd: string;
  model: string;
  sdkSessionId: string | null;
  createdAt: number;
  updatedAt: number;
}

export type EffortLevel = 'low' | 'medium' | 'high' | 'xhigh' | 'max';
export const EFFORT_LEVELS: EffortLevel[] = ['low', 'medium', 'high', 'xhigh', 'max'];

export interface AvailableModel {
  id: string;
  label: string;
  description: string;
  /** Alias qaysi aniq model ID'ga ishora qiladi (masalan sonnet → claude-sonnet-5-5). */
  resolvedModel?: string;
  /** Model qo'llab-quvvatlaydigan effort darajalari (bo'sh/yo'q — effort sozlanmaydi). */
  efforts?: EffortLevel[];
  adaptiveThinking?: boolean;
  fastMode?: boolean;
}

/**
 * Birinchi so'rovdan oldin ko'rsatiladigan zaxira ro'yxat. Birinchi suhbatdan keyin
 * SDK'ning `supportedModels()` javobi (aniq effort darajalari bilan) ishlatiladi.
 */
export const DEFAULT_MODELS: AvailableModel[] = [
  { id: 'opus', label: 'Opus', description: 'Eng kuchli: murakkab arxitektura va chuqur tahlil', efforts: [...EFFORT_LEVELS], adaptiveThinking: true },
  { id: 'sonnet', label: 'Sonnet', description: 'Tez va kuchli: kundalik coding ishlari', efforts: [...EFFORT_LEVELS], adaptiveThinking: true },
  { id: 'haiku', label: 'Haiku', description: 'Eng tez va tejamkor', efforts: [...EFFORT_LEVELS], adaptiveThinking: true },
];
