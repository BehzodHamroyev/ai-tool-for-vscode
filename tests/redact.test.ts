import { describe, expect, it } from 'vitest';
import { redactObject, redactSecrets } from '../src/utils/redact.js';

describe('redactSecrets', () => {
  it('redacts Anthropic API keys and Bearer tokens', () => {
    const input = 'Key is sk-ant-api03-abcdefghijklmnop123456 and Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9';
    const out = redactSecrets(input);
    expect(out).not.toContain('sk-ant-api03-abcdefghijklmnop123456');
    expect(out).not.toContain('eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9');
    expect(out).toContain('[REDACTED_ANTHROPIC_KEY]');
    expect(out).toContain('Bearer [REDACTED_TOKEN]');
  });

  it('redacts active process.env.ANTHROPIC_API_KEY value', () => {
    const prev = process.env['ANTHROPIC_API_KEY'];
    process.env['ANTHROPIC_API_KEY'] = 'custom-secret-test-key-987654';
    try {
      const out = redactSecrets('Leaked: custom-secret-test-key-987654');
      expect(out).toBe('Leaked: [REDACTED_ANTHROPIC_KEY]');
    } finally {
      if (prev === undefined) delete process.env['ANTHROPIC_API_KEY'];
      else process.env['ANTHROPIC_API_KEY'] = prev;
    }
  });

  it('redacts sensitive keys in objects recursively', () => {
    const obj = {
      apiKey: 'secret123',
      nested: {
        command: 'echo ANTHROPIC_API_KEY=sk-ant-1234567890',
      },
    };
    const out = redactObject(obj) as { apiKey: string; nested: { command: string } };
    expect(out.apiKey).toBe('[REDACTED]');
    expect(out.nested.command).not.toContain('sk-ant-1234567890');
  });
});
