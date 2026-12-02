import type { ChatMessage, EffortLevel, NormalizedAgentEvent, PendingPermissionRequest, PermissionScope } from '../../src/app/types.js';
import type { AutoApprove } from '../../src/agent/permissions.js';
import type { RuleKind, RuleSet } from '../../src/agent/rules.js';

export type SerializablePermission = Omit<PendingPermissionRequest, 'resolve' | 'rawInput'> & {
  /** Editor diff oynasida ko'rsatish mumkinmi (Edit/Write). */
  diffAvailable?: boolean;
};

export type PermissionModeId = 'default' | 'acceptEdits' | 'plan' | 'allowAll';
export type RuleScope = 'session' | 'project' | 'user';
export type PermissionProfile = 'careful' | 'balanced' | 'free';

export interface ModelOption {
  id: string;
  label: string;
  description: string;
  resolvedModel?: string;
  efforts?: EffortLevel[];
  fastMode?: boolean;
}

/** `auto` — model o'z sukut qiymatini ishlatadi. */
export type EffortChoice = 'auto' | EffortLevel;

/** Model chip'i uchun holat: model, effort, fast mode, fikrlashni ko'rsatish. */
export interface ModelState {
  model: string;
  models: ModelOption[];
  effort: EffortChoice;
  fastMode: boolean;
  showThinking: boolean;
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
  /** Rewind'dan keyin: keyingi turn SDK suhbatini shu UUID'gacha qisqartirib davom ettiradi. */
  resumeAt?: string | null;
}

/** Composer'ga biriktirilgan rasm (base64, data: prefiksisiz). */
export interface ImageAttachment {
  name: string;
  mediaType: string;
  data: string;
}

export interface PermissionsState {
  autoApprove: AutoApprove;
  session: RuleSet;
  project: RuleSet;
  user: RuleSet;
  /** Shu suhbatda "hammasiga ruxsat" bosilgan. */
  sessionAllowAll: boolean;
  /** Doimiy "Hammasiga ruxsat" rejimi. */
  allowAllMode: boolean;
  projectDirectories: string[];
  userDirectories: string[];
  error?: string;
}

export type HostCommand =
  | 'checkUpdates'
  | 'installVersion'
  | 'openReleases'
  | 'uninstall'
  | 'clearData'
  | 'onboarding'
  | 'menu'
  | 'setApiKey'
  | 'openSettings'
  | 'schedules';

/** Host -> webview */
export type HostMessage =
  | {
      type: 'init';
      messages: ChatMessage[];
      title: string;
      model: string;
      models: ModelOption[];
      modelState: ModelState;
      mode: PermissionModeId;
      cwd: string;
      hasKey: boolean;
      busy: boolean;
      onboarded: boolean;
      includeContext: boolean;
      version: string;
    }
  | { type: 'event'; event: Exclude<NormalizedAgentEvent, { type: 'permission_requested' }> }
  | { type: 'permission'; request: SerializablePermission }
  | { type: 'permission_resolved'; id: string; behavior: 'allow' | 'deny'; note?: string }
  | { type: 'user_message'; message: ChatMessage }
  | { type: 'busy'; busy: boolean }
  | { type: 'reset' }
  | { type: 'title'; title: string }
  | { type: 'sessions'; sessions: SessionMeta[]; activeId: string | null; open?: boolean }
  | { type: 'session_loaded'; title: string; messages: ChatMessage[] }
  | { type: 'model_changed'; model: string; models: ModelOption[]; modelState: ModelState }
  | { type: 'mode_changed'; mode: PermissionModeId }
  | { type: 'files'; query: string; files: string[] }
  | { type: 'permissions_state'; state: PermissionsState; open?: boolean }
  | { type: 'editor_context'; label: string | null }
  | { type: 'attachments'; images: ImageAttachment[] }
  | { type: 'insert_text'; text: string }
  | { type: 'set_input'; text: string }
  | { type: 'onboarding'; hasKey: boolean }
  | { type: 'key_status'; hasKey: boolean }
  | { type: 'notice'; text: string };

/** Webview -> host */
export type WebviewMessage =
  | { type: 'ready' }
  | { type: 'send'; text: string; images?: ImageAttachment[]; includeContext?: boolean }
  | { type: 'stop' }
  | { type: 'newChat' }
  | { type: 'setApiKey' }
  | {
      type: 'permission';
      id: string;
      behavior: 'allow' | 'deny';
      scope?: PermissionScope;
      rule?: string;
      /** Shu papkani loyihaga qo'shib, keyin ruxsat berish. */
      addDir?: string;
      /** Qoidani doimiy saqlash (loyiha yoki global). */
      persist?: 'project' | 'user';
      /** Eski moslik. */
      always?: boolean;
    }
  | { type: 'listSessions' }
  | { type: 'openSession'; id: string }
  | { type: 'deleteSession'; id: string }
  | { type: 'renameSession'; id: string; title: string }
  | { type: 'setModel'; model: string }
  | { type: 'setEffort'; effort: EffortChoice }
  | { type: 'setFastMode'; value: boolean }
  | { type: 'setShowThinking'; value: boolean }
  | { type: 'setMode'; mode: PermissionModeId }
  | { type: 'addDirectory'; scope: 'project' | 'user'; dir: string }
  | { type: 'removeDirectory'; scope: 'project' | 'user'; dir: string }
  | { type: 'pickDirectory' }
  | { type: 'setSessionAllowAll'; value: boolean }
  | { type: 'searchFiles'; query: string }
  | { type: 'openLink'; url: string }
  | { type: 'openFile'; path: string }
  | { type: 'copy'; text: string }
  | { type: 'openDiff'; id: string }
  | { type: 'openToolDiff'; toolUseId: string }
  | { type: 'rewind'; messageId: string }
  | { type: 'getPermissions'; open?: boolean }
  | { type: 'setAutoApprove'; value: AutoApprove }
  | { type: 'addRule'; scope: RuleScope; kind: RuleKind; rule: string }
  | { type: 'removeRule'; scope: RuleScope; kind: RuleKind; rule: string }
  | { type: 'pickAttachments' }
  | { type: 'dropUris'; uris: string[] }
  | { type: 'setIncludeContext'; value: boolean }
  | { type: 'onboardingDone'; profile: PermissionProfile; checkUpdates: boolean; includeContext: boolean }
  | { type: 'hostCommand'; command: HostCommand };
