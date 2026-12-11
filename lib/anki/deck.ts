import type { Folder } from '@/lib/db';

export interface DeckOptions {
  /** Top-level Anki deck that holds everything Sophia creates. */
  root?: string;
  /** 'note' gives one deck per note; 'folder' stops at the note's folder. */
  granularity?: 'note' | 'folder';
}

const SEP = '::';

/** Anki uses "::" for nesting, so a name can't contain it (or quotes). */
export function sanitizeDeckPart(name: string | undefined | null): string {
  const cleaned = (name ?? '')
    .replace(/:+/g, '-')
    .replace(/["\\]/g, '')
    .replace(/[\u0000-\u001f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned || 'Untitled';
}

/** Anki tags can't contain spaces. */
export function sanitizeTag(text: string | undefined | null): string {
  return (text ?? '')
    .trim()
    .replace(/\s+/g, '_')
    .replace(/[^\p{L}\p{N}_\-]/gu, '');
}

/** Folder names from the top-level folder down to `folderId`. */
export function folderChain(folderId: string | undefined | null, folders: Pick<Folder, 'id' | 'name' | 'parentId'>[]): string[] {
  const byId = new Map(folders.map(f => [f.id, f]));
  const chain: string[] = [];
  const seen = new Set<string>();
  let current = folderId ? byId.get(folderId) : undefined;
  while (current && !seen.has(current.id)) {
    seen.add(current.id);
    chain.unshift(current.name);
    current = current.parentId ? byId.get(current.parentId) : undefined;
  }
  return chain;
}

/** e.g. "Sophia::01-Books::Eye Witness - Ocean" */
export function deckNameForNote(
  note: { title: string; folderId?: string },
  folders: Pick<Folder, 'id' | 'name' | 'parentId'>[],
  options: DeckOptions = {}
): string {
  const { root = 'Sophia', granularity = 'note' } = options;
  const parts = [root, ...folderChain(note.folderId, folders)];
  if (granularity === 'note') parts.push(note.title);
  return parts.map(sanitizeDeckPart).join(SEP);
}
