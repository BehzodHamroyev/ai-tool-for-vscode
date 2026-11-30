import React from 'react';
import { Box, Text } from 'ink';
import type { UsageInfo } from '../app/types.js';
import { theme } from '../styles/theme.js';
import { formatCostUsd, formatTokens } from '../utils/format.js';

interface StatusBarProps {
  isRunning: boolean;
  usage: UsageInfo;
}

export const StatusBar: React.FC<StatusBarProps> = ({ isRunning, usage }) => {
  const tokenText =
    usage.inputTokens > 0 || usage.outputTokens > 0
      ? `Tokens: ${formatTokens(usage.inputTokens)} in / ${formatTokens(usage.outputTokens)} out | Cost: ${formatCostUsd(usage.totalCostUsd)}`
      : 'Usage: —';

  return (
    <Box justifyContent="space-between" paddingX={1}>
      <Text color={theme.muted}>
        Enter: send  Shift+Enter: newline  Ctrl+C: {isRunning ? 'interrupt' : 'quit'}  /help
      </Text>
      <Text color={theme.muted}>{tokenText}</Text>
    </Box>
  );
};
