import type { ChatMessage, NormalizedAgentEvent, PendingPermissionRequest } from '../../src/app/types.js';

export type SerializablePermission = Omit<PendingPermissionRequest, 'resolve'>;

export type PermissionModeId = 'default' | 'acceptEdits' | 'plan';

export interface ModelOption {
  id: string;
  label: string;
  description: string;
}

export interface SessionMeta {
  id: string;
  title: string;
  cwd: string;
  model: string;
  sdkSessionId: string | null;
  createdAt: number;
  updatedAt: number;
  messageCount: number;
}

export interface StoredSession extends SessionMeta {
  messages: ChatMessage[];
}

/** Host -> webview */
export type HostMessage =
  | {
      type: 'init';
      messages: ChatMessage[];
      title: string;
      model: string;
      models: ModelOption[];
      mode: PermissionModeId;
      cwd: string;
      hasKey: boolean;
      busy: boolean;
    }
  | { type: 'event'; event: Exclude<NormalizedAgentEvent, { type: 'permission_requested' }> }
  | { type: 'permission'; request: SerializablePermission }
  | { type: 'user_message'; message: ChatMessage }
  | { type: 'busy'; busy: boolean }
  | { type: 'reset' }
  | { type: 'title'; title: string }
  | { type: 'sessions'; sessions: SessionMeta[]; activeId: string | null; open?: boolean }
  | { type: 'session_loaded'; title: string; messages: ChatMessage[] }
  | { type: 'model_changed'; model: string; models: ModelOption[] }
  | { type: 'mode_changed'; mode: PermissionModeId }
  | { type: 'files'; query: string; files: string[] };

/** Webview -> host */
export type WebviewMessage =
  | { type: 'ready' }
  | { type: 'send'; text: string }
  | { type: 'stop' }
  | { type: 'newChat' }
  | { type: 'setApiKey' }
  | { type: 'permission'; id: string; behavior: 'allow' | 'deny'; always?: boolean }
  | { type: 'listSessions' }
  | { type: 'openSession'; id: string }
  | { type: 'deleteSession'; id: string }
  | { type: 'renameSession'; id: string; title: string }
  | { type: 'setModel'; model: string }
  | { type: 'setMode'; mode: PermissionModeId }
  | { type: 'searchFiles'; query: string }
  | { type: 'openLink'; url: string }
  | { type: 'openFile'; path: string }
  | { type: 'copy'; text: string };
