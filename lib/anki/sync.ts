import type { AnkiCard } from './cards';
import { sanitizeDeckPart } from './deck';
import { AnkiConnect, AnkiError, type NewAnkiNote } from './ankiconnect';

/** Anki note type Sophia creates and manages. */
export const MODEL_NAME = 'Sophia';
export const MODEL_FIELDS = ['Front', 'Back', 'SophiaId', 'NoteId', 'Hash'] as const;
/** Added to Anki notes whose source block no longer produces a card (when orphans = 'tag'). */
export const ORPHAN_TAG = 'sophia_removed';

const MODEL_CSS = `.card { font-family: arial; font-size: 20px; text-align: center; color: black; background-color: white; }
ol { display: inline-block; text-align: left; }
img { max-width: 100%; }`;

export interface DesiredCard {
  card: AnkiCard;
  deck: string;
}

export interface ExistingNote {
  ankiNoteId: number;
  sophiaId: string;
  noteId: string;
  hash: string;
  deck: string;
  tags: string[];
  cardIds: number[];
}

export interface SyncOptions {
  /**
   * What to do with Anki notes whose block no longer makes a card.
   * 'tag' (default) keeps the note and its review history and tags it `sophia_removed`;
   * 'delete' removes it.
   */
  orphans?: 'tag' | 'delete';
  /** Sophia's root deck. Cards anywhere else are never read, changed or deleted. */
  root?: string;
}

export interface SyncPlan {
  add: DesiredCard[];
  update: { existing: ExistingNote; desired: DesiredCard }[];
  move: { existing: ExistingNote; deck: string }[];
  addTags: { existing: ExistingNote; tags: string[] }[];
  restore: ExistingNote[];
  orphanTag: ExistingNote[];
  orphanDelete: ExistingNote[];
  unchanged: number;
}

export interface SyncResult {
  added: number;
  updated: number;
  moved: number;
  restored: number;
  orphaned: number;
  deleted: number;
  unchanged: number;
  errors: string[];
}

export function emptyPlan(): SyncPlan {
  return { add: [], update: [], move: [], addTags: [], restore: [], orphanTag: [], orphanDelete: [], unchanged: 0 };
}

/**
 * Work out what has to change in Anki. Pure: no network.
 *
 * `scopeNoteIds` is the set of Sophia notes being synced. Only Anki notes that belong to those
 * notes can be orphaned, so syncing one note never touches cards from another.
 */
export function planSync(
  desired: DesiredCard[],
  existing: ExistingNote[],
  scopeNoteIds: Iterable<string>,
  options: SyncOptions = {}
): SyncPlan {
  const orphans = options.orphans ?? 'tag';
  const scope = new Set(scopeNoteIds);
  const plan = emptyPlan();

  const bySophiaId = new Map<string, ExistingNote>();
  for (const e of existing) if (!bySophiaId.has(e.sophiaId)) bySophiaId.set(e.sophiaId, e);

  const wanted = new Set<string>();
  for (const d of desired) {
    if (wanted.has(d.card.id)) continue; // ids are unique per note; ignore accidental repeats
    wanted.add(d.card.id);

    const found = bySophiaId.get(d.card.id);
    if (!found) {
      plan.add.push(d);
      continue;
    }

    let changed = false;
    if (found.hash !== d.card.hash) {
      plan.update.push({ existing: found, desired: d });
      changed = true;
    }
    if (found.deck !== d.deck) {
      plan.move.push({ existing: found, deck: d.deck });
      changed = true;
    }
    const missing = d.card.tags.filter(t => !found.tags.includes(t));
    if (missing.length > 0) {
      plan.addTags.push({ existing: found, tags: missing });
      changed = true;
    }
    if (found.tags.includes(ORPHAN_TAG)) {
      plan.restore.push(found);
      changed = true;
    }
    if (!changed) plan.unchanged++;
  }

  for (const e of bySophiaId.values()) {
    if (!scope.has(e.noteId) || wanted.has(e.sophiaId)) continue;
    if (orphans === 'delete') plan.orphanDelete.push(e);
    else if (!e.tags.includes(ORPHAN_TAG)) plan.orphanTag.push(e);
    else plan.unchanged++;
  }

  return plan;
}

export function planIsEmpty(plan: SyncPlan): boolean {
  return (
    plan.add.length + plan.update.length + plan.move.length + plan.addTags.length +
      plan.restore.length + plan.orphanTag.length + plan.orphanDelete.length === 0
  );
}

/** Create the Sophia note type if the collection doesn't have it yet. */
export async function ensureModel(client: AnkiConnect): Promise<void> {
  const models = await client.modelNames();
  if (models.includes(MODEL_NAME)) return;
  await client.createModel({
    modelName: MODEL_NAME,
    inOrderFields: [...MODEL_FIELDS],
    css: MODEL_CSS,
    cardTemplates: [
      { Name: 'Card 1', Front: '{{Front}}', Back: '{{FrontSide}}<hr id="answer">{{Back}}' },
    ],
  });
}

const CHUNK = 200;
function chunks<T>(items: T[], size = CHUNK): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/** A deck name inside a quoted Anki search, where these characters are still special. */
const searchDeck = (deck: string) => `"deck:${deck.replace(/[\\"*_]/g, '\\$&')}"`;

/**
 * Every Sophia note in the root deck or its subdecks, with its stored id, hash and deck.
 * Sophia notes elsewhere in the collection (another root, or moved out by hand) are left alone.
 */
export async function loadExisting(client: AnkiConnect, root = 'Sophia'): Promise<ExistingNote[]> {
  const ids = await client.findNotes(`note:"${MODEL_NAME}" ${searchDeck(sanitizeDeckPart(root))}`);
  if (ids.length === 0) return [];

  const infos = (await Promise.all(chunks(ids).map(c => client.notesInfo(c)))).flat();
  const firstCards = infos.map(i => i.cards?.[0]).filter((c): c is number => typeof c === 'number');
  const cardInfos = (await Promise.all(chunks(firstCards).map(c => client.cardsInfo(c)))).flat();
  const deckByCard = new Map(cardInfos.map(c => [c.cardId, c.deckName]));

  const out: ExistingNote[] = [];
  for (const info of infos) {
    if (info.modelName !== MODEL_NAME) continue;
    const field = (name: string) => info.fields?.[name]?.value ?? '';
    const sophiaId = field('SophiaId');
    if (!sophiaId) continue;
    out.push({
      ankiNoteId: info.noteId,
      sophiaId,
      noteId: field('NoteId'),
      hash: field('Hash'),
      deck: deckByCard.get(info.cards?.[0]) ?? '',
      tags: info.tags ?? [],
      cardIds: info.cards ?? [],
    });
  }
  return out;
}

function fieldsFor(card: AnkiCard) {
  return { Front: card.front, Back: card.back, SophiaId: card.id, NoteId: card.noteId, Hash: card.hash };
}

function emptyResult(): SyncResult {
  return { added: 0, updated: 0, moved: 0, restored: 0, orphaned: 0, deleted: 0, unchanged: 0, errors: [] };
}

/** Carry out a plan. A failure on one card is recorded and the rest continue; losing Anki stops everything. */
export async function applyPlan(client: AnkiConnect, plan: SyncPlan): Promise<SyncResult> {
  const result = emptyResult();
  result.unchanged = plan.unchanged;

  async function attempt(label: string, fn: () => Promise<unknown>): Promise<boolean> {
    try {
      await fn();
      return true;
    } catch (e) {
      if (e instanceof AnkiError && e.unreachable) throw e;
      result.errors.push(`${label}: ${e instanceof Error ? e.message : String(e)}`);
      return false;
    }
  }

  // Decks and media first, so notes can be added straight away.
  const decks = new Set<string>([...plan.add.map(d => d.deck), ...plan.update.map(u => u.desired.deck), ...plan.move.map(m => m.deck)]);
  for (const deck of decks) await attempt(`create deck "${deck}"`, () => client.createDeck(deck));

  const stored = new Set<string>();
  const needMedia = [...plan.add, ...plan.update.map(u => u.desired)].flatMap(d => d.card.media);
  for (const m of needMedia) {
    if (stored.has(m.filename)) continue;
    stored.add(m.filename);
    await attempt(`store image ${m.filename}`, () => client.storeMediaFile(m.filename, { data: m.data, url: m.url }));
  }

  // Add
  for (const batch of chunks(plan.add, 100)) {
    const notes: NewAnkiNote[] = batch.map(d => ({
      deckName: d.deck,
      modelName: MODEL_NAME,
      fields: fieldsFor(d.card),
      tags: d.card.tags,
      // Several answers to one WHO share a front, which Anki would otherwise reject as a duplicate.
      options: { allowDuplicate: true },
    }));
    try {
      const ids = await client.addNotes(notes);
      ids.forEach((id, i) => {
        if (id === null || id === undefined) result.errors.push(`add ${batch[i].card.id}: Anki rejected the note`);
        else result.added++;
      });
    } catch (e) {
      if (e instanceof AnkiError && e.unreachable) throw e;
      result.errors.push(`add cards: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  // Update changed content
  for (const { existing, desired } of plan.update) {
    const { Front, Back, Hash } = fieldsFor(desired.card);
    if (await attempt(`update ${desired.card.id}`, () => client.updateNoteFields(existing.ankiNoteId, { Front, Back, Hash }))) {
      result.updated++;
    }
  }

  // Move between decks
  for (const { existing, deck } of plan.move) {
    if (await attempt(`move ${existing.sophiaId}`, () => client.changeDeck(existing.cardIds, deck))) result.moved++;
  }

  for (const { existing, tags } of plan.addTags) {
    await attempt(`tag ${existing.sophiaId}`, () => client.addTags([existing.ankiNoteId], tags.join(' ')));
  }

  // Cards that came back
  if (plan.restore.length > 0) {
    if (await attempt('restore cards', () => client.removeTags(plan.restore.map(e => e.ankiNoteId), ORPHAN_TAG))) {
      result.restored += plan.restore.length;
    }
  }

  // Cards that went away
  if (plan.orphanTag.length > 0) {
    if (await attempt('tag removed cards', () => client.addTags(plan.orphanTag.map(e => e.ankiNoteId), ORPHAN_TAG))) {
      result.orphaned += plan.orphanTag.length;
    }
  }
  if (plan.orphanDelete.length > 0) {
    if (await attempt('delete removed cards', () => client.deleteNotes(plan.orphanDelete.map(e => e.ankiNoteId)))) {
      result.deleted += plan.orphanDelete.length;
    }
  }

  return result;
}

/**
 * Sync the given cards to Anki. Safe to run repeatedly: when nothing changed it only reads.
 * `scopeNoteIds` lists the Sophia notes covered by `desired` (include notes that now have zero cards).
 */
export async function syncCards(
  client: AnkiConnect,
  desired: DesiredCard[],
  scopeNoteIds: Iterable<string>,
  options: SyncOptions = {}
): Promise<SyncResult> {
  await ensureModel(client);
  const existing = await loadExisting(client, options.root);
  const plan = planSync(desired, existing, scopeNoteIds, options);
  if (planIsEmpty(plan)) {
    return { ...emptyResult(), unchanged: plan.unchanged };
  }
  return applyPlan(client, plan);
}

/**
 * Delete decks below `root` that hold no cards, such as those left behind when a folder is renamed,
 * moved or deleted. A deck with a card anywhere inside it is kept, and so is the root itself.
 */
export async function removeEmptyDecks(client: AnkiConnect, root: string): Promise<number> {
  const decks = (await client.deckNames())
    .filter(name => name.startsWith(`${root}::`))
    .sort((a, b) => a.split('::').length - b.split('::').length);
  const removed = new Set<string>();
  for (const deck of decks) {
    if (removed.has(deck)) continue;
    // A deck search also matches cards in its subdecks.
    if ((await client.findCards(searchDeck(deck))).length > 0) continue;
    await client.deleteDecks([deck]);
    decks.filter(d => d === deck || d.startsWith(`${deck}::`)).forEach(d => removed.add(d));
  }
  return removed.size;
}

/**
 * Sophia cards in Anki whose note is not among `liveNoteIds` (deleted or in the trash). Sync never
 * touches these, so they are only removed when the user asks. With no live notes at all this returns
 * nothing: an empty library is more likely a fresh install than a wish to delete every card.
 */
export async function findStrandedNotes(client: AnkiConnect, liveNoteIds: Set<string>, root = 'Sophia'): Promise<ExistingNote[]> {
  if (liveNoteIds.size === 0) return [];
  return (await loadExisting(client, root)).filter(e => e.noteId && !liveNoteIds.has(e.noteId));
}
