import type { Block, Folder } from '@/lib/db';
import { AnkiConnect } from './ankiconnect';
import { blocksToCards, isExcludedFromAnki, type AnkiCard } from './cards';
import { deckNameForNote } from './deck';
import type { AnkiSettings } from './settings';
import { syncCards, type DesiredCard, type SyncResult } from './sync';

type NoteLike = { id: string; title: string; folderId?: string; blocks: Block[] };
type FolderLike = Pick<Folder, 'id' | 'name' | 'parentId'>;

export interface NoteCards<N extends NoteLike = NoteLike> {
  note: N;
  cards: DesiredCard[];
  /** WHO blocks the user has switched off for Anki. */
  excluded: Block[];
}

/** Cards (with their target deck) for each note, plus which blocks were skipped on purpose. */
export function buildNoteCards<N extends NoteLike>(notes: N[], folders: FolderLike[], settings: AnkiSettings): NoteCards<N>[] {
  return notes.map(note => {
    const deck = deckNameForNote(note, folders, { root: settings.rootDeck, granularity: settings.granularity });
    return {
      note,
      cards: blocksToCards(note).map((card: AnkiCard) => ({ card, deck })),
      excluded: (note.blocks ?? []).filter(b => b.type === 'who' && isExcludedFromAnki(b)),
    };
  });
}

export function flattenDesired(groups: NoteCards<any>[]): { desired: DesiredCard[]; scope: string[] } {
  return { desired: groups.flatMap(g => g.cards), scope: groups.map(g => g.note.id) };
}

/** Build and sync the cards for the given notes. */
export async function syncNotes(
  notes: NoteLike[],
  folders: FolderLike[],
  settings: AnkiSettings,
  client: AnkiConnect = new AnkiConnect()
): Promise<SyncResult> {
  const { desired, scope } = flattenDesired(buildNoteCards(notes, folders, settings));
  return syncCards(client, desired, scope, { orphans: settings.orphans, root: settings.rootDeck });
}
