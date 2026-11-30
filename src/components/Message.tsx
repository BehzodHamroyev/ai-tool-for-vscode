import React from 'react';
import { Box, Text } from 'ink';
import type { ChatMessage } from '../app/types.js';
import { theme } from '../styles/theme.js';

interface MessageProps {
  message: ChatMessage;
}

const ROLE_CONFIG = {
  user: { label: 'You', color: theme.user },
  assistant: { label: 'Claude', color: theme.assistant },
  system: { label: 'System', color: theme.system },
} as const;

export const Message: React.FC<MessageProps> = ({ message }) => {
  const cfg = ROLE_CONFIG[message.role];

  return (
    <Box flexDirection="column" marginBottom={1}>
      <Box>
        <Text bold color={cfg.color}>
          {cfg.label}:
        </Text>
        {message.streaming ? <Text color={theme.running}> (yozmoqda...)</Text> : null}
      </Box>
      <Box paddingLeft={2}>
        <Text wrap="wrap" color={message.role === 'system' ? theme.muted : 'white'}>
          {message.content}
        </Text>
      </Box>
    </Box>
  );
};
