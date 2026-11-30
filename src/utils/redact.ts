/**
 * Secret redaction utilities to ensure API keys, tokens, and credentials
 * never appear in UI output, logs, or SQLite persistence.
 */

const SECRET_PATTERNS: Array<{ pattern: RegExp; replacement: string }> = [
  // Anthropic API keys
  { pattern: /sk-ant-[a-zA-Z0-9_-]{8,}/g, replacement: '[REDACTED_ANTHROPIC_KEY]' },
  // Generic sk- keys (OpenAI, etc.)
  { pattern: /\bsk-[a-zA-Z0-9_-]{16,}\b/g, replacement: '[REDACTED_API_KEY]' },
  // Bearer tokens
  { pattern: /\bBearer\s+[a-zA-Z0-9._~+/=-]{12,}/gi, replacement: 'Bearer [REDACTED_TOKEN]' },
  // Key-value assignments for common secret env vars
  {
    pattern:
      /\b(ANTHROPIC_API_KEY|API_KEY|SECRET_KEY|ACCESS_TOKEN|AUTH_TOKEN|PASSWORD|PASSWD|PRIVATE_KEY)\s*[:=]\s*(['"]?)[^\s'"]{4,}\2/gi,
    replacement: '$1=[REDACTED]',
  },
  // GitHub / NPM / AWS tokens
  { pattern: /\b(ghp|gho|ghu|ghs|ghr)_[a-zA-Z0-9]{20,}\b/g, replacement: '[REDACTED_GITHUB_TOKEN]' },
  { pattern: /\bnpm_[a-zA-Z0-9]{20,}\b/g, replacement: '[REDACTED_NPM_TOKEN]' },
  { pattern: /\bAKIA[0-9A-Z]{16}\b/g, replacement: '[REDACTED_AWS_KEY]' },
];

/**
 * Redacts known secret patterns and the active ANTHROPIC_API_KEY from any string.
 */
export function redactSecrets(input: string): string {
  if (!input) return input;
  let output = input;

  const activeKey = process.env['ANTHROPIC_API_KEY'];
  if (activeKey && activeKey.length >= 8) {
    output = output.split(activeKey).join('[REDACTED_ANTHROPIC_KEY]');
  }

  for (const { pattern, replacement } of SECRET_PATTERNS) {
    output = output.replace(pattern, replacement);
  }

  return output;
}

/**
 * Recursively redacts secret strings inside an unknown object or array for safe logging/display.
 */
export function redactObject(value: unknown, depth = 0): unknown {
  if (depth > 6) return '[MAX_DEPTH]';
  if (typeof value === 'string') {
    return redactSecrets(value);
  }
  if (Array.isArray(value)) {
    return value.map((item) => redactObject(item, depth + 1));
  }
  if (value !== null && typeof value === 'object') {
    const result: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (/^(api_?key|token|secret|password|authorization|credential)/i.test(k)) {
        result[k] = '[REDACTED]';
      } else {
        result[k] = redactObject(v, depth + 1);
      }
    }
    return result;
  }
  return value;
}
