/**
 * Xavfsiz markdown renderer. Hamma matn avval escape qilinadi, keyin faqat ma'lum teglar qo'shiladi.
 * Havolalar `data-url` orqali (faqat http/https), fayl yo'llari `data-path` orqali ishlanadi —
 * bosishni webview (event delegation) host'ga yuboradi.
 */

export function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

const PATH_RE = /^(?:[A-Za-z]:)?[\w@.\-/\\]+\.[A-Za-z0-9]{1,8}(?::\d+(?::\d+)?)?$/;

function looksLikePath(code: string): boolean {
  return PATH_RE.test(code) && !/^\d+(\.\d+)*$/.test(code) && !/^https?:/i.test(code);
}

function formatText(escaped: string): string {
  return escaped
    .replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g, (_m, t: string, u: string) => `<a href="#" data-url="${u}">${t}</a>`)
    .replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*\w])\*([^*\n]+)\*(?![*\w])/g, '$1<em>$2</em>')
    .replace(/~~([^~\n]+)~~/g, '<del>$1</del>');
}

function inline(raw: string): string {
  return raw
    .split(/(`[^`\n]+`)/)
    .map((part) => {
      if (part.length > 2 && part.startsWith('`') && part.endsWith('`')) {
        const code = part.slice(1, -1);
        if (looksLikePath(code)) {
          const p = code.replace(/:\d+(?::\d+)?$/, '');
          return `<code class="file" data-path="${esc(p)}" title="Ochish">${esc(code)}</code>`;
        }
        return `<code>${esc(code)}</code>`;
      }
      return formatText(esc(part));
    })
    .join('');
}

function codeBlock(lang: string, code: string): string {
  const label = esc(lang.trim() || 'matn');
  return `<div class="codeblock"><div class="code-head"><span>${label}</span><button class="copy" data-copy>Nusxa</button></div><pre><code>${esc(code)}</code></pre></div>`;
}

function splitRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((c) => c.trim());
}

const isTableSep = (l: string): boolean => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(l);
const isBlockStart = (l: string): boolean =>
  /^(#{1,6}\s|```|>\s?|\s*[-*+]\s+|\s*\d+[.)]\s+|-{3,}\s*$)/.test(l) || l.trim() === '';

export function renderMarkdown(src: string): string {
  const lines = src.replace(/\r\n/g, '\n').split('\n');
  const out: string[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i] ?? '';

    // Kod bloki (yopilmagan bo'lsa — oxirigacha; streaming uchun)
    const fence = /^```\s*([\w+#.-]*)\s*$/.exec(line);
    if (fence) {
      const buf: string[] = [];
      i++;
      while (i < lines.length && !/^```\s*$/.test(lines[i] ?? '')) buf.push(lines[i++] ?? '');
      i++; // yopuvchi ```
      out.push(codeBlock(fence[1] ?? '', buf.join('\n')));
      continue;
    }

    if (line.trim() === '') {
      i++;
      continue;
    }

    const h = /^(#{1,6})\s+(.*)$/.exec(line);
    if (h) {
      const level = Math.min((h[1] ?? '#').length + 1, 6); // h1 juda katta — bir pog'ona kichraytiramiz
      out.push(`<h${level}>${inline(h[2] ?? '')}</h${level}>`);
      i++;
      continue;
    }

    if (/^-{3,}\s*$/.test(line)) {
      out.push('<hr>');
      i++;
      continue;
    }

    if (/^>\s?/.test(line)) {
      const buf: string[] = [];
      while (i < lines.length && /^>\s?/.test(lines[i] ?? '')) buf.push((lines[i++] ?? '').replace(/^>\s?/, ''));
      out.push(`<blockquote>${buf.map(inline).join('<br>')}</blockquote>`);
      continue;
    }

    if (line.includes('|') && isTableSep(lines[i + 1] ?? '')) {
      const head = splitRow(line);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && (lines[i] ?? '').includes('|') && (lines[i] ?? '').trim() !== '') rows.push(splitRow(lines[i++] ?? ''));
      out.push(
        `<div class="table-wrap"><table><thead><tr>${head.map((c) => `<th>${inline(c)}</th>`).join('')}</tr></thead><tbody>${rows
          .map((r) => `<tr>${r.map((c) => `<td>${inline(c)}</td>`).join('')}</tr>`)
          .join('')}</tbody></table></div>`,
      );
      continue;
    }

    const ul = /^(\s*)[-*+]\s+/.test(line);
    const ol = /^(\s*)\d+[.)]\s+/.test(line);
    if (ul || ol) {
      const re = ul ? /^\s*[-*+]\s+(.*)$/ : /^\s*\d+[.)]\s+(.*)$/;
      const items: string[] = [];
      while (i < lines.length) {
        const m = re.exec(lines[i] ?? '');
        if (!m) break;
        let text = m[1] ?? '';
        i++;
        // davom qatorlari (chekinish bilan)
        while (i < lines.length && /^\s{2,}\S/.test(lines[i] ?? '') && !re.test(lines[i] ?? '')) text += ` ${(lines[i++] ?? '').trim()}`;
        const task = /^\[( |x|X)\]\s+(.*)$/.exec(text);
        items.push(
          task
            ? `<li class="task"><input type="checkbox" disabled${task[1] !== ' ' ? ' checked' : ''}> ${inline(task[2] ?? '')}</li>`
            : `<li>${inline(text)}</li>`,
        );
      }
      out.push(ul ? `<ul>${items.join('')}</ul>` : `<ol>${items.join('')}</ol>`);
      continue;
    }

    // Paragraf
    const buf: string[] = [line];
    i++;
    while (i < lines.length && !isBlockStart(lines[i] ?? '') && !((lines[i] ?? '').includes('|') && isTableSep(lines[i + 1] ?? ''))) {
      buf.push(lines[i++] ?? '');
    }
    out.push(`<p>${buf.map(inline).join('<br>')}</p>`);
  }

  return out.join('');
}
