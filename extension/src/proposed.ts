/** Sof funksiya (vscode'siz) — testlanadi. */
/**
 * Edit/Write/MultiEdit kirishidan faylning taklif qilingan yangi mazmunini hisoblaydi.
 * Hisoblab bo'lmasa (old_string topilmadi va h.k.) null.
 */
export function computeProposed(toolName: string, input: Record<string, unknown>, current: string | null): string | null {
  if (toolName === 'Write') return typeof input['content'] === 'string' ? input['content'] : null;
  const apply = (text: string | null, e: Record<string, unknown>): string | null => {
    const oldS = typeof e['old_string'] === 'string' ? e['old_string'] : null;
    const newS = typeof e['new_string'] === 'string' ? e['new_string'] : null;
    if (oldS === null || newS === null) return null;
    if (text === null) return oldS === '' ? newS : null;
    if (oldS === '') return text === '' ? newS : null;
    if (!text.includes(oldS)) return null;
    return e['replace_all'] === true ? text.split(oldS).join(newS) : text.replace(oldS, () => newS);
  };
  if (toolName === 'Edit') return apply(current, input);
  if (toolName === 'MultiEdit') {
    const edits = Array.isArray(input['edits']) ? (input['edits'] as Array<Record<string, unknown>>) : [];
    let text: string | null = current;
    for (const e of edits) {
      text = apply(text, e);
      if (text === null) return null;
    }
    return text;
  }
  return null;
}
