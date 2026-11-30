import React from 'react';
import { Box, Text } from 'ink';
import type { SubagentActivityItem, ToolActivityItem } from '../app/types.js';
import { theme } from '../styles/theme.js';
import { ToolActivity } from './ToolActivity.js';

interface ActivityPanelProps {
  tools: ToolActivityItem[];
  subagents: SubagentActivityItem[];
  maxVisible?: number;
}

export const ActivityPanel: React.FC<ActivityPanelProps> = ({
  tools,
  subagents,
  maxVisible = 6,
}) => {
  if (tools.length === 0 && subagents.length === 0) {
    return null;
  }

  const visibleTools = tools.slice(-maxVisible);
  const activeSubagents = subagents.slice(-3);

  return (
    <Box
      flexDirection="column"
      borderStyle="single"
      borderColor={theme.border}
      paddingX={1}
      marginBottom={1}
    >
      <Text bold color={theme.brand}>
        Tool & Subagent Activity
      </Text>

      {activeSubagents.map((sa) => (
        <Box key={sa.taskId}>
          <Text color={sa.status === 'running' ? theme.running : theme.connected}>
            {sa.status === 'running' ? '◉' : '✓'} Subagent [{sa.subagentType ?? 'agent'}]
          </Text>
          <Text color={theme.muted}> {sa.description}</Text>
        </Box>
      ))}

      {visibleTools.map((tool) => (
        <ToolActivity key={tool.id} item={tool} />
      ))}
    </Box>
  );
};
