import type { SDKMessage } from '@anthropic-ai/claude-agent-sdk';
import type { NormalizedAgentEvent, UsageInfo } from '../app/types.js';
import { FileSnapshotTracker } from '../utils/diff.js';
import { mapAgentError } from '../utils/errors.js';
import { summarizeToolInput, truncateText } from '../utils/format.js';
import { redactSecrets } from '../utils/redact.js';

interface ToolTrackingEntry {
  toolName: string;
  filePath?: string;
}

/**
 * Stateful normalizer that translates raw @anthropic-ai/claude-agent-sdk messages
 * into clean internal UI events and tracks file snapshots for diff previews.
 */
export class SdkEventNormalizer {
  private trackedTools = new Map<string, ToolTrackingEntry>();
  private snapshotTracker: FileSnapshotTracker;

  constructor(snapshotTracker?: FileSnapshotTracker) {
    this.snapshotTracker = snapshotTracker ?? new FileSnapshotTracker();
  }

  reset(): void {
    this.trackedTools.clear();
    this.snapshotTracker.clear();
  }

  normalize(msg: SDKMessage): NormalizedAgentEvent[] {
    const events: NormalizedAgentEvent[] = [];

    switch (msg.type) {
      case 'system': {
        if (msg.subtype === 'init') {
          events.push({
            type: 'session_started',
            sdkSessionId: msg.session_id,
            model: msg.model,
            cwd: msg.cwd,
            tools: msg.tools,
            mcpServers: msg.mcp_servers.map((s) => ({ name: s.name, status: s.status })),
          });
          return events;
        }
        if (msg.subtype === 'task_started') {
          events.push({
            type: 'subagent_started',
            taskId: msg.task_id,
            description: redactSecrets(msg.description),
            subagentType: msg.subagent_type,
          });
          return events;
        }
        if (msg.subtype === 'task_notification') {
          events.push({
            type: 'subagent_finished',
            taskId: msg.task_id,
            status: msg.status,
            summary: msg.summary ? redactSecrets(msg.summary) : undefined,
          });
          return events;
        }
        events.push({ type: 'unknown_event', rawType: `system:${msg.subtype}` });
        return events;
      }

      case 'stream_event': {
        const ev = msg.event;
        if (ev.type === 'content_block_delta' && ev.delta.type === 'thinking_delta') {
          if (ev.delta.thinking) events.push({ type: 'thinking_delta', text: redactSecrets(ev.delta.thinking) });
        } else if (ev.type === 'content_block_delta' && ev.delta.type === 'text_delta') {
          events.push({
            type: 'assistant_text_delta',
            text: redactSecrets(ev.delta.text),
          });
        } else if (ev.type === 'content_block_start' && ev.content_block.type === 'tool_use') {
          const toolName = ev.content_block.name;
          const toolUseId = ev.content_block.id;
          this.trackedTools.set(toolUseId, { toolName });
          events.push({
            type: 'tool_started',
            toolUseId,
            toolName,
            summary: toolName,
            subagentId: msg.parent_tool_use_id ?? undefined,
          });
        }
        return events;
      }

      case 'assistant': {
        if (msg.error) {
          const friendly = mapAgentError(msg.error, msg.error);
          events.push({
            type: 'agent_error',
            title: friendly.title,
            message: friendly.message,
            guidance: friendly.guidance,
          });
        }

        const textParts: string[] = [];
        for (const block of msg.message.content) {
          if (block.type === 'text') {
            textParts.push(redactSecrets(block.text));
          } else if (block.type === 'tool_use') {
            const input = (block.input ?? {}) as Record<string, unknown>;
            const filePath = extractFilePath(input);
            const isFileMutating =
              block.name === 'Edit' || block.name === 'Write' || block.name === 'NotebookEdit';

            if (isFileMutating && filePath) {
              this.snapshotTracker.captureBefore(filePath);
            }

            const existing = this.trackedTools.get(block.id);
            this.trackedTools.set(block.id, {
              toolName: block.name,
              filePath: filePath ?? existing?.filePath,
            });

            if (!existing) {
              events.push({
                type: 'tool_started',
                toolUseId: block.id,
                toolName: block.name,
                summary: summarizeToolInput(block.name, input),
                filePath,
                subagentId: msg.parent_tool_use_id ?? undefined,
              });
            }

            events.push({
              type: 'tool_input',
              toolUseId: block.id,
              toolName: block.name,
              input,
            });
          }
        }

        if (textParts.length > 0 && !msg.parent_tool_use_id) {
          events.push({
            type: 'assistant_message',
            text: textParts.join(''),
            uuid: msg.uuid,
          });
        }
        return events;
      }

      case 'user': {
        const content = msg.message?.content;
        if (Array.isArray(content)) {
          for (const block of content) {
            if (
              typeof block === 'object' &&
              block !== null &&
              'type' in block &&
              block.type === 'tool_result' &&
              'tool_use_id' in block
            ) {
              const toolUseId = String(block.tool_use_id);
              const tracked = this.trackedTools.get(toolUseId);
              const toolName = tracked?.toolName ?? 'Tool';
              const isError = 'is_error' in block && Boolean(block.is_error);
              const rawContent = 'content' in block ? extractToolResultText(block.content) : '';
              const summary = truncateText(rawContent, 180);

              if (isError) {
                events.push({
                  type: 'tool_failed',
                  toolUseId,
                  toolName,
                  errorSummary: summary || 'Tool execution failed',
                });
              } else {
                const diff = tracked?.filePath
                  ? this.snapshotTracker.computeAfter(tracked.filePath)
                  : undefined;
                events.push({
                  type: 'tool_completed',
                  toolUseId,
                  toolName,
                  outputSummary: summary || undefined,
                  diff,
                });
              }
            }
          }
        }
        return events;
      }

      case 'result': {
        const usage = extractUsageInfo(msg);
        events.push({ type: 'usage_updated', usage });

        if (msg.is_error) {
          const errText =
            msg.subtype === 'success'
              ? msg.result
              : msg.errors.join('; ') || `Agent stopped (${msg.subtype})`;
          const apiStatus = msg.subtype === 'success' ? msg.api_error_status : undefined;
          const friendly = mapAgentError(errText, undefined, apiStatus);
          events.push({
            type: 'agent_error',
            title: friendly.title,
            message: friendly.message,
            guidance: friendly.guidance,
          });
        }

        events.push({
          type: 'session_finished',
          sdkSessionId: msg.session_id,
          resultText: msg.subtype === 'success' ? redactSecrets(msg.result) : undefined,
          isError: msg.is_error,
        });
        return events;
      }

      default: {
        events.push({ type: 'unknown_event', rawType: msg.type });
        return events;
      }
    }
  }
}

function extractFilePath(input: Record<string, unknown>): string | undefined {
  const p = input['file_path'] ?? input['path'] ?? input['notebook_path'];
  return typeof p === 'string' && p.length > 0 ? p : undefined;
}

function extractToolResultText(content: unknown): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((item) => {
        if (typeof item === 'string') return item;
        if (typeof item === 'object' && item !== null && 'text' in item) {
          return String((item as { text: unknown }).text);
        }
        return '';
      })
      .filter(Boolean)
      .join('\n');
  }
  return '';
}

function extractUsageInfo(msg: Extract<SDKMessage, { type: 'result' }>): UsageInfo {
  const modelEntries = Object.values(msg.modelUsage ?? {});
  if (modelEntries.length > 0) {
    let inputTokens = 0;
    let outputTokens = 0;
    let cacheReadTokens = 0;
    let cacheCreationTokens = 0;
    for (const m of modelEntries) {
      inputTokens += m.inputTokens ?? 0;
      outputTokens += m.outputTokens ?? 0;
      cacheReadTokens += m.cacheReadInputTokens ?? 0;
      cacheCreationTokens += m.cacheCreationInputTokens ?? 0;
    }
    return {
      inputTokens,
      outputTokens,
      cacheReadTokens,
      cacheCreationTokens,
      totalCostUsd: typeof msg.total_cost_usd === 'number' ? msg.total_cost_usd : undefined,
      durationMs: msg.duration_ms,
      numTurns: msg.num_turns,
    };
  }

  return {
    inputTokens: msg.usage?.input_tokens ?? 0,
    outputTokens: msg.usage?.output_tokens ?? 0,
    cacheReadTokens: msg.usage?.cache_read_input_tokens ?? 0,
    cacheCreationTokens: msg.usage?.cache_creation_input_tokens ?? 0,
    totalCostUsd: typeof msg.total_cost_usd === 'number' ? msg.total_cost_usd : undefined,
    durationMs: msg.duration_ms,
    numTurns: msg.num_turns,
  };
}
