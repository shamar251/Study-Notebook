import { AnkiConnect } from '../lib/anki/ankiconnect';
import { findStrandedNotes, removeEmptyDecks } from '../lib/anki/sync';

function fakeAnki(decks: Record<string, number>) {
  const deleted: string[] = [];
  const client = new AnkiConnect(async (action, params: any) => {
    if (action === 'deckNames') return { result: Object.keys(decks), error: null };
    if (action === 'findCards') {
      const name = params.query.slice('deck:"'.length, -1).replace(/\\(.)/g, '$1');
      const total = Object.entries(decks)
        .filter(([d]) => d === name || d.startsWith(`${name}::`))
        .reduce((sum, [, n]) => sum + n, 0);
      return { result: Array(total).fill(1), error: null };
    }
    if (action === 'deleteDecks') { deleted.push(...params.decks); return { result: null, error: null }; }
    return { result: null, error: `unexpected ${action}` };
  });
  return { client, deleted };
}

describe('removeEmptyDecks', () => {
  it('removes empty branches and keeps anything holding cards', async () => {
    const { client, deleted } = fakeAnki({
      Sophia: 0,
      'Sophia::00-Tasks': 0,
      'Sophia::00-Tasks::Movies': 0,
      'Sophia::Career': 0,
      'Sophia::Career::Flash_Code': 3,
      'Sophia::Career::Old': 0,
      'Other::Empty': 0,
    });
    await expect(removeEmptyDecks(client, 'Sophia')).resolves.toBe(3);
    expect(deleted).toEqual(['Sophia::00-Tasks', 'Sophia::Career::Old']);
  });
});

describe('findStrandedNotes', () => {
  const card = (id: number, noteId: string) => ({
    noteId: id,
    modelName: 'Sophia',
    cards: [id],
    tags: [],
    fields: { SophiaId: { value: `${noteId}:${id}` }, NoteId: { value: noteId } },
  });
  const client = new AnkiConnect(async (action) => {
    if (action === 'findNotes') return { result: [1, 2], error: null };
    if (action === 'notesInfo') return { result: [card(1, 'note-live'), card(2, 'note-gone')], error: null };
    return { result: [], error: null };
  });

  it('returns only cards whose note is gone', async () => {
    const left = await findStrandedNotes(client, new Set(['note-live']));
    expect(left.map(e => e.ankiNoteId)).toEqual([2]);
  });

  it('offers nothing when the library is empty', async () => {
    await expect(findStrandedNotes(client, new Set())).resolves.toEqual([]);
  });
});
