import crypto from 'node:crypto';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Box, useApp, useInput, useStdout } from 'ink';
import type { BehzodAgentClient } from '../agent/client.js';
import { inspectProjectMcpConfig } from '../agent/options.js';
import { executeSlashCommand } from '../commands/handlers.js';
import { parseUserInput } from '../commands/parser.js';
import { ActivityPanel } from '../components/ActivityPanel.js';
import { Header } from '../components/Header.js';
import { Help } from '../components/Help.js';
import { Input } from '../components/Input.js';
import { MessageList } from '../components/MessageList.js';
import { PermissionPrompt } from '../components/PermissionPrompt.js';
import { StatusBar } from '../components/StatusBar.js';
import type { SessionRepository } from '../persistence/repositories.js';
import { createInitialAppState, INITIAL_USAGE, type AppState } from './state.js';
import type {
  ChatMessage,
  NormalizedAgentEvent,
  PendingPermissionRequest,
  PermissionDecision,
} from './types.js';

interface AppProps {
  agentClient: BehzodAgentClient;
  repo: SessionRepository;
  initialCwd: string;
  initialModel: string;
  initialSessionId: string;
  initialSdkSessionId?: string | null;
  initialMessages?: ChatMessage[];
}

export const App: React.FC<AppProps> = ({
  agentClient,
  repo,
  initialCwd,
  initialModel,
  initialSessionId,
  initialSdkSessionId,
  initialMessages,
}) => {
  const { exit } = useApp();
  const { stdout } = useStdout();
  const getColumns = (stream: unknown): number => {
    if (stream && typeof stream === 'object' && 'columns' in stream && typeof (stream as { columns?: unknown }).columns === 'number') {
      return (stream as { columns: number }).columns;
    }
    return 100;
  };
  const [columns, setColumns] = useState<number>(() => getColumns(stdout));
  const [state, setState] = useState<AppState>(() =>
    createInitialAppState({
      cwd: initialCwd,
      model: initialModel,
      sessionId: initialSessionId,
      sdkSessionId: initialSdkSessionId,
      messages: initialMessages,
    }),
  );

  // Buffered streaming state to avoid excessive React re-renders per token
  const streamBufferRef = useRef<string>('');
  const streamingMsgIdRef = useRef<string | null>(null);
  const stateRef = useRef<AppState>(state);
  stateRef.current = state;

  // Handle terminal resize
  useEffect(() => {
    if (!stdout) return;
    const onResize = () => {
      setColumns(getColumns(stdout));
    };
    stdout.on('resize', onResize);
    return () => {
      stdout.off('resize', onResize);
    };
  }, [stdout]);

  // Warn once if .mcp.json exists in cwd (never auto-start unknown MCP servers silently)
  useEffect(() => {
    const mcpServers = inspectProjectMcpConfig(initialCwd);
    if (mcpServers.length > 0) {
      const names = mcpServers.map((s) => `${s.name} (${s.command ?? 'unknown'})`).join(', ');
      setState((prev) => ({
        ...prev,
        messages: [
          ...prev.messages,
          {
            id: crypto.randomUUID(),
            role: 'system',
            content: `Loyihada .mcp.json topildi: ${names}. MCP tool ishlatilishidan oldin ruxsat so‘raladi.`,
            createdAt: Date.now(),
          },
        ],
      }));
    }
  }, [initialCwd]);

  const flushStreamBuffer = useCallback(() => {
    const chunk = streamBufferRef.current;
    const msgId = streamingMsgIdRef.current;
    if (!chunk || !msgId) return;
    streamBufferRef.current = '';

    setState((prev) => ({
      ...prev,
      messages: prev.messages.map((m) =>
        m.id === msgId ? { ...m, content: m.content + chunk } : m,
      ),
    }));
  }, []);

  // Periodic flush every 50ms while streaming
  useEffect(() => {
    const timer = setInterval(() => {
      if (streamBufferRef.current.length > 0) {
        flushStreamBuffer();
      }
    }, 50);
    return () => clearInterval(timer);
  }, [flushStreamBuffer]);

  const appendSystemMessage = useCallback(
    (content: string, persist = false) => {
      const msg: ChatMessage = {
        id: crypto.randomUUID(),
        role: 'system',
        content,
        createdAt: Date.now(),
      };
      if (persist) {
        repo.addMessage(stateRef.current.sessionId, 'system', content, msg.id);
      }
      setState((prev) => ({
        ...prev,
        messages: [...prev.messages, msg],
      }));
    },
    [repo],
  );

  // Global Ctrl+C handler: interrupt if running, exit if idle
  useInput((input, key) => {
    if (key.ctrl && input === 'c') {
      if (stateRef.current.status === 'running' || stateRef.current.status === 'waiting_permission') {
        if (stateRef.current.pendingPermission) {
          stateRef.current.pendingPermission.resolve({
            behavior: 'deny',
            message: 'Interrupted by Ctrl+C.',
          });
        }
        void agentClient.interrupt();
        appendSystemMessage('Agent jarayoni Ctrl+C bilan to‘xtatildi.');
      } else {
        exit();
      }
    }
  });

  const handleAgentEvent = useCallback(
    (ev: NormalizedAgentEvent) => {
      const currentSessionId = stateRef.current.sessionId;

      switch (ev.type) {
        case 'session_started': {
          repo.updateSessionSdkId(currentSessionId, ev.sdkSessionId);
          setState((prev) => ({
            ...prev,
            sdkSessionId: ev.sdkSessionId,
          }));
          break;
        }

        case 'assistant_text_delta': {
          if (!streamingMsgIdRef.current) {
            const newId = crypto.randomUUID();
            streamingMsgIdRef.current = newId;
            setState((prev) => ({
              ...prev,
              messages: [
                ...prev.messages,
                {
                  id: newId,
                  role: 'assistant',
                  content: '',
                  createdAt: Date.now(),
                  streaming: true,
                },
              ],
            }));
          }
          streamBufferRef.current += ev.text;
          break;
        }

        case 'assistant_message': {
          flushStreamBuffer();
          const activeId = streamingMsgIdRef.current;
          streamingMsgIdRef.current = null;
          if (activeId) {
            repo.addMessage(currentSessionId, 'assistant', ev.text, activeId);
            setState((prev) => ({
              ...prev,
              messages: prev.messages.map((m) =>
                m.id === activeId ? { ...m, content: ev.text, streaming: false } : m,
              ),
            }));
          } else {
            const msgId = ev.uuid || crypto.randomUUID();
            repo.addMessage(currentSessionId, 'assistant', ev.text, msgId);
            setState((prev) => ({
              ...prev,
              messages: [
                ...prev.messages,
                {
                  id: msgId,
                  role: 'assistant',
                  content: ev.text,
                  createdAt: Date.now(),
                  streaming: false,
                },
              ],
            }));
          }
          break;
        }

        case 'tool_started': {
          repo.addActivity({
            id: ev.toolUseId,
            sessionId: currentSessionId,
            messageId: streamingMsgIdRef.current,
            eventType: 'tool_started',
            toolName: ev.toolName,
            summary: ev.summary,
            status: 'running',
          });
          setState((prev) => ({
            ...prev,
            tools: [
              ...prev.tools.filter((t) => t.id !== ev.toolUseId),
              {
                id: ev.toolUseId,
                toolName: ev.toolName,
                summary: ev.summary,
                status: 'running',
                startedAt: Date.now(),
                filePath: ev.filePath,
                subagentId: ev.subagentId,
              },
            ],
          }));
          break;
        }

        case 'tool_completed': {
          repo.addActivity({
            id: ev.toolUseId,
            sessionId: currentSessionId,
            messageId: streamingMsgIdRef.current,
            eventType: 'tool_completed',
            toolName: ev.toolName,
            summary: ev.outputSummary ?? ev.toolName,
            status: 'completed',
          });
          setState((prev) => ({
            ...prev,
            tools: prev.tools.map((t) =>
              t.id === ev.toolUseId
                ? {
                    ...t,
                    status: 'completed',
                    finishedAt: Date.now(),
                    outputSummary: ev.outputSummary,
                    diff: ev.diff,
                  }
                : t,
            ),
          }));
          break;
        }

        case 'tool_failed': {
          repo.addActivity({
            id: ev.toolUseId,
            sessionId: currentSessionId,
            messageId: streamingMsgIdRef.current,
            eventType: 'tool_failed',
            toolName: ev.toolName,
            summary: ev.errorSummary,
            status: 'failed',
          });
          setState((prev) => ({
            ...prev,
            tools: prev.tools.map((t) =>
              t.id === ev.toolUseId
                ? {
                    ...t,
                    status: 'failed',
                    finishedAt: Date.now(),
                    outputSummary: ev.errorSummary,
                  }
                : t,
            ),
          }));
          break;
        }

        case 'subagent_started': {
          repo.addActivity({
            id: ev.taskId,
            sessionId: currentSessionId,
            messageId: null,
            eventType: 'subagent_started',
            toolName: ev.subagentType ?? 'subagent',
            summary: ev.description,
            status: 'running',
          });
          setState((prev) => ({
            ...prev,
            subagents: [
              ...prev.subagents,
              {
                taskId: ev.taskId,
                description: ev.description,
                subagentType: ev.subagentType,
                status: 'running',
                startedAt: Date.now(),
              },
            ],
          }));
          break;
        }

        case 'subagent_finished': {
          repo.addActivity({
            id: ev.taskId,
            sessionId: currentSessionId,
            messageId: null,
            eventType: 'subagent_finished',
            toolName: 'subagent',
            summary: ev.summary ?? ev.status,
            status: ev.status,
          });
          setState((prev) => ({
            ...prev,
            subagents: prev.subagents.map((sa) =>
              sa.taskId === ev.taskId
                ? { ...sa, status: ev.status, finishedAt: Date.now(), summary: ev.summary }
                : sa,
            ),
          }));
          break;
        }

        case 'usage_updated': {
          setState((prev) => ({
            ...prev,
            usage: ev.usage,
          }));
          break;
        }

        case 'session_finished': {
          flushStreamBuffer();
          const activeId = streamingMsgIdRef.current;
          streamingMsgIdRef.current = null;
          if (activeId) {
            setState((prev) => {
              const target = prev.messages.find((m) => m.id === activeId);
              if (target && target.content) {
                repo.addMessage(currentSessionId, 'assistant', target.content, activeId);
              }
              return {
                ...prev,
                status: ev.isError ? 'error' : 'connected',
                sdkSessionId: ev.sdkSessionId || prev.sdkSessionId,
                messages: prev.messages.map((m) =>
                  m.id === activeId ? { ...m, streaming: false } : m,
                ),
              };
            });
          } else {
            setState((prev) => ({
              ...prev,
              status: ev.isError ? 'error' : 'connected',
              sdkSessionId: ev.sdkSessionId || prev.sdkSessionId,
            }));
          }
          break;
        }

        case 'agent_error': {
          flushStreamBuffer();
          streamingMsgIdRef.current = null;
          const guidanceText =
            ev.guidance.length > 0 ? `\n${ev.guidance.map((g) => `• ${g}`).join('\n')}` : '';
          appendSystemMessage(`Xatolik — ${ev.title}: ${ev.message}${guidanceText}`);
          setState((prev) => ({
            ...prev,
            status: 'error',
          }));
          break;
        }

        default:
          break;
      }
    },
    [appendSystemMessage, flushStreamBuffer, repo],
  );

  const handlePermissionRequest = useCallback(
    (req: PendingPermissionRequest): Promise<PermissionDecision> => {
      return new Promise<PermissionDecision>((resolve) => {
        const wrapped: PendingPermissionRequest = {
          ...req,
          resolve: (decision) => {
            setState((prev) => ({
              ...prev,
              status: 'running',
              pendingPermission: null,
            }));
            req.resolve(decision);
            resolve(decision);
          },
        };

        setState((prev) => ({
          ...prev,
          status: 'waiting_permission',
          pendingPermission: wrapped,
        }));
      });
    },
    [],
  );

  const handleSubmit = useCallback(
    async (rawInput: string) => {
      const parsed = parseUserInput(rawInput);
      if (parsed.kind === 'empty') return;

      setState((prev) => ({
        ...prev,
        showHelp: false,
        inputHistory: [...prev.inputHistory.slice(-49), rawInput.trim()],
      }));

      if (parsed.kind === 'unknown_command') {
        appendSystemMessage(`Noma’lum komanda: ${parsed.command}. Yordam uchun /help kiriting.`);
        return;
      }

      if (parsed.kind === 'command') {
        const result = await executeSlashCommand(parsed.name, parsed.args, {
          cwd: stateRef.current.cwd,
          model: stateRef.current.model,
          sessionId: stateRef.current.sessionId,
          sdkSessionId: stateRef.current.sdkSessionId,
          usage: stateRef.current.usage,
          messages: stateRef.current.messages,
          agentClient,
          repo,
          onClearUi: () => {
            setState((prev) => ({
              ...prev,
              messages: [],
              tools: [],
              subagents: [],
            }));
          },
          onNewSession: () => {
            const created = repo.createSession({
              title: 'Yangi sessiya',
              cwd: stateRef.current.cwd,
              model: stateRef.current.model,
            });
            agentClient.permissions.resetSessionAllowances();
            setState((prev) => ({
              ...prev,
              sessionId: created.id,
              sdkSessionId: null,
              messages: [
                {
                  id: crypto.randomUUID(),
                  role: 'system',
                  content: `Yangi sessiya boshlandi: ${created.id}`,
                  createdAt: Date.now(),
                },
              ],
              tools: [],
              subagents: [],
              usage: { ...INITIAL_USAGE },
              status: 'connected',
            }));
          },
          onResumeSession: (targetId: string) => {
            const found = repo.getSession(targetId);
            if (!found) {
              appendSystemMessage(`Sessiya topilmadi: ${targetId}`);
              return;
            }
            const loadedMsgs = repo.getMessages(found.id);
            agentClient.setProjectRoot(found.cwd);
            agentClient.permissions.resetSessionAllowances();
            setState((prev) => ({
              ...prev,
              sessionId: found.id,
              sdkSessionId: found.sdkSessionId,
              cwd: found.cwd,
              model: found.model,
              messages: [
                ...loadedMsgs,
                {
                  id: crypto.randomUUID(),
                  role: 'system',
                  content: `Sessiya tiklandi: ${found.id}${found.sdkSessionId ? ` (SDK: ${found.sdkSessionId.slice(0, 8)})` : ''}`,
                  createdAt: Date.now(),
                },
              ],
              tools: [],
              subagents: [],
              status: 'connected',
            }));
          },
          onChangeCwd: (newCwd: string) => {
            agentClient.setProjectRoot(newCwd);
            repo.updateSessionMetadata(stateRef.current.sessionId, { cwd: newCwd });
            setState((prev) => ({ ...prev, cwd: newCwd }));
          },
          onChangeModel: (newModel: string) => {
            repo.updateSessionMetadata(stateRef.current.sessionId, { model: newModel });
            setState((prev) => ({ ...prev, model: newModel }));
          },
          onQuit: () => {
            void agentClient.interrupt().finally(() => exit());
          },
          onShowHelp: () => {
            setState((prev) => ({ ...prev, showHelp: true }));
          },
        });

        if (result.systemMessage) {
          appendSystemMessage(result.systemMessage);
        }
        return;
      }

      // Regular prompt
      if (stateRef.current.status === 'running') {
        appendSystemMessage('Oldingi so‘rov hali bajarilmoqda. To‘xtatish uchun /stop yoki Ctrl+C bosing.');
        return;
      }

      const userMsgId = crypto.randomUUID();
      const userMsg: ChatMessage = {
        id: userMsgId,
        role: 'user',
        content: parsed.text,
        createdAt: Date.now(),
      };

      repo.addMessage(stateRef.current.sessionId, 'user', parsed.text, userMsgId);
      if (stateRef.current.messages.filter((m) => m.role === 'user').length === 0) {
        repo.updateSessionMetadata(stateRef.current.sessionId, { title: parsed.text });
      }

      setState((prev) => ({
        ...prev,
        status: 'running',
        tools: [],
        subagents: [],
        messages: [...prev.messages, userMsg],
      }));

      await agentClient.runTurn({
        prompt: parsed.text,
        cwd: stateRef.current.cwd,
        model: stateRef.current.model,
        resumeSdkSessionId: stateRef.current.sdkSessionId,
        onEvent: handleAgentEvent,
        onPermissionRequest: handlePermissionRequest,
      });
    },
    [agentClient, appendSystemMessage, exit, handleAgentEvent, handlePermissionRequest, repo],
  );

  return (
    <Box flexDirection="column" width={columns}>
      <Header
        status={state.status}
        model={state.model}
        cwd={state.cwd}
        sessionId={state.sessionId}
        columns={columns}
      />

      {state.showHelp ? <Help /> : null}

      <MessageList messages={state.messages} />

      <ActivityPanel tools={state.tools} subagents={state.subagents} />

      {state.pendingPermission ? <PermissionPrompt request={state.pendingPermission} /> : null}

      <Input
        disabled={state.pendingPermission !== null}
        isRunning={state.status === 'running'}
        onSubmit={(val) => {
          void handleSubmit(val);
        }}
        history={state.inputHistory}
      />

      <StatusBar isRunning={state.status === 'running'} usage={state.usage} />
    </Box>
  );
};
