import React from 'react';
import { Box, Text } from 'ink';
import type { ConnectionStatus } from '../app/types.js';
import { theme } from '../styles/theme.js';
import { truncateText } from '../utils/format.js';

interface HeaderProps {
  status: ConnectionStatus;
  model: string;
  cwd: string;
  sessionId: string;
  columns: number;
}

const STATUS_LABELS: Record<ConnectionStatus, { label: string; color: string }> = {
  connected: { label: '● Connected', color: theme.connected },
  running: { label: '◉ Running', color: theme.running },
  waiting_permission: { label: '▲ Permission', color: theme.warning },
  error: { label: '✗ Error', color: theme.error },
  disconnected: { label: '○ Disconnected', color: theme.muted },
};

export const Header: React.FC<HeaderProps> = ({ status, model, cwd, sessionId, columns }) => {
  const statusInfo = STATUS_LABELS[status];
  const maxCwdLen = Math.max(20, columns - 48);

  return (
    <Box
      flexDirection="column"
      borderStyle="single"
      borderColor={theme.borderActive}
      paddingX={1}
    >
      <Box justifyContent="space-between">
        <Text bold color={theme.brand}>
          BEHZOD CODE AGENT
        </Text>
        <Text color={statusInfo.color} bold>
          {statusInfo.label}
        </Text>
      </Box>
      <Box>
        <Text color={theme.muted}>
          Model: <Text color="white">{model}</Text>
          {' | '}
          Project: <Text color="white">{truncateText(cwd, maxCwdLen)}</Text>
          {' | '}
          Session: <Text color="white">{sessionId}</Text>
        </Text>
      </Box>
    </Box>
  );
};
