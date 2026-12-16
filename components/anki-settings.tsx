"use client"

import { useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import { Switch } from "@/components/ui/switch"
import { AnkiConnect, checkAnki, type AnkiStatus } from "@/lib/anki/ankiconnect"
import { loadAnkiSettings, saveAnkiSettings, type AnkiSettings } from "@/lib/anki/settings"
import { syncNotes } from "@/lib/anki/service"
import { db } from "@/lib/db"
import { findStrandedNotes, removeEmptyDecks } from "@/lib/anki/sync"
import { sanitizeDeckPart } from "@/lib/anki/deck"

export default function AnkiSettings() {
  const [settings, setSettings] = useState<AnkiSettings>(() => loadAnkiSettings())
  const [status, setStatus] = useState<AnkiStatus | null>(null)
  const [testing, setTesting] = useState(false)
  const [syncing, setSyncing] = useState(false)
  const [syncResult, setSyncResult] = useState<{ ok: boolean; text: string } | null>(null)

  useEffect(() => {
    setSettings(loadAnkiSettings())
  }, [])

  const update = (patch: Partial<AnkiSettings>) => {
    const next = { ...settings, ...patch }
    setSettings(next)
    saveAnkiSettings(next)
  }

  const syncAll = async () => {
    setSyncing(true)
    setStatus(null)
    setSyncResult(null)
    setStranded(null)
    setConfirming(false)
    try {
      const notes = (await db.notes.toArray()).filter(n => !n.deletedAt)
      const folders = await db.folders.toArray()
      const current = loadAnkiSettings()
      const client = new AnkiConnect()
      const r = await syncNotes(notes, folders, current, client)
      const emptied = await removeEmptyDecks(client, sanitizeDeckPart(current.rootDeck))
      const left = await findStrandedNotes(client, new Set(notes.map(n => n.id)), current.rootDeck)
      if (left.length > 0) {
        const decks = new Map<string, number>()
        left.forEach(e => decks.set(e.deck, (decks.get(e.deck) ?? 0) + e.cardIds.length))
        setStranded({
          ids: left.map(e => e.ankiNoteId),
          cards: left.reduce((sum, e) => sum + e.cardIds.length, 0),
          decks: Array.from(decks).sort(([a], [b]) => a.localeCompare(b)),
        })
      }
      const counts = `${r.added} added, ${r.updated + r.moved + r.restored} updated, ${r.deleted + r.orphaned} removed, ${r.unchanged} unchanged` +
        (emptied ? `, ${emptied} empty ${emptied === 1 ? "deck" : "decks"} removed` : "")
      setSyncResult(
        r.errors.length === 0
          ? { ok: true, text: `Synced ${notes.length} ${notes.length === 1 ? "note" : "notes"}: ${counts}.` }
          : { ok: false, text: `${counts}. ${r.errors.length} failed: ${r.errors[0]}` }
      )
    } catch (e) {
      setSyncResult({ ok: false, text: e instanceof Error ? e.message : String(e) })
    } finally {
      setSyncing(false)
    }
  }

  // Cards from deleted notes, offered for removal after a full sync.
  const [stranded, setStranded] = useState<{ ids: number[]; cards: number; decks: [string, number][] } | null>(null)
  const [confirming, setConfirming] = useState(false)

  const deleteStranded = async () => {
    if (!stranded) return
    setSyncing(true)
    try {
      const client = new AnkiConnect()
      await client.deleteNotes(stranded.ids)
      const emptied = await removeEmptyDecks(client, sanitizeDeckPart(loadAnkiSettings().rootDeck))
      setSyncResult({ ok: true, text: `Deleted ${stranded.cards} ${stranded.cards === 1 ? "card" : "cards"} and ${emptied} empty ${emptied === 1 ? "deck" : "decks"}.` })
      setStranded(null)
    } catch (e) {
      setSyncResult({ ok: false, text: e instanceof Error ? e.message : String(e) })
    } finally {
      setSyncing(false)
      setConfirming(false)
    }
  }

  const test = async () => {
    setTesting(true)
    setSyncResult(null)
    setStatus(await checkAnki(new AnkiConnect()))
    setTesting(false)
  }

  const field = "border border-input rounded-md px-2 py-1 text-sm bg-background focus:outline-none focus:ring-2 focus:ring-ring"

  return (
    <div className="rounded-lg border border-border bg-card/60 p-4 shadow-sm space-y-3">
      <div className="font-medium text-sm">Anki</div>

      <div className="flex items-center justify-between gap-3">
        <div>
          <div className="text-sm">Sync automatically</div>
          <div className="text-xs text-muted-foreground">Send a note to Anki a few seconds after you stop editing it.</div>
        </div>
        <Switch checked={settings.autoSync} onCheckedChange={v => update({ autoSync: v })} />
      </div>

      <div className="flex items-center justify-between gap-3">
        <label htmlFor="anki-root" className="text-sm">Root deck</label>
        <input
          id="anki-root"
          className={`${field} w-48`}
          value={settings.rootDeck}
          onChange={e => setSettings({ ...settings, rootDeck: e.target.value })}
          onBlur={() => update({ rootDeck: settings.rootDeck.trim() || "Sophia" })}
        />
      </div>

      <div className="flex items-center justify-between gap-3">
        <label htmlFor="anki-gran" className="text-sm">Decks</label>
        <select id="anki-gran" className={field} value={settings.granularity} onChange={e => update({ granularity: e.target.value as AnkiSettings["granularity"] })}>
          <option value="note">One per note</option>
          <option value="folder">One per folder</option>
        </select>
      </div>

      <div className="flex items-center justify-between gap-3">
        <label htmlFor="anki-orphans" className="text-sm">When a block is removed</label>
        <select id="anki-orphans" className={field} value={settings.orphans} onChange={e => update({ orphans: e.target.value as AnkiSettings["orphans"] })}>
          <option value="tag">Keep the card, tag it sophia_removed</option>
          <option value="delete">Delete the card</option>
        </select>
      </div>

      {stranded && (
        <div className="rounded-md border border-border p-3 space-y-2 text-xs">
          <div>{stranded.cards === 1 ? "1 card in Anki comes" : `${stranded.cards} cards in Anki come`} from notes that are deleted or in the trash.</div>
          <ul className="max-h-28 overflow-auto text-muted-foreground">
            {stranded.decks.map(([deck, count]) => (
              <li key={deck}>{deck.split("::").join(" › ")} ({count})</li>
            ))}
          </ul>
          {confirming ? (
            <>
              <div>
                Deleting also erases their review history and cannot be undone. If you keep different notes on
                another computer, its cards are in this list too.
              </div>
              <div className="flex justify-end gap-2">
                <Button size="sm" variant="outline" onClick={() => setConfirming(false)} disabled={syncing}>Cancel</Button>
                <Button size="sm" onClick={deleteStranded} disabled={syncing}>Delete {stranded.cards} {stranded.cards === 1 ? "card" : "cards"}</Button>
              </div>
            </>
          ) : (
            <div className="flex justify-end">
              <Button size="sm" variant="outline" onClick={() => setConfirming(true)}>Delete these cards…</Button>
            </div>
          )}
        </div>
      )}

      <div className="flex items-center justify-between gap-3 border-t border-border pt-3">
        <div role="status" className="min-w-0 text-xs">
          {syncResult ? (
            <span className={syncResult.ok ? "text-green-600" : "text-muted-foreground"}>{syncResult.text}</span>
          ) : status ? (
            <span className={status.connected ? "text-green-600" : "text-muted-foreground"}>
              {status.connected ? `Connected (AnkiConnect v${status.version})` : status.error}
            </span>
          ) : null}
        </div>
        <div className="flex shrink-0 gap-2">
          <Button size="sm" variant="outline" onClick={test} disabled={testing}>
            {testing ? "Checking…" : "Test connection"}
          </Button>
          <Button size="sm" onClick={syncAll} disabled={syncing}>
            {syncing ? "Syncing…" : "Sync all notes"}
          </Button>
        </div>
      </div>
    </div>
  )
}
