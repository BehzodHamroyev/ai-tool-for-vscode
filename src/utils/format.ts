import { redactSecrets } from './redact.js';

/**
 * Truncates long strings safely while keeping head context.
 */
export function truncateText(text: string, maxLength = 300): string {
  const clean = redactSecrets(text);
  if (clean.length <= maxLength) return clean;
  return `${clean.slice(0, Math.max(0, maxLength - 3))}...`;
}

/**
 * Summarizes a tool's input parameters into a short single-line string for ActivityPanel.
 */
export function summarizeToolInput(toolName: string, input: Record<string, unknown>): string {
  const filePath = input['file_path'] ?? input['path'] ?? input['notebook_path'];
  if (typeof filePath === 'string' && filePath.length > 0) {
    return truncateText(filePath, 90);
  }
  if (typeof input['command'] === 'string') {
    return truncateText(input['command'], 90);
  }
  if (typeof input['pattern'] === 'string') {
    const scope = typeof input['path'] === 'string' ? ` in ${input['path']}` : '';
    return truncateText(`"${input['pattern']}"${scope}`, 90);
  }
  if (typeof input['query'] === 'string') {
    return truncateText(`"${input['query']}"`, 90);
  }
  if (typeof input['url'] === 'string') {
    return truncateText(input['url'], 90);
  }
  if (typeof input['description'] === 'string') {
    return truncateText(input['description'], 90);
  }
  const keys = Object.keys(input);
  if (keys.length === 0) return toolName;
  return truncateText(`${keys.join(', ')}`, 70);
}

/**
 * Formats USD cost only when a valid finite number is returned by the SDK.
 */
export function formatCostUsd(costUsd: number | undefined): string {
  if (typeof costUsd !== 'number' || !Number.isFinite(costUsd)) {
    return 'N/A';
  }
  if (costUsd === 0) return '$0.00';
  if (costUsd < 0.01) return `$${costUsd.toFixed(4)}`;
  return `$${costUsd.toFixed(2)}`;
}

/**
 * Formats token counts compactly (e.g. 1.2k, 450).
 */
export function formatTokens(count: number | undefined): string {
  if (typeof count !== 'number' || !Number.isFinite(count)) return '0';
  if (count >= 1_000_000) return `${(count / 1_000_000).toFixed(2)}M`;
  if (count >= 1_000) return `${(count / 1_000).toFixed(1)}k`;
  return String(Math.round(count));
}

/**
 * Formats elapsed milliseconds into human-readable duration.
 */
export function formatDuration(ms: number | undefined): string {
  if (typeof ms !== 'number' || !Number.isFinite(ms)) return '0s';
  if (ms < 1000) return `${Math.round(ms)}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}
