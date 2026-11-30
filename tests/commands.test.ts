import { describe, expect, it } from 'vitest';
import { parseUserInput } from '../src/commands/parser.js';

describe('parseUserInput', () => {
  it('returns empty for whitespace', () => {
    expect(parseUserInput('')).toEqual({ kind: 'empty' });
    expect(parseUserInput('   \n  ')).toEqual({ kind: 'empty' });
  });

  it('parses regular prompts without leading slash', () => {
    expect(parseUserInput('Fix the login bug')).toEqual({
      kind: 'prompt',
      text: 'Fix the login bug',
    });
  });

  it('parses known slash commands with arguments', () => {
    expect(parseUserInput('/help')).toEqual({
      kind: 'command',
      name: 'help',
      args: [],
      raw: '/help',
    });

    expect(parseUserInput('/resume abc123')).toEqual({
      kind: 'command',
      name: 'resume',
      args: ['abc123'],
      raw: '/resume abc123',
    });

    expect(parseUserInput('/cd C:\\work\\my app')).toEqual({
      kind: 'command',
      name: 'cd',
      args: ['C:\\work\\my', 'app'],
      raw: '/cd C:\\work\\my app',
    });
  });

  it('returns unknown_command for unrecognized slash commands', () => {
    expect(parseUserInput('/foobar 123')).toEqual({
      kind: 'unknown_command',
      command: '/foobar',
      raw: '/foobar 123',
    });
  });
});
