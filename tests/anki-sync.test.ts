import { AnkiConnect, AnkiError, checkAnki, type AnkiResponse, type AnkiTransport } from '@/lib/anki/ankiconnect';
import { MODEL_NAME, ORPHAN_TAG, findStrandedNotes, planSync, syncCards, type DesiredCard, type ExistingNote } from '@/lib/anki/sync';
import { blocksToCards } from '@/lib/anki/cards';

/** In-memory stand-in for AnkiConnect, with just enough behaviour to test sync. */
class FakeAnki {
  models = new Set<string>();
  decks = new Set<string>(['Default']);
  media = new Map<string, any>();
  notes = new Map<number, { id: number; deck: string; model: string; fields: Record<string, string>; tags: string[]; cards: number[] }>();
  calls: string[] = [];
  down = false;
  rejectFronts = new Set<string>();
  private nextId = 1000;

  transport: AnkiTransport = async (action, params = {}) => {
    this.calls.push(action);
    if (this.down) return { result: null, error: 'Could not reach Anki', unreachable: true };
    try {
      return { result: this.handle(action, params), error: null };
    } catch (e: any) {
      return { result: null, error: e.message } as AnkiResponse;
    }
  };

  writes() {
    const reads = new Set(['version', 'modelNames', 'findNotes', 'notesInfo', 'cardsInfo', 'deckNames']);
    return this.calls.filter(c => !reads.has(c));
  }

  private handle(action: string, p: any): any {
    switch (action) {
      case 'version': return 6;
      case 'modelNames': return [...this.models];
      case 'createModel': this.models.add(p.modelName); return {};
      case 'deckNames': return [...this.decks];
      case 'createDeck': this.decks.add(p.deck); return 1;
      case 'storeMediaFile': this.media.set(p.filename, p); return p.filename;
      case 'addNotes':
        return p.notes.map((n: any) => {
          if (this.rejectFronts.has(n.fields.Front)) return null;
          const id = this.nextId++;
          this.notes.set(id, { id, deck: n.deckName, model: n.modelName, fields: { ...n.fields }, tags: [...n.tags], cards: [id + 5000] });
          return id;
        });
      case 'findNotes': {
        // `note:"Model" "deck:Root"`: the deck term also matches subdecks, as in Anki.
        const [, model, root] = /^note:"(.*)" "deck:(.*)"$/.exec(p.query)!;
        const deck = root.replace(/\\(.)/g, '$1');
        return [...this.notes.values()].filter(n => n.model === model && (n.deck === deck || n.deck.startsWith(`${deck}::`))).map(n => n.id);
      }
      case 'notesInfo':
        return p.notes.map((id: number) => {
          const n = this.notes.get(id)!;
          return {
            noteId: id, modelName: n.model, tags: n.tags, cards: n.cards,
            fields: Object.fromEntries(Object.entries(n.fields).map(([k, v], i) => [k, { value: v, order: i }])),
          };
        });
      case 'cardsInfo':
        return p.cards.map((cardId: number) => ({ cardId, deckName: [...this.notes.values()].find(n => n.cards.includes(cardId))!.deck }));
      case 'updateNoteFields': Object.assign(this.notes.get(p.note.id)!.fields, p.note.fields); return null;
      case 'changeDeck':
        for (const n of this.notes.values()) if (n.cards.some(c => p.cards.includes(c))) n.deck = p.deck;
        return null;
      case 'addTags': for (const id of p.notes) { const n = this.notes.get(id)!; for (const t of p.tags.split(' ')) if (!n.tags.includes(t)) n.tags.push(t); } return null;
      case 'removeTags': for (const id of p.notes) { const n = this.notes.get(id)!; n.tags = n.tags.filter(t => !p.tags.split(' ').includes(t)); } return null;
      case 'deleteNotes': for (const id of p.notes) this.notes.delete(id); return null;
      default: throw new Error(`unsupported action ${action}`);
    }
  }

  byId(sophiaId: string) {
    return [...this.notes.values()].find(n => n.fields.SophiaId === sophiaId);
  }
}

let counter = 0;
const now = new Date();
const b = (type: string, content: string, extra: any = {}): any => ({ id: extra.id ?? `${type}${++counter}`, type, content, createdAt: now, lastModified: now, sortOrder: counter, ...extra });

function noteWith(whatText: string, extraWhats: string[] = []) {
  const whats = [b('what', whatText, { id: 'w1' }), ...extraWhats.map((t, i) => b('what', t, { id: `w${i + 2}` }))];
  const who = b('who', 'Seawater', { id: 'who', linkedBlockIds: whats.map(w => w.id) });
  return { id: 'note1', title: 'Ocean', blocks: [who, ...whats] };
}
const desiredFor = (note: any, deck = 'Sophia::Books::Ocean'): DesiredCard[] => blocksToCards(note).map(card => ({ card, deck }));

describe('syncCards', () => {
  it('creates the model, decks and notes on first sync', async () => {
    const anki = new FakeAnki();
    const res = await syncCards(new AnkiConnect(anki.transport), desiredFor(noteWith('Salt water', ['Covers 71%'])), ['note1']);
    expect(res).toMatchObject({ added: 2, updated: 0, errors: [] });
    expect(anki.models.has(MODEL_NAME)).toBe(true);
    expect(anki.decks.has('Sophia::Books::Ocean')).toBe(true);
    expect(anki.notes.size).toBe(2); // two answers share a front and are both kept
    expect(anki.byId('note1:who:w1')?.fields).toMatchObject({ Front: 'Seawater', Back: 'Salt water', NoteId: 'note1' });
    expect(anki.byId('note1:who:w1')?.tags).toEqual(['sophia', 'Ocean']);
  });

  it('is idempotent: a second sync writes nothing', async () => {
    const anki = new FakeAnki();
    const client = new AnkiConnect(anki.transport);
    const desired = desiredFor(noteWith('Salt water'));
    await syncCards(client, desired, ['note1']);
    anki.calls = [];
    const res = await syncCards(client, desired, ['note1']);
    expect(res).toMatchObject({ added: 0, updated: 0, moved: 0, unchanged: 1, errors: [] });
    expect(anki.writes()).toEqual([]);
  });

  it('updates the same Anki note when text changes', async () => {
    const anki = new FakeAnki();
    const client = new AnkiConnect(anki.transport);
    await syncCards(client, desiredFor(noteWith('Salt water')), ['note1']);
    const idBefore = anki.byId('note1:who:w1')!.id;
    const res = await syncCards(client, desiredFor(noteWith('Water with dissolved salt')), ['note1']);
    expect(res).toMatchObject({ added: 0, updated: 1 });
    expect(anki.notes.size).toBe(1);
    expect(anki.byId('note1:who:w1')).toMatchObject({ id: idBefore, fields: { Back: 'Water with dissolved salt' } });
  });

  it('moves cards when the deck changes', async () => {
    const anki = new FakeAnki();
    const client = new AnkiConnect(anki.transport);
    await syncCards(client, desiredFor(noteWith('x'), 'Sophia::A'), ['note1']);
    const res = await syncCards(client, desiredFor(noteWith('x'), 'Sophia::B'), ['note1']);
    expect(res.moved).toBe(1);
    expect(anki.byId('note1:who:w1')?.deck).toBe('Sophia::B');
  });

  it('keeps cards whose block disappeared, tagged, and restores them if they return', async () => {
    const anki = new FakeAnki();
    const client = new AnkiConnect(anki.transport);
    await syncCards(client, desiredFor(noteWith('one', ['two'])), ['note1']);
    let res = await syncCards(client, desiredFor(noteWith('one')), ['note1']);
    expect(res).toMatchObject({ orphaned: 1, deleted: 0 });
    expect(anki.notes.size).toBe(2);
    expect(anki.byId('note1:who:w2')?.tags).toContain(ORPHAN_TAG);

    res = await syncCards(client, desiredFor(noteWith('one')), ['note1']);
    expect(res.orphaned).toBe(0); // already tagged, nothing to do

    res = await syncCards(client, desiredFor(noteWith('one', ['two'])), ['note1']);
    expect(res.restored).toBe(1);
    expect(anki.byId('note1:who:w2')?.tags).not.toContain(ORPHAN_TAG);
  });

  it('deletes removed cards when asked to', async () => {
    const anki = new FakeAnki();
    const client = new AnkiConnect(anki.transport);
    await syncCards(client, desiredFor(noteWith('one', ['two'])), ['note1']);
    const res = await syncCards(client, desiredFor(noteWith('one')), ['note1'], { orphans: 'delete' });
    expect(res.deleted).toBe(1);
    expect(anki.notes.size).toBe(1);
  });

  it('treats a note with no cards left as in scope', async () => {
    const anki = new FakeAnki();
    const client = new AnkiConnect(anki.transport);
    await syncCards(client, desiredFor(noteWith('one')), ['note1']);
    const res = await syncCards(client, [], ['note1']);
    expect(res.orphaned).toBe(1);
  });

  it('never touches cards from notes outside the synced scope', async () => {
    const anki = new FakeAnki();
    const client = new AnkiConnect(anki.transport);
    const other = { ...noteWith('other'), id: 'note2' };
    await syncCards(client, desiredFor(other), ['note2']);
    await syncCards(client, desiredFor(noteWith('mine')), ['note1']);
    expect(anki.notes.size).toBe(2);
    expect([...anki.notes.values()].every(n => !n.tags.includes(ORPHAN_TAG))).toBe(true);
  });

  it('uploads images once and before adding notes', async () => {
    const anki = new FakeAnki();
    const note = noteWith('x');
    note.blocks[0].image = 'data:image/png;base64,iVBORw0KGgo=';
    note.blocks.push(b('what', 'y', { id: 'w9' }));
    note.blocks[0].linkedBlockIds.push('w9');
    await syncCards(new AnkiConnect(anki.transport), desiredFor(note), ['note1']);
    expect(anki.media.size).toBe(1);
    expect(anki.calls.indexOf('storeMediaFile')).toBeLessThan(anki.calls.indexOf('addNotes'));
  });

  it('reports a rejected card but still syncs the rest', async () => {
    const anki = new FakeAnki();
    anki.rejectFronts.add('Seawater');
    const note = noteWith('one');
    note.blocks.push(b('who', 'Lake', { id: 'lake', linkedBlockIds: ['w5'] }), b('what', 'Fresh', { id: 'w5' }));
    const res = await syncCards(new AnkiConnect(anki.transport), desiredFor(note), ['note1']);
    expect(res.added).toBe(1);
    expect(res.errors).toHaveLength(1);
    expect(res.errors[0]).toContain('note1:who:w1');
  });

  it('throws a clear error when Anki is not running', async () => {
    const anki = new FakeAnki();
    anki.down = true;
    await expect(syncCards(new AnkiConnect(anki.transport), desiredFor(noteWith('x')), ['note1'])).rejects.toBeInstanceOf(AnkiError);
    const status = await checkAnki(new AnkiConnect(anki.transport));
    expect(status.connected).toBe(false);
    anki.down = false;
    expect(await checkAnki(new AnkiConnect(anki.transport))).toEqual({ connected: true, version: 6 });
  });
});

describe('planSync', () => {
  const card = (id: string, hash = 'h1') => ({ card: { id, hash, tags: ['sophia'], noteId: 'n' } as any, deck: 'D' });
  const existing = (sophiaId: string, over: Partial<ExistingNote> = {}): ExistingNote => ({
    ankiNoteId: 1, sophiaId, noteId: 'n', hash: 'h1', deck: 'D', tags: ['sophia'], cardIds: [10], ...over,
  });

  it('ignores duplicate Anki notes for one id and repeated desired ids', () => {
    const plan = planSync([card('a'), card('a')], [existing('a'), existing('a', { ankiNoteId: 2 })], ['n']);
    expect(plan.unchanged).toBe(1);
    expect(plan.add).toHaveLength(0);
  });

  it('adds missing tags without removing others', () => {
    const plan = planSync([card('a')], [existing('a', { tags: ['mine'] })], ['n']);
    expect(plan.addTags[0].tags).toEqual(['sophia']);
  });
});

describe('root deck boundary', () => {
  it('never changes or deletes Sophia cards outside the root deck', async () => {
    const anki = new FakeAnki();
    const client = new AnkiConnect(anki.transport);
    await syncCards(client, desiredFor(noteWith('one', ['two']), 'Mac_Sophia::Books::Ocean'), ['note1'], { root: 'Mac_Sophia' });
    const before = JSON.stringify([...anki.notes.values()]);

    const res = await syncCards(client, [], ['note1'], { orphans: 'delete', root: 'Sophia' });
    expect(res).toMatchObject({ deleted: 0, orphaned: 0, moved: 0 });
    await expect(findStrandedNotes(client, new Set(['other']), 'Sophia')).resolves.toEqual([]);
    expect(JSON.stringify([...anki.notes.values()])).toBe(before);
  });
});
