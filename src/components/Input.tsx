import React, { useState } from 'react';
import { Box, Text, useInput } from 'ink';
import { theme } from '../styles/theme.js';

interface InputProps {
  disabled: boolean;
  isRunning: boolean;
  onSubmit: (value: string) => void;
  history: string[];
}

export const Input: React.FC<InputProps> = ({ disabled, isRunning, onSubmit, history }) => {
  const [value, setValue] = useState('');
  const [historyIndex, setHistoryIndex] = useState<number>(-1);

  useInput(
    (input, key) => {
      if (disabled) return;

      // Ctrl+C is handled globally in App.tsx
      if (key.ctrl && input === 'c') {
        return;
      }

      // Shift+Enter or Ctrl+J inserts a newline
      if ((key.return && key.shift) || (key.ctrl && input === 'j')) {
        setValue((prev) => prev + '\n');
        return;
      }

      // Enter submits when not empty
      if (key.return) {
        const trimmed = value.trim();
        if (trimmed.length > 0) {
          onSubmit(value);
          setValue('');
          setHistoryIndex(-1);
        }
        return;
      }

      if (key.backspace || key.delete) {
        setValue((prev) => prev.slice(0, -1));
        return;
      }

      if (key.upArrow && history.length > 0) {
        const nextIdx = historyIndex < history.length - 1 ? historyIndex + 1 : historyIndex;
        const item = history[history.length - 1 - nextIdx];
        if (item !== undefined) {
          setHistoryIndex(nextIdx);
          setValue(item);
        }
        return;
      }

      if (key.downArrow) {
        if (historyIndex <= 0) {
          setHistoryIndex(-1);
          setValue('');
        } else {
          const nextIdx = historyIndex - 1;
          const item = history[history.length - 1 - nextIdx];
          setHistoryIndex(nextIdx);
          setValue(item ?? '');
        }
        return;
      }

      if (input && !key.ctrl && !key.meta) {
        setValue((prev) => prev + input);
      }
    },
    { isActive: !disabled },
  );

  const lines = value.split('\n');

  return (
    <Box
      flexDirection="column"
      borderStyle="single"
      borderColor={disabled ? theme.muted : theme.borderActive}
      paddingX={1}
    >
      {disabled ? (
        <Text color={theme.warning}>Ruxsat so‘roviga javob bering...</Text>
      ) : value.length === 0 ? (
        <Text color={theme.muted}>
          {'> '}
          {isRunning
            ? 'Agent ishlamoqda (/stop yoki Ctrl+C bilan to‘xtatish)...'
            : 'Xabar yozing yoki /help kiriting...'}
        </Text>
      ) : (
        lines.map((line, idx) => (
          <Text key={idx} color="white">
            {idx === 0 ? '> ' : '  '}
            {line}
            {idx === lines.length - 1 ? '█' : ''}
          </Text>
        ))
      )}
    </Box>
  );
};
