import React from 'react';
import { Box, Text } from 'ink';
import type { ToolActivityItem } from '../app/types.js';
import { theme } from '../styles/theme.js';
import { formatDuration, truncateText } from '../utils/format.js';

interface ToolActivityProps {
  item: ToolActivityItem;
}

const STATUS_BADGE = {
  running: { icon: '◉', text: 'RUNNING', color: theme.running },
  completed: { icon: '✓', text: 'DONE', color: theme.connected },
  failed: { icon: '✗', text: 'FAILED', color: theme.error },
  denied: { icon: '⊘', text: 'DENIED', color: theme.warning },
} as const;

export const ToolActivity: React.FC<ToolActivityProps> = ({ item }) => {
  const badge = STATUS_BADGE[item.status];
  const elapsed =
    item.finishedAt !== undefined ? ` (${formatDuration(item.finishedAt - item.startedAt)})` : '';

  return (
    <Box flexDirection="column" marginBottom={0}>
      <Box>
        <Text color={badge.color}>
          {badge.icon} [{badge.text}]
        </Text>
        <Text bold color="white">
          {' '}
          {item.toolName}
        </Text>
        <Text color={theme.muted}> {truncateText(item.summary, 70)}</Text>
        <Text color={theme.muted}>{elapsed}</Text>
      </Box>

      {item.outputSummary && item.status !== 'running' ? (
        <Box paddingLeft={2}>
          <Text color={theme.muted} wrap="truncate-end">
            ↳ {truncateText(item.outputSummary.replace(/\s+/g, ' '), 100)}
          </Text>
        </Box>
      ) : null}

      {item.diff && item.diff.hunks.length > 0 ? (
        <Box flexDirection="column" paddingLeft={2} marginTop={0}>
          <Text color={theme.brand}>
            Diff {item.diff.filePath} (+{item.diff.addedLines} / -{item.diff.removedLines})
          </Text>
          {item.diff.hunks.slice(0, 8).map((line, idx) => {
            const color = line.startsWith('+')
              ? theme.diffAdd
              : line.startsWith('-')
                ? theme.diffRemove
                : theme.muted;
            return (
              <Text key={idx} color={color} wrap="truncate-end">
                {line}
              </Text>
            );
          })}
        </Box>
      ) : null}
    </Box>
  );
};
