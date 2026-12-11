import { useEffect, useRef } from 'react';
import type { Note, Folder } from '@/lib/db';
import { AnkiError } from '@/lib/anki/ankiconnect';
import { loadAnkiSettings } from '@/lib/anki/settings';
import { syncNotes } from '@/lib/anki/service';
import { useToast } from '@/components/ui/use-toast';

const DEBOUNCE_MS = 4000;
const WARN_EVERY_MS = 10 * 60 * 1000;

/**
 * Syncs a note to Anki a few seconds after it was last edited.
 * Switching notes doesn't cancel a pending sync, and nothing happens when auto-sync is off or Anki isn't running.
 */
export function useAnkiAutoSync(note: Note | null, folders: Folder[]) {
  const { toast } = useToast();
  const lastSeen = useRef<{ id: string; updatedAt: number } | null>(null);
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const foldersRef = useRef(folders);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const lastWarning = useRef(0);
  foldersRef.current = folders;

  useEffect(() => {
    if (!note) {
      lastSeen.current = null;
      return;
    }
    const prev = lastSeen.current;
    lastSeen.current = { id: note.id, updatedAt: note.updatedAt };
    // Only react to edits of the note that is already open, not to opening a note.
    if (!prev || prev.id !== note.id || prev.updatedAt === note.updatedAt) return;
    if (!loadAnkiSettings().autoSync) return;

    const existing = timers.current.get(note.id);
    if (existing) clearTimeout(existing);

    timers.current.set(
      note.id,
      setTimeout(() => {
        timers.current.delete(note.id);
        const settings = loadAnkiSettings();
        if (!settings.autoSync) return;
        queue.current = queue.current.then(async () => {
          try {
            const res = await syncNotes([note], foldersRef.current, settings);
            if (res.errors.length > 0) console.warn('[Anki] some cards failed to sync:', res.errors);
          } catch (e) {
            const unreachable = e instanceof AnkiError && e.unreachable;
            const now = Date.now();
            if (now - lastWarning.current > WARN_EVERY_MS) {
              lastWarning.current = now;
              toast({
                title: unreachable ? 'Anki sync paused' : 'Anki sync failed',
                description: unreachable
                  ? "Anki isn't reachable. Open Anki with AnkiConnect installed and edits will sync again."
                  : e instanceof Error ? e.message : String(e),
                variant: unreachable ? 'default' : 'destructive',
              });
            }
          }
        });
      }, DEBOUNCE_MS)
    );
  }, [note?.id, note?.updatedAt]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const pending = timers.current;
    return () => pending.forEach(t => clearTimeout(t));
  }, []);
}
