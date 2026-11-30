import type {
  ChatMessage,
  ConnectionStatus,
  PendingPermissionRequest,
  SubagentActivityItem,
  ToolActivityItem,
  UsageInfo,
} from './types.js';

export interface AppState {
  status: ConnectionStatus;
  cwd: string;
  model: string;
  sessionId: string;
  sdkSessionId: string | null;
  messages: ChatMessage[];
  tools: ToolActivityItem[];
  subagents: SubagentActivityItem[];
  usage: UsageInfo;
  pendingPermission: PendingPermissionRequest | null;
  showHelp: boolean;
  inputHistory: string[];
}

export const INITIAL_USAGE: UsageInfo = {
  inputTokens: 0,
  outputTokens: 0,
  cacheReadTokens: 0,
  cacheCreationTokens: 0,
};

export function createInitialAppState(params: {
  cwd: string;
  model: string;
  sessionId: string;
  sdkSessionId?: string | null;
  messages?: ChatMessage[];
}): AppState {
  return {
    status: 'connected',
    cwd: params.cwd,
    model: params.model,
    sessionId: params.sessionId,
    sdkSessionId: params.sdkSessionId ?? null,
    messages: params.messages ?? [],
    tools: [],
    subagents: [],
    usage: { ...INITIAL_USAGE },
    pendingPermission: null,
    showHelp: false,
    inputHistory: [],
  };
}
