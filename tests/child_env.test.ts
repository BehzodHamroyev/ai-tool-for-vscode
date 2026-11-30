import { describe, expect, it } from 'vitest';
import { buildChildEnv } from '../src/agent/options.js';

describe('buildChildEnv', () => {
  const base = {
    PATH: '/usr/bin',
    HOME: '/home/u',
    GITHUB_TOKEN: 'ghp_x',
    AWS_SECRET_ACCESS_KEY: 'aws',
    NPM_TOKEN: 'npm',
    DB_PASSWORD: 'pw',
    ANTHROPIC_API_KEY: 'sk-ant-env',
  };

  it('begona maxfiy o‘zgaruvchilarni olib tashlaydi, oddiylarini qoldiradi', () => {
    const env = buildChildEnv(undefined, base);
    expect(env['PATH']).toBe('/usr/bin');
    expect(env['HOME']).toBe('/home/u');
    for (const k of ['GITHUB_TOKEN', 'AWS_SECRET_ACCESS_KEY', 'NPM_TOKEN', 'DB_PASSWORD']) {
      expect(env[k]).toBeUndefined();
    }
  });

  it('berilgan API kalit muhitdagisidan ustun turadi', () => {
    expect(buildChildEnv('sk-ant-own', base)['ANTHROPIC_API_KEY']).toBe('sk-ant-own');
    expect(buildChildEnv(undefined, base)['ANTHROPIC_API_KEY']).toBe('sk-ant-env');
  });

  it('telemetriyani o‘chiradi', () => {
    const env = buildChildEnv('k', {});
    expect(env['DISABLE_TELEMETRY']).toBe('1');
    expect(env['CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC']).toBe('1');
  });
});
