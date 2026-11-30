import React from 'react';
import { Box, Text, useInput } from 'ink';
import type { PendingPermissionRequest } from '../app/types.js';
import { theme } from '../styles/theme.js';

interface PermissionPromptProps {
  request: PendingPermissionRequest;
}

export const PermissionPrompt: React.FC<PermissionPromptProps> = ({ request }) => {
  const canAlwaysAllow =
    !request.outsideRoot &&
    !request.highRiskCommand &&
    request.toolName !== 'Bash' &&
    request.toolName !== 'PowerShell';

  useInput((input, key) => {
    const lower = input.toLowerCase();
    if (lower === 'y' || input === '1') {
      request.resolve({ behavior: 'allow', alwaysAllowTool: false });
      return;
    }
    if ((lower === 'a' || input === '2') && canAlwaysAllow) {
      request.resolve({ behavior: 'allow', alwaysAllowTool: true });
      return;
    }
    if (lower === 'n' || input === '3' || key.escape) {
      request.resolve({ behavior: 'deny', message: 'Foydalanuvchi ruxsat bermadi.' });
    }
  });

  return (
    <Box
      flexDirection="column"
      borderStyle="double"
      borderColor={request.highRiskCommand || request.outsideRoot ? theme.error : theme.warning}
      paddingX={1}
      marginBottom={1}
    >
      <Text bold color={request.highRiskCommand || request.outsideRoot ? theme.error : theme.warning}>
        ▲ RUXSAT SO‘ROVI (PERMISSION REQUIRED)
      </Text>

      {request.title ? <Text color="white">{request.title}</Text> : null}

      <Text color="white">
        Tool: <Text bold color={theme.brand}>{request.toolName}</Text> — {request.summary}
      </Text>

      {request.outsideRoot ? (
        <Text color={theme.error} bold>
          ⚠ OGOHLANTIRISH: Project root’dan tashqaridagi faylga murojaat!
          {request.blockedPath ? ` (${request.blockedPath})` : ''}
        </Text>
      ) : null}

      {request.highRiskCommand ? (
        <Text color={theme.error} bold>
          ⚠ XAVFLI BUYRUQ: {request.highRiskReason ?? 'Tizimga jiddiy ta’sir qilishi mumkin!'}
        </Text>
      ) : null}

      {request.decisionReason ? (
        <Text color={theme.muted}>Sabab: {request.decisionReason}</Text>
      ) : null}

      <Box marginTop={0} paddingLeft={1}>
        <Text color={theme.muted} wrap="truncate-end">
          {request.inputPreview}
        </Text>
      </Box>

      <Box marginTop={1} gap={2}>
        <Text color={theme.connected} bold>
          [1/Y] Allow once
        </Text>
        {canAlwaysAllow ? (
          <Text color={theme.brand} bold>
            [2/A] Always allow (session)
          </Text>
        ) : null}
        <Text color={theme.error} bold>
          [3/N/Esc] Deny
        </Text>
      </Box>
    </Box>
  );
};
