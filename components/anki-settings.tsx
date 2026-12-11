"use client"

import { useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import { Switch } from "@/components/ui/switch"
import { AnkiConnect, checkAnki, type AnkiStatus } from "@/lib/anki/ankiconnect"
import { loadAnkiSettings, saveAnkiSettings, type AnkiSettings } from "@/lib/anki/settings"

export default function AnkiSettings() {
  const [settings, setSettings] = useState<AnkiSettings>(() => loadAnkiSettings())
  const [status, setStatus] = useState<AnkiStatus | null>(null)
  const [testing, setTesting] = useState(false)

  useEffect(() => {
    setSettings(loadAnkiSettings())
  }, [])

  const update = (patch: Partial<AnkiSettings>) => {
    const next = { ...settings, ...patch }
    setSettings(next)
    saveAnkiSettings(next)
  }

  const test = async () => {
    setTesting(true)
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

      <div className="flex items-center gap-3 pt-1">
        <Button size="sm" variant="outline" onClick={test} disabled={testing}>
          {testing ? "Checking…" : "Test connection"}
        </Button>
        {status && (
          <span className={`text-xs ${status.connected ? "text-green-600" : "text-destructive"}`}>
            {status.connected ? `Connected (AnkiConnect v${status.version})` : status.error}
          </span>
        )}
      </div>
    </div>
  )
}
