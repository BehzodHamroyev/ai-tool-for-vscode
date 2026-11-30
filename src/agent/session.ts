import type { Query } from '@anthropic-ai/claude-agent-sdk';
import { DEFAULT_MODELS, type AvailableModel } from '../app/types.js';

export class AgentSessionController {
  private activeQuery: Query | null = null;
  private activeAbortController: AbortController | null = null;
  private sdkSessionId: string | null = null;
  private cachedModels: AvailableModel[] | null = null;

  setActiveRun(q: Query, abortController: AbortController): void {
    this.activeQuery = q;
    this.activeAbortController = abortController;
  }

  clearActiveRun(): void {
    this.activeQuery = null;
    this.activeAbortController = null;
  }

  async refreshSupportedModels(): Promise<void> {
    if (!this.activeQuery || typeof this.activeQuery.supportedModels !== 'function') {
      return;
    }
    try {
      const models = await this.activeQuery.supportedModels();
      if (models.length > 0) {
        this.cachedModels = models.map((m) => ({
          id: m.value,
          label: m.displayName,
          description: m.description,
          resolvedModel: m.resolvedModel,
          efforts: m.supportsEffort === false ? [] : m.supportedEffortLevels,
          adaptiveThinking: m.supportsAdaptiveThinking,
          fastMode: m.supportsFastMode,
        }));
      }
    } catch {
      // Ignore if query has already closed
    }
  }

  /** SDK'dan olingan ro'yxat (hali so'rov bo'lmagan bo'lsa null). */
  getCachedModels(): AvailableModel[] | null {
    return this.cachedModels;
  }

  isRunning(): boolean {
    return this.activeQuery !== null;
  }

  getSdkSessionId(): string | null {
    return this.sdkSessionId;
  }

  setSdkSessionId(id: string | null): void {
    this.sdkSessionId = id;
  }

  async interrupt(): Promise<boolean> {
    const q = this.activeQuery;
    const ac = this.activeAbortController;
    if (!q && !ac) return false;

    try {
      if (q) {
        await q.interrupt();
      }
    } catch {
      // Fall back to AbortController
    }
    try {
      ac?.abort();
    } catch {
      // Ignore abort errors
    }
    return true;
  }

  async getSupportedModels(): Promise<AvailableModel[]> {
    if (this.activeQuery && typeof this.activeQuery.supportedModels === 'function') {
      await this.refreshSupportedModels();
    }
    if (this.cachedModels && this.cachedModels.length > 0) {
      return this.cachedModels;
    }
    return DEFAULT_MODELS;
  }
}
