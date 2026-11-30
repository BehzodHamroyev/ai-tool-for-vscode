import React from 'react';
import { Box, Text } from 'ink';
import type { ChatMessage } from '../app/types.js';
import { theme } from '../styles/theme.js';
import { Message } from './Message.js';

interface MessageListProps {
  messages: ChatMessage[];
  maxVisible?: number;
}

export const MessageList: React.FC<MessageListProps> = ({ messages, maxVisible = 14 }) => {
  if (messages.length === 0) {
    return (
      <Box paddingX={1} paddingY={1}>
        <Text color={theme.muted}>
          Suhbatni boshlash uchun xabar yozing yoki komandalar uchun /help kiriting.
        </Text>
      </Box>
    );
  }

  const hiddenCount = Math.max(0, messages.length - maxVisible);
  const visible = messages.slice(-maxVisible);

  return (
    <Box flexDirection="column" paddingX={1}>
      {hiddenCount > 0 ? (
        <Box marginBottom={1}>
          <Text color={theme.muted} dimColor>
            ... ({hiddenCount} ta oldingi xabar SQLite’da saqlangan; /sessions bilan ko‘rish mumkin)
          </Text>
        </Box>
      ) : null}
      {visible.map((msg) => (
        <Message key={msg.id} message={msg} />
      ))}
    </Box>
  );
};
