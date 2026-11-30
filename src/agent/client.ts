import { query, type McpServerConfig, type SDKMessage } from '@anthropic-ai/claude-agent-sdk';
import type { NormalizedAgentEvent, PendingPermissionRequest, PermissionDecision } from '../app/types.js';
import { mapAgentError } from '../utils/errors.js';
import { SdkEventNormalizer } from './events.js';
import { buildAgentOptions, type SafePermissionMode } from './options.js';
import { PermissionManager } from './permissions.js';
import { AgentSessionController } from './session.js';

export type QueryFactory = typeof query;

export interface RunTurnParams {
  prompt: string;
  cwd: string;
  model: string;
  permissionMode?: SafePermissionMode;
  resumeSdkSessionId?: string | null;
  mcpServers?: Record<string, McpServerConfig>;
  /** Overrides process.env.ANTHROPIC_API_KEY (used by the VS Code extension's SecretStorage). */
  apiKey?: string;
  onEvent: (event: NormalizedAgentEvent) => void;
  onPermissionRequest: (req: PendingPermissionRequest) => Promise<PermissionDecision>;
}

/**
 * Executes agent turns via @anthropic-ai/claude-agent-sdk query() in-process.
 * Never spawns the interactive `claude` CLI directly.
 */
export class BehzodAgentClient {
  private readonly queryFn: QueryFactory;
  readonly permissions: PermissionManager;
  readonly sessionController: AgentSessionController;
  private readonly normalizer: SdkEventNormalizer;

  constructor(cwd: string, queryFn: QueryFactory = query) {
    this.queryFn = queryFn;
    this.permissions = new PermissionManager(cwd);
    this.sessionController = new AgentSessionController();
    this.normalizer = new SdkEventNormalizer();
  }

  setProjectRoot(cwd: string): void {
    this.permissions.setProjectRoot(cwd);
  }

  async interrupt(): Promise<boolean> {
    return this.sessionController.interrupt();
  }

  async runTurn(params: RunTurnParams): Promise<void> {
    const apiKey = params.apiKey ?? process.env['ANTHROPIC_API_KEY'];
    if (!apiKey) {
      params.onEvent({
        type: 'agent_error',
        title: 'ANTHROPIC_API_KEY topilmadi',
        message: 'Process environment ichida ANTHROPIC_API_KEY mavjud emas.',
        guidance: ['Windows User Environment’da ANTHROPIC_API_KEY ni sozlang.'],
      });
      return;
    }

    const abortController = new AbortController();
    const canUseTool = this.permissions.createCanUseToolHandler(params.onPermissionRequest);
    const options = buildAgentOptions({
      cwd: params.cwd,
      model: params.model,
      permissionMode: params.permissionMode,
      resumeSessionId: params.resumeSdkSessionId,
      abortController,
      canUseTool,
      mcpServers: params.mcpServers,
      apiKey,
    });

    this.normalizer.reset();

    const q = this.queryFn({
      prompt: params.prompt,
      options,
    });

    this.sessionController.setActiveRun(q, abortController);

    try {
      for await (const rawMessage of q as AsyncIterable<SDKMessage>) {
        if ('session_id' in rawMessage && typeof rawMessage.session_id === 'string') {
          this.sessionController.setSdkSessionId(rawMessage.session_id);
        }

        const normalized = this.normalizer.normalize(rawMessage);
        for (const ev of normalized) {
          if (ev.type === 'session_started') {
            void this.sessionController.refreshSupportedModels();
          }
          params.onEvent(ev);
        }
      }
    } catch (err) {
      if (abortController.signal.aborted) {
        params.onEvent({
          type: 'session_finished',
          sdkSessionId: this.sessionController.getSdkSessionId() ?? '',
          isError: false,
        });
        return;
      }
      const friendly = mapAgentError(err);
      params.onEvent({
        type: 'agent_error',
        title: friendly.title,
        message: friendly.message,
        guidance: friendly.guidance,
      });
    } finally {
      this.sessionController.clearActiveRun();
    }
  }
}
