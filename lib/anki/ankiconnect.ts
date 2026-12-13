/**
 * Minimal AnkiConnect client (https://foosoft.net/projects/anki-connect/).
 * It talks through an injected "transport" so the same code works from Electron
 * (requests go through the main process, which avoids CORS) and from tests.
 */

export interface AnkiResponse {
  result: any;
  error: string | null;
  /** Set by transports when Anki could not be reached at all. */
  unreachable?: boolean;
}

export type AnkiTransport = (action: string, params?: Record<string, any>) => Promise<AnkiResponse>;

export class AnkiError extends Error {
  constructor(message: string, public readonly unreachable = false) {
    super(message);
    this.name = 'AnkiError';
  }
}

export const ANKI_CONNECT_URL = 'http://127.0.0.1:8765';
export const ANKI_CONNECT_VERSION = 6;
export const UNREACHABLE_MESSAGE =
  'Could not reach Anki. Open Anki and make sure the AnkiConnect add-on (code 2055492159) is installed.';

/** Direct fetch transport. Only works where CORS allows it (Node, or a configured AnkiConnect). */
export function fetchTransport(url = ANKI_CONNECT_URL): AnkiTransport {
  return async (action, params) => {
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, version: ANKI_CONNECT_VERSION, params: params ?? {} }),
      });
      return (await res.json()) as AnkiResponse;
    } catch {
      return { result: null, error: UNREACHABLE_MESSAGE, unreachable: true };
    }
  };
}

/** Uses the Electron main process when available (no CORS), otherwise falls back to fetch. */
export function defaultTransport(): AnkiTransport {
  const api = typeof window !== 'undefined' ? (window as any).electronAPI : undefined;
  if (api?.ankiInvoke) {
    return async (action, params) => {
      try {
        return (await api.ankiInvoke({ action, params: params ?? {} })) as AnkiResponse;
      } catch {
        return { result: null, error: UNREACHABLE_MESSAGE, unreachable: true };
      }
    };
  }
  return fetchTransport();
}

export interface AnkiNoteInfo {
  noteId: number;
  modelName: string;
  tags: string[];
  fields: Record<string, { value: string; order: number }>;
  cards: number[];
}

export interface NewAnkiNote {
  deckName: string;
  modelName: string;
  fields: Record<string, string>;
  tags: string[];
  options?: { allowDuplicate?: boolean };
}

export class AnkiConnect {
  constructor(private readonly transport: AnkiTransport = defaultTransport()) {}

  async invoke<T = any>(action: string, params?: Record<string, any>): Promise<T> {
    const res = await this.transport(action, params);
    if (res.error) throw new AnkiError(res.error, !!res.unreachable);
    return res.result as T;
  }

  version() {
    return this.invoke<number>('version');
  }
  deckNames() {
    return this.invoke<string[]>('deckNames');
  }
  createDeck(deck: string) {
    return this.invoke<number>('createDeck', { deck });
  }
  findCards(query: string) {
    return this.invoke<number[]>('findCards', { query });
  }
  /** AnkiConnect requires cardsToo, so only call this for decks already known to hold no cards. */
  deleteDecks(decks: string[]) {
    return this.invoke('deleteDecks', { decks, cardsToo: true });
  }
  modelNames() {
    return this.invoke<string[]>('modelNames');
  }
  createModel(params: {
    modelName: string;
    inOrderFields: string[];
    css?: string;
    cardTemplates: { Name: string; Front: string; Back: string }[];
  }) {
    return this.invoke('createModel', { isCloze: false, ...params });
  }
  storeMediaFile(filename: string, source: { data?: string; url?: string }) {
    return this.invoke<string>('storeMediaFile', { filename, ...source });
  }
  addNotes(notes: NewAnkiNote[]) {
    return this.invoke<(number | null)[]>('addNotes', { notes });
  }
  updateNoteFields(id: number, fields: Record<string, string>) {
    return this.invoke('updateNoteFields', { note: { id, fields } });
  }
  deleteNotes(notes: number[]) {
    return this.invoke('deleteNotes', { notes });
  }
  findNotes(query: string) {
    return this.invoke<number[]>('findNotes', { query });
  }
  notesInfo(notes: number[]) {
    return this.invoke<AnkiNoteInfo[]>('notesInfo', { notes });
  }
  cardsInfo(cards: number[]) {
    return this.invoke<{ cardId: number; deckName: string }[]>('cardsInfo', { cards });
  }
  changeDeck(cards: number[], deck: string) {
    return this.invoke('changeDeck', { cards, deck });
  }
  addTags(notes: number[], tags: string) {
    return this.invoke('addTags', { notes, tags });
  }
  removeTags(notes: number[], tags: string) {
    return this.invoke('removeTags', { notes, tags });
  }
}

export interface AnkiStatus {
  connected: boolean;
  version?: number;
  error?: string;
}

/** Quick check used by the UI before syncing. Never throws. */
export async function checkAnki(client: AnkiConnect): Promise<AnkiStatus> {
  try {
    const version = await client.version();
    return { connected: true, version };
  } catch (e) {
    return { connected: false, error: e instanceof Error ? e.message : String(e) };
  }
}
