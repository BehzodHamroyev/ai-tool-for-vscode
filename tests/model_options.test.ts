import { describe, expect, it } from 'vitest';
import type { Query, SDKMessage } from '@anthropic-ai/claude-agent-sdk';
import { SdkEventNormalizer } from '../src/agent/events.js';
import { buildAgentOptions } from '../src/agent/options.js';
import { AgentSessionController } from '../src/agent/session.js';

const base = { cwd: '.', abortController: new AbortController(), canUseTool: async () => ({ behavior: 'deny' as const, message: 'x' }) };

describe('buildAgentOptions: effort / thinking / fast mode', () => {
  it('effort berilsa yuboriladi, berilmasa model sukut qiymati', () => {
    expect(buildAgentOptions({ ...base, effort: 'xhigh' }).effort).toBe('xhigh');
    expect(buildAgentOptions({ ...base }).effort).toBeUndefined();
  });

  it('thinking hech qachon disabled emas; faqat ko‘rinishi boshqariladi', () => {
    expect(buildAgentOptions({ ...base, showThinking: true }).thinking).toEqual({ type: 'adaptive', display: 'summarized' });
    expect(buildAgentOptions({ ...base, showThinking: false }).thinking).toEqual({ type: 'adaptive', display: 'omitted' });
  });

  it('fast mode faqat yoqilganda settings orqali', () => {
    expect(buildAgentOptions({ ...base, fastMode: true }).settings).toEqual({ fastMode: true });
    expect(buildAgentOptions({ ...base }).settings).toBeUndefined();
  });
});

describe('thinking_delta', () => {
  it('stream_event thinking_delta → thinking_delta hodisasi (redaksiya bilan)', () => {
    const n = new SdkEventNormalizer();
    const msg = {
      type: 'stream_event',
      event: { type: 'content_block_delta', index: 0, delta: { type: 'thinking_delta', thinking: 'kalit sk-ant-api03-abcdefghijklmnop123456 haqida' } },
      parent_tool_use_id: null,
      uuid: 'u',
      session_id: 's',
    } as unknown as SDKMessage;
    const evs = n.normalize(msg);
    expect(evs[0]?.type).toBe('thinking_delta');
    expect(JSON.stringify(evs)).not.toContain('abcdefghijklmnop123456');
  });
});

describe('supportedModels → effort darajalari', () => {
  it('SDK ModelInfo maydonlari saqlanadi', async () => {
    const c = new AgentSessionController();
    const fakeQuery = {
      supportedModels: async () => [
        { value: 'opus', displayName: 'Opus', description: 'd', resolvedModel: 'claude-opus-5-5', supportsEffort: true, supportedEffortLevels: ['low', 'medium', 'high', 'xhigh', 'max'], supportsFastMode: true },
        { value: 'old', displayName: 'Old', description: 'd', supportsEffort: false },
      ],
    } as unknown as Query;
    c.setActiveRun(fakeQuery, new AbortController());
    await c.refreshSupportedModels();
    const m = c.getCachedModels()!;
    expect(m[0]).toMatchObject({ id: 'opus', resolvedModel: 'claude-opus-5-5', efforts: ['low', 'medium', 'high', 'xhigh', 'max'], fastMode: true });
    expect(m[1]?.efforts).toEqual([]);
  });
});
