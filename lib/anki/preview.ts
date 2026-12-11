import katex from 'katex';
import type { AnkiMedia } from './cards';

function unescapeHtml(text: string): string {
  return text
    .replace(/&quot;/g, '"')
    .replace(/&gt;/g, '>')
    .replace(/&lt;/g, '<')
    .replace(/&amp;/g, '&');
}

const EXT_MIME: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml', bmp: 'image/bmp' };

function mediaSrc(m: AnkiMedia): string {
  if (m.url) return m.url.replace(/"/g, '%22');
  const ext = m.filename.split('.').pop()?.toLowerCase() ?? 'png';
  return `data:${EXT_MIME[ext] ?? 'image/png'};base64,${m.data ?? ''}`;
}

/**
 * Render a card field (the HTML Sophia sends to Anki) for on-screen preview:
 * Anki's `\( \)` / `\[ \]` math is typeset with KaTeX and image filenames are swapped for the real image data.
 * The input is already escaped by the card builder, so only KaTeX output and image sources are added.
 */
export function renderAnkiHtml(html: string, media: AnkiMedia[] = []): string {
  let out = html.replace(/\\\[([\s\S]+?)\\\]|\\\(([\s\S]+?)\\\)/g, (_m, display: string | undefined, inline: string | undefined) => {
    const latex = unescapeHtml((display ?? inline ?? '').trim());
    try {
      return katex.renderToString(latex, { displayMode: display !== undefined, throwOnError: false });
    } catch {
      return latex.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] as string));
    }
  });
  for (const m of media) {
    out = out.split(`src="${m.filename}"`).join(`src="${mediaSrc(m)}"`);
  }
  return out;
}
