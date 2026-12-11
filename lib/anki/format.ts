/**
 * Small, dependency-free helpers for turning block content into Anki-ready HTML.
 */

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Escape plain text and keep line breaks. */
function plainToHtml(text: string): string {
  return escapeHtml(text).replace(/\r?\n/g, '<br>');
}

/**
 * Convert block text to Anki HTML.
 * - Blocks flagged `math` are treated as one LaTeX expression and wrapped in Anki's `\( \)`.
 * - Otherwise `$...$` / `$$...$$` segments become inline / display math. A `$` that is padded
 *   with whitespace ("costs $5 and $6") is treated as a literal dollar sign.
 */
export function textToHtml(text: string, math?: boolean): string {
  const trimmed = (text ?? '').trim();
  if (!trimmed) return '';

  if (math) {
    const latex = trimmed.replace(/^\$+/, '').replace(/\$+$/, '').trim();
    return `\\(${escapeHtml(latex)}\\)`;
  }

  const re = /\$\$([\s\S]+?)\$\$|\$(?=\S)([^$\n]*?\S)\$/g;
  let out = '';
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(trimmed)) !== null) {
    out += plainToHtml(trimmed.slice(last, m.index));
    if (m[1] !== undefined) out += `\\[${escapeHtml(m[1].trim())}\\]`;
    else out += `\\(${escapeHtml(m[2])}\\)`;
    last = m.index + m[0].length;
  }
  out += plainToHtml(trimmed.slice(last));
  return out;
}

/** 32-bit FNV-1a hash as 8 hex chars. Stable and fast; not cryptographic. */
export function fnv1a(input: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

export interface ParsedImage {
  filename: string;
  /** base64 payload (no data: prefix) for data URLs */
  data?: string;
  /** remote location for http(s) images */
  url?: string;
}

const MIME_EXT: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/svg+xml': 'svg',
  'image/bmp': 'bmp',
};

/**
 * Turn a block's image value (a pasted data URL or an http(s) URL) into a media file
 * description. The filename is derived from the content so identical images share a
 * file and changed images get a new one. Returns null for anything unusable.
 */
export function parseImage(src: string | undefined | null): ParsedImage | null {
  if (!src || typeof src !== 'string') return null;
  const value = src.trim();

  const dataMatch = /^data:(image\/[a-z0-9.+-]+);base64,([\s\S]+)$/i.exec(value);
  if (dataMatch) {
    const ext = MIME_EXT[dataMatch[1].toLowerCase()] ?? 'png';
    const data = dataMatch[2].replace(/\s+/g, '');
    return { filename: `sophia-${fnv1a(data)}${data.length.toString(16)}.${ext}`, data };
  }

  if (/^https?:\/\//i.test(value)) {
    const ext = /\.(png|jpe?g|gif|webp|svg|bmp)(?:[?#]|$)/i.exec(value)?.[1]?.toLowerCase().replace('jpeg', 'jpg') ?? 'png';
    return { filename: `sophia-${fnv1a(value)}.${ext}`, url: value };
  }

  return null;
}
