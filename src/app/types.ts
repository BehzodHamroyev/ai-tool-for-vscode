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
  resolve: (decision: PermissionDecision) => void;
}

export type PermissionDecision =
  | { behavior: 'allow'; alwaysAllowTool?: boolean }
  | { behavior: 'deny'; message: string };

/**
 * Normalized internal UI events produced from @anthropic-ai/claude-agent-sdk messages.
 */
export type NormalizedAgentEvent =
  | { type: 'session_started'; sdkSessionId: string; model: string; cwd: string; tools: string[]; mcpServers: Array<{ name: string; status: string }> }
  | { type: 'assistant_text_delta'; text: string }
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

export interface AvailableModel {
  id: string;
  label: string;
  description: string;
}

export const DEFAULT_MODELS: AvailableModel[] = [
  { id: 'sonnet', label: 'Claude Sonnet (Default)', description: 'Tez va muvozanatli coding modeli' },
  { id: 'opus', label: 'Claude Opus', description: 'Murakkab arxitektura va chuqur tahlil' },
  { id: 'haiku', label: 'Claude Haiku', description: 'Eng tez va tejamkor model' },
];
