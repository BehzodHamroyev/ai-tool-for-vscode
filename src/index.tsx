#!/usr/bin/env node
import React from 'react';
import { render } from 'ink';
import { BehzodAgentClient } from './agent/client.js';
import { App } from './app/App.js';
import { DEFAULT_MODELS, EnvSchema } from './app/types.js';
import { openDatabase } from './persistence/database.js';
import { SessionRepository } from './persistence/repositories.js';
import { buildMissingApiKeyError } from './utils/errors.js';
import { validateDirectory } from './utils/paths.js';

function parseCliArgs(argv: string[]): { cwd?: string; resumeId?: string; model?: string } {
  const result: { cwd?: string; resumeId?: string; model?: string } = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--cwd' && argv[i + 1]) {
      result.cwd = argv[++i];
    } else if (arg === '--resume' && argv[i + 1]) {
      result.resumeId = argv[++i];
    } else if (arg === '--model' && argv[i + 1]) {
      result.model = argv[++i];
    }
  }
  return result;
}

async function main(): Promise<void> {
  // 1. Validate ANTHROPIC_API_KEY without ever logging its value
  const envCheck = EnvSchema.safeParse(process.env);
  if (!envCheck.success) {
    const err = buildMissingApiKeyError();
    console.error(`\n[XATO] ${err.title}`);
    console.error(err.message);
    for (const line of err.guidance) {
      console.error(line);
    }
    process.exit(1);
  }

  // 2. Validate working directory
  const args = parseCliArgs(process.argv.slice(2));
  const cwdCheck = validateDirectory(args.cwd ?? process.cwd());
  if (!cwdCheck.ok) {
    console.error(`[XATO] Noto'g'ri working directory: ${cwdCheck.error}`);
    process.exit(1);
  }
  const initialCwd = cwdCheck.resolved;

  // 3. Initialize SQLite persistence
  const db = openDatabase();
  const repo = new SessionRepository(db);

  const defaultModel = args.model ?? DEFAULT_MODELS[0]?.id ?? 'sonnet';
  let activeSession = args.resumeId ? repo.getSession(args.resumeId) : null;
  if (!activeSession) {
    activeSession = repo.createSession({
      title: 'Yangi sessiya',
      cwd: initialCwd,
      model: defaultModel,
    });
  }

  const initialMessages = repo.getMessages(activeSession.id);
  const agentClient = new BehzodAgentClient(activeSession.cwd);

  const instance = render(
    <App
      agentClient={agentClient}
      repo={repo}
      initialCwd={activeSession.cwd}
      initialModel={activeSession.model}
      initialSessionId={activeSession.id}
      initialSdkSessionId={activeSession.sdkSessionId}
      initialMessages={initialMessages}
    />,
  );

  await instance.waitUntilExit();
  db.close();
}

main().catch((err) => {
  console.error('Fatal startup error:', err instanceof Error ? err.message : 'Unknown error');
  process.exit(1);
});
