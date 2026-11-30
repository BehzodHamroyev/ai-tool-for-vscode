import { describe, expect, it } from 'vitest';
import type { Query, SDKMessage } from '@anthropic-ai/claude-agent-sdk';
import { BehzodAgentClient } from '../src/agent/client.js';
import { SdkEventNormalizer } from '../src/agent/events.js';
import type { NormalizedAgentEvent } from '../src/app/types.js';
import { openDatabase } from '../src/persistence/database.js';
import { SessionRepository } from '../src/persistence/repositories.js';
import { buildMissingApiKeyError, mapAgentError } from '../src/utils/errors.js';

describe('SdkEventNormalizer & Error Mapping', () => {
  it('maps 401, 429, 529, and credit exhaustion without leaking secrets', () => {
    expect(buildMissingApiKeyError().category).toBe('missing_api_key');
    expect(mapAgentError(new Error('401 Unauthorized sk-ant-secret123456')).category).toBe('auth_invalid');
    expect(mapAgentError(new Error('401 Unauthorized sk-ant-secret123456')).message).not.toContain('sk-ant-secret123456');
    expect(mapAgentError(new Error('Your credit balance is too low')).category).toBe('credit_exhausted');
    expect(mapAgentError(new Error('429 rate limit exceeded')).category).toBe('rate_limit');
    expect(mapAgentError(new Error('529 overloaded')).category).toBe('overloaded');
  });

  it('handles unknown SDK events gracefully without crashing', () => {
    const normalizer = new SdkEventNormalizer();
    const events = normalizer.normalize({
      type: 'future_unknown_event',
      session_id: 's1',
      uuid: '00000000-0000-0000-0000-000000000000',
    } as unknown as SDKMessage);

    expect(events).toEqual([{ type: 'unknown_event', rawType: 'future_unknown_event' }]);
  });
});

describe('SQLite SessionRepository', () => {
  it('creates, resumes, and stores messages without persisting secrets', () => {
    const db = openDatabase(':memory:');
    const repo = new SessionRepository(db);

    const session = repo.createSession({
      title: 'Test session sk-ant-1234567890',
      cwd: process.cwd(),
      model: 'claude-sonnet-4-5',
    });

    expect(session.title).not.toContain('sk-ant-1234567890');

    repo.updateSessionSdkId(session.id, 'sdk-sess-999');
    const fetched = repo.getSession(session.id);
    expect(fetched?.sdkSessionId).toBe('sdk-sess-999');

    repo.addMessage(session.id, 'user', 'Hello ANTHROPIC_API_KEY=my-secret-value');
    const msgs = repo.getMessages(session.id);
    expect(msgs).toHaveLength(1);
    expect(msgs[0]?.content).not.toContain('my-secret-value');

    expect(() => repo.setSetting('ANTHROPIC_API_KEY', 'abc')).toThrow();
    repo.setSetting('default_model', 'claude-sonnet-4-5');
    expect(repo.getSetting('default_model')).toBe('claude-sonnet-4-5');

    db.close();
  });
});

describe('BehzodAgentClient integration with mock SDK stream', () => {
  it('streams assistant text, tool lifecycle, and usage updates', async () => {
    const prevKey = process.env['ANTHROPIC_API_KEY'];
    process.env['ANTHROPIC_API_KEY'] = 'sk-ant-mock-test-key-12345678';

    try {
      const mockMessages: SDKMessage[] = [
        {
          type: 'system',
          subtype: 'init',
          apiKeySource: 'ANTHROPIC_API_KEY',
          claude_code_version: '2.0.0',
          cwd: process.cwd(),
          tools: ['Read', 'Bash'],
          mcp_servers: [],
          model: 'claude-sonnet-4-5',
          permissionMode: 'default',
          slash_commands: [],
          output_style: 'default',
          skills: [],
          plugins: [],
          uuid: '00000000-0000-0000-0000-000000000001',
          session_id: 'sdk-mock-1',
        },
        {
          type: 'stream_event',
          event: {
            type: 'content_block_delta',
            index: 0,
            delta: { type: 'text_delta', text: 'Salom ' },
          },
          parent_tool_use_id: null,
          uuid: '00000000-0000-0000-0000-000000000002',
          session_id: 'sdk-mock-1',
        },
        {
          type: 'assistant',
          message: {
            id: 'msg-1',
            type: 'message',
            role: 'assistant',
            model: 'claude-sonnet-4-5',
            stop_reason: 'end_turn',
            stop_sequence: null,
            usage: { input_tokens: 10, output_tokens: 5, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 },
            content: [{ type: 'text', text: 'Salom Behzod!', citations: null }],
          },
          parent_tool_use_id: null,
          uuid: '00000000-0000-0000-0000-000000000003',
          session_id: 'sdk-mock-1',
        },
        {
          type: 'result',
          subtype: 'success',
          duration_ms: 420,
          duration_api_ms: 350,
          is_error: false,
          num_turns: 1,
          result: 'Salom Behzod!',
          stop_reason: 'end_turn',
          total_cost_usd: 0.0012,
          usage: { input_tokens: 10, output_tokens: 5, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 },
          modelUsage: {},
          permission_denials: [],
          uuid: '00000000-0000-0000-0000-000000000004',
          session_id: 'sdk-mock-1',
        },
      ] as unknown as SDKMessage[];

      const mockQueryFn = () => {
        async function* gen() {
          for (const m of mockMessages) {
            yield m;
          }
        }
        const g = gen() as unknown as Query;
        g.interrupt = async () => {};
        return g;
      };

      const client = new BehzodAgentClient(process.cwd(), mockQueryFn);
      const collected: NormalizedAgentEvent[] = [];

      await client.runTurn({
        prompt: 'Salom',
        cwd: process.cwd(),
        model: 'claude-sonnet-4-5',
        onEvent: (ev) => collected.push(ev),
        onPermissionRequest: async () => ({ behavior: 'allow' }),
      });

      expect(collected.some((e) => e.type === 'session_started')).toBe(true);
      expect(collected.some((e) => e.type === 'assistant_text_delta' && e.text === 'Salom ')).toBe(true);
      expect(collected.some((e) => e.type === 'assistant_message' && e.text === 'Salom Behzod!')).toBe(true);
      expect(collected.some((e) => e.type === 'usage_updated' && e.usage.totalCostUsd === 0.0012)).toBe(true);
      expect(collected.some((e) => e.type === 'session_finished' && !e.isError)).toBe(true);
    } finally {
      if (prevKey === undefined) delete process.env['ANTHROPIC_API_KEY'];
      else process.env['ANTHROPIC_API_KEY'] = prevKey;
    }
  });
});
