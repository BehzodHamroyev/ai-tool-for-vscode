import React from 'react';
import { Box, Text } from 'ink';
import { theme } from '../styles/theme.js';

interface HelpProps {
  onClose?: () => void;
}

const COMMANDS = [
  ['/help', 'Yordam va komandalar ro‘yxati'],
  ['/clear', 'Chat oynasini tozalash (DB saqlanadi)'],
  ['/new', 'Yangi sessiya boshlash'],
  ['/sessions', 'Saqlangan sessiyalarni ko‘rish'],
  ['/resume <id>', 'Sessiyani davom ettirish'],
  ['/model [id]', 'Modelni ko‘rish yoki almashtirish'],
  ['/cost', 'Token usage va SDK xarajatini ko‘rish'],
  ['/cd <path>', 'Working directory o‘zgartirish'],
  ['/pwd', 'Joriy working directory'],
  ['/permissions [reset]', 'Ruxsat siyosati va session allowlar'],
  ['/stop', 'Faol agent run’ni to‘xtatish'],
  ['/compact', 'Context compaction haqida ma’lumot'],
  ['/copy', 'Oxirgi assistant javobini clipboard’ga nusxalash'],
  ['/quit | /exit', 'Dasturdan chiqish'],
] as const;

export const Help: React.FC<HelpProps> = () => {
  return (
    <Box
      flexDirection="column"
      borderStyle="single"
      borderColor={theme.brand}
      paddingX={1}
      marginBottom={1}
    >
      <Text bold color={theme.brand}>
        Behzod Code Agent — Slash Komandalar
      </Text>
      {COMMANDS.map(([cmd, desc]) => (
        <Box key={cmd}>
          <Box width={22}>
            <Text bold color="white">
              {cmd}
            </Text>
          </Box>
          <Text color={theme.muted}>{desc}</Text>
        </Box>
      ))}
    </Box>
  );
};
