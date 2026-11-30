export type SlashCommandName =
  | 'help'
  | 'quit'
  | 'exit'
  | 'clear'
  | 'new'
  | 'resume'
  | 'sessions'
  | 'model'
  | 'cost'
  | 'cd'
  | 'pwd'
  | 'permissions'
  | 'stop'
  | 'compact'
  | 'copy';

export type ParsedInput =
  | { kind: 'empty' }
  | { kind: 'prompt'; text: string }
  | { kind: 'command'; name: SlashCommandName; args: string[]; raw: string }
  | { kind: 'unknown_command'; command: string; raw: string };

const KNOWN_COMMANDS = new Set<SlashCommandName>([
  'help',
  'quit',
  'exit',
  'clear',
  'new',
  'resume',
  'sessions',
  'model',
  'cost',
  'cd',
  'pwd',
  'permissions',
  'stop',
  'compact',
  'copy',
]);

/**
 * Parses user input into either a slash command or a regular prompt.
 */
export function parseUserInput(rawInput: string): ParsedInput {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return { kind: 'empty' };
  }

  if (!trimmed.startsWith('/')) {
    return { kind: 'prompt', text: trimmed };
  }

  const parts = trimmed.slice(1).split(/\s+/);
  const cmdName = (parts[0] ?? '').toLowerCase();
  const args = parts.slice(1);

  if (!cmdName) {
    return { kind: 'unknown_command', command: '/', raw: trimmed };
  }

  if (KNOWN_COMMANDS.has(cmdName as SlashCommandName)) {
    return {
      kind: 'command',
      name: cmdName as SlashCommandName,
      args,
      raw: trimmed,
    };
  }

  return {
    kind: 'unknown_command',
    command: `/${cmdName}`,
    raw: trimmed,
  };
}
