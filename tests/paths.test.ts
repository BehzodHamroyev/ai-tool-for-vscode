import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { isSensitiveOrIgnoredPath, validatePathWithinRoot } from '../src/utils/paths.js';

describe('paths', () => {
  it('allows paths inside project root', () => {
    const root = path.resolve('.');
    const res = validatePathWithinRoot('src/index.tsx', root);
    expect(res.valid).toBe(true);
    expect(res.insideRoot).toBe(true);
  });

  it('flags path traversal outside project root', () => {
    const root = path.resolve('.');
    const res = validatePathWithinRoot('../../Windows/System32/drivers/etc/hosts', root);
    expect(res.valid).toBe(true);
    expect(res.insideRoot).toBe(false);
    expect(res.reason).toBeDefined();
  });

  it('identifies sensitive or ignored paths', () => {
    expect(isSensitiveOrIgnoredPath('.env')).toBe(true);
    expect(isSensitiveOrIgnoredPath('.env.local')).toBe(true);
    expect(isSensitiveOrIgnoredPath('.env.example')).toBe(false);
    expect(isSensitiveOrIgnoredPath('node_modules/ink/index.js')).toBe(true);
    expect(isSensitiveOrIgnoredPath('.git/config')).toBe(true);
    expect(isSensitiveOrIgnoredPath('src/app/App.tsx')).toBe(false);
  });
});
