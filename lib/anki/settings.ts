export interface AnkiSettings {
  /** Top-level Anki deck that holds everything Sophia creates. */
  rootDeck: string;
  /** One deck per note, or one per folder. */
  granularity: 'note' | 'folder';
  /** What happens to Anki cards whose block no longer exists. */
  orphans: 'tag' | 'delete';
  /** Sync a note shortly after you stop editing it (only when Anki is reachable). */
  autoSync: boolean;
}

export const DEFAULT_ANKI_SETTINGS: AnkiSettings = {
  rootDeck: 'Sophia',
  granularity: 'note',
  orphans: 'tag',
  autoSync: true,
};

const KEY = 'anki-settings';
export const ANKI_SETTINGS_EVENT = 'anki-settings-changed';

export function loadAnkiSettings(): AnkiSettings {
  if (typeof window === 'undefined') return { ...DEFAULT_ANKI_SETTINGS };
  try {
    const raw = window.localStorage.getItem(KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return {
      rootDeck: typeof parsed.rootDeck === 'string' && parsed.rootDeck.trim() ? parsed.rootDeck.trim() : DEFAULT_ANKI_SETTINGS.rootDeck,
      granularity: parsed.granularity === 'folder' ? 'folder' : 'note',
      orphans: parsed.orphans === 'delete' ? 'delete' : 'tag',
      autoSync: typeof parsed.autoSync === 'boolean' ? parsed.autoSync : DEFAULT_ANKI_SETTINGS.autoSync,
    };
  } catch {
    return { ...DEFAULT_ANKI_SETTINGS };
  }
}

export function saveAnkiSettings(settings: AnkiSettings): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(KEY, JSON.stringify(settings));
    window.dispatchEvent(new Event(ANKI_SETTINGS_EVENT));
  } catch {
    // storage unavailable; settings simply won't persist
  }
}
