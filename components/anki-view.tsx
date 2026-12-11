"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import { CheckCircle2, Loader2, RefreshCw, Layers, EyeOff, Eye, AlertTriangle } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Switch } from "@/components/ui/switch"
import { useToast } from "@/components/ui/use-toast"
import type { Note, Folder } from "@/lib/db"
import { AnkiConnect, AnkiError, checkAnki, type AnkiStatus } from "@/lib/anki/ankiconnect"
import { ANKI_SETTINGS_EVENT, loadAnkiSettings, saveAnkiSettings, type AnkiSettings } from "@/lib/anki/settings"
import { buildNoteCards, flattenDesired } from "@/lib/anki/service"
import { loadExisting, planSync, planIsEmpty, syncCards, type ExistingNote, type SyncResult } from "@/lib/anki/sync"
import { renderAnkiHtml } from "@/lib/anki/preview"
import 'katex/dist/katex.min.css'

interface AnkiViewProps {
  notes: Note[]
  folders: Folder[]
  /** Heading, e.g. the note title or folder name. */
  title: string
  /** Called when a WHO block is switched on or off for Anki. */
  onUpdateNote: (note: Note) => void | Promise<void>
}

type CardState = "new" | "changed" | "synced" | "unknown"

const STATE_LABEL: Record<CardState, string> = {
  new: "New",
  changed: "Changed",
  synced: "In Anki",
  unknown: "Not checked",
}
const STATE_CLASS: Record<CardState, string> = {
  new: "bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-200",
  changed: "bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200",
  synced: "bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-200",
  unknown: "bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-300",
}

function summarize(r: SyncResult): string {
  const parts: string[] = []
  if (r.added) parts.push(`${r.added} added`)
  if (r.updated) parts.push(`${r.updated} updated`)
  if (r.moved) parts.push(`${r.moved} moved`)
  if (r.restored) parts.push(`${r.restored} restored`)
  if (r.orphaned) parts.push(`${r.orphaned} marked removed`)
  if (r.deleted) parts.push(`${r.deleted} deleted`)
  if (parts.length === 0) parts.push("already up to date")
  return parts.join(", ")
}

export default function AnkiView({ notes, folders, title, onUpdateNote }: AnkiViewProps) {
  const { toast } = useToast()
  const [settings, setSettings] = useState<AnkiSettings>(() => loadAnkiSettings())
  const [status, setStatus] = useState<AnkiStatus | null>(null)
  const [existing, setExisting] = useState<ExistingNote[] | null>(null)
  const [syncing, setSyncing] = useState(false)
  const [checking, setChecking] = useState(false)

  useEffect(() => {
    const onChange = () => setSettings(loadAnkiSettings())
    window.addEventListener(ANKI_SETTINGS_EVENT, onChange)
    return () => window.removeEventListener(ANKI_SETTINGS_EVENT, onChange)
  }, [])

  const groups = useMemo(() => buildNoteCards(notes, folders, settings), [notes, folders, settings])
  const { desired, scope } = useMemo(() => flattenDesired(groups), [groups])

  const refresh = useCallback(async () => {
    setChecking(true)
    try {
      const client = new AnkiConnect()
      const s = await checkAnki(client)
      setStatus(s)
      if (s.connected) {
        try {
          setExisting(await loadExisting(client))
        } catch {
          setExisting(null)
        }
      } else {
        setExisting(null)
      }
    } finally {
      setChecking(false)
    }
  }, [])

  // Check on open and whenever the window regains focus (e.g. after starting Anki).
  useEffect(() => {
    refresh()
    const onFocus = () => refresh()
    window.addEventListener("focus", onFocus)
    return () => window.removeEventListener("focus", onFocus)
  }, [refresh])

  const plan = useMemo(
    () => (existing ? planSync(desired, existing, scope, { orphans: settings.orphans }) : null),
    [existing, desired, scope, settings.orphans]
  )

  const stateOf = (id: string): CardState => {
    if (!plan) return "unknown"
    if (plan.add.some(d => d.card.id === id)) return "new"
    if (plan.update.some(u => u.desired.card.id === id) || plan.move.some(m => m.existing.sophiaId === id)) return "changed"
    return "synced"
  }

  const counts = useMemo(() => {
    const c = { new: 0, changed: 0, synced: 0 }
    if (!plan) return c
    c.new = plan.add.length
    c.changed = new Set([...plan.update.map(u => u.desired.card.id), ...plan.move.map(m => m.existing.sophiaId)]).size
    c.synced = desired.length - c.new - c.changed
    return c
  }, [plan, desired.length])

  const sync = async () => {
    setSyncing(true)
    try {
      const result = await syncCards(new AnkiConnect(), desired, scope, { orphans: settings.orphans })
      if (result.errors.length > 0) {
        toast({
          title: `Synced with ${result.errors.length} problem${result.errors.length === 1 ? "" : "s"}`,
          description: `${summarize(result)}. ${result.errors[0]}`,
          variant: "destructive",
        })
      } else {
        toast({ title: "Synced to Anki", description: summarize(result) })
      }
      await refresh()
    } catch (e) {
      const unreachable = e instanceof AnkiError && e.unreachable
      toast({
        title: unreachable ? "Can't reach Anki" : "Sync failed",
        description: e instanceof Error ? e.message : String(e),
        variant: "destructive",
      })
      await refresh()
    } finally {
      setSyncing(false)
    }
  }

  const setExcluded = async (note: Note, blockId: string, excluded: boolean) => {
    await onUpdateNote({
      ...note,
      blocks: note.blocks.map(b => (b.id === blockId ? { ...b, data: { ...(b.data ?? {}), ankiExclude: excluded } } : b)),
    })
  }

  const updateSettings = (patch: Partial<AnkiSettings>) => {
    const next = { ...settings, ...patch }
    setSettings(next)
    saveAnkiSettings(next)
  }

  const totalCards = desired.length
  const showNoteHeadings = groups.length > 1
  const nothingToSync = plan ? planIsEmpty(plan) : false
  const pendingCount = plan
    ? plan.add.length + plan.update.length + plan.move.length + plan.orphanTag.length + plan.orphanDelete.length + plan.restore.length
    : 0
  const orphanCount = plan ? plan.orphanTag.length + plan.orphanDelete.length : 0
  const connected = status?.connected === true

  return (
    <div className="flex h-full flex-col overflow-hidden">
      {/* Header */}
      <div className="border-b px-6 py-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-xl font-semibold">
              <Layers className="h-5 w-5" /> Anki cards
              <span className="text-base font-normal text-muted-foreground">· {title}</span>
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              {totalCards} card{totalCards === 1 ? "" : "s"} from your Who, What and How blocks
              {plan && ` · ${counts.new} new · ${counts.changed} changed · ${counts.synced} in Anki`}
            </p>
          </div>
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-2 text-sm" title={status?.error}>
              <span className={`h-2.5 w-2.5 rounded-full ${connected ? "bg-green-500" : status ? "bg-red-500" : "bg-gray-400"}`} />
              {checking && !status ? "Checking…" : connected ? "Anki connected" : "Anki not connected"}
            </div>
            <Button variant="outline" size="sm" onClick={refresh} disabled={checking} title="Check Anki again">
              <RefreshCw className={`h-4 w-4 ${checking ? "animate-spin" : ""}`} />
            </Button>
            <Button onClick={sync} disabled={!connected || syncing || (totalCards === 0 && !plan?.orphanTag.length)}>
              {syncing ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
              {nothingToSync ? "Sync again" : pendingCount > 0 ? `Sync ${pendingCount} change${pendingCount === 1 ? "" : "s"}` : "Sync to Anki"}
            </Button>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
          <label className="flex items-center gap-2">
            <Switch checked={settings.autoSync} onCheckedChange={v => updateSettings({ autoSync: v })} />
            Sync automatically after I stop editing
          </label>
          <span className="text-muted-foreground">
            Deck: <code className="rounded bg-muted px-1 py-0.5">{groups[0]?.cards[0]?.deck ?? settings.rootDeck}</code>
          </span>
        </div>

        {status && !connected && (
          <div className="mt-3 flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-900/20 dark:text-amber-200">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              Open Anki and install the AnkiConnect add-on (Tools → Add-ons → Get Add-ons → code <b>2055492159</b>), then restart Anki.
              Your cards are shown below and will sync once Anki is reachable.
            </span>
          </div>
        )}
        {orphanCount > 0 && (
          <p className="mt-3 text-sm text-muted-foreground">
            {orphanCount} card{orphanCount === 1 ? "" : "s"} in Anki {orphanCount === 1 ? "no longer matches a block" : "no longer match a block"}.{" "}
            {settings.orphans === "delete"
              ? `${orphanCount === 1 ? "It" : "They"} will be deleted on the next sync.`
              : `${orphanCount === 1 ? "It" : "They"}'ll be tagged sophia_removed on the next sync, keeping your review history.`}
          </p>
        )}
      </div>

      {/* Cards */}
      <div className="flex-1 overflow-y-auto px-6 py-4">
        {totalCards === 0 && groups.every(g => g.excluded.length === 0) && (
          <div className="mx-auto mt-16 max-w-md text-center text-muted-foreground">
            <p className="font-medium">No cards yet</p>
            <p className="mt-1 text-sm">Add a WHO block and link it to a WHAT or HOW block. Each link becomes an Anki card.</p>
          </div>
        )}

        {groups.map(({ note, cards, excluded }) => (
          <section key={note.id} className="mb-8">
            {showNoteHeadings && (cards.length > 0 || excluded.length > 0) && (
              <h3 className="mb-3 text-sm font-semibold uppercase tracking-wide text-muted-foreground">{note.title || "Untitled"}</h3>
            )}
            <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
              {cards.map(({ card }) => {
                const state = stateOf(card.id)
                return (
                  <div key={card.id} className="rounded-lg border bg-card p-4 shadow-sm">
                    <div className="mb-3 flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Badge variant="outline">{card.kind === "sequence" ? "Sequence" : "Basic"}</Badge>
                        <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${STATE_CLASS[state]}`}>
                          {state === "synced" && <CheckCircle2 className="mr-1 inline h-3 w-3" />}
                          {STATE_LABEL[state]}
                        </span>
                      </div>
                      <Button variant="ghost" size="sm" className="h-7 gap-1 text-xs text-muted-foreground" onClick={() => setExcluded(note, card.whoBlockId, true)} title="Don't create Anki cards for this WHO block">
                        <EyeOff className="h-3.5 w-3.5" /> Skip
                      </Button>
                    </div>
                    <div className="text-xs font-medium uppercase text-muted-foreground">Front</div>
                    <div className="anki-preview mb-3 mt-1" dangerouslySetInnerHTML={{ __html: renderAnkiHtml(card.front, card.media) }} />
                    <div className="border-t pt-3 text-xs font-medium uppercase text-muted-foreground">Back</div>
                    <div className="anki-preview mt-1" dangerouslySetInnerHTML={{ __html: renderAnkiHtml(card.back, card.media) }} />
                  </div>
                )
              })}
            </div>

            {excluded.length > 0 && (
              <div className="mt-4 rounded-md border border-dashed p-3">
                <div className="mb-2 text-xs font-medium uppercase text-muted-foreground">Skipped for Anki</div>
                <ul className="space-y-1">
                  {excluded.map(b => (
                    <li key={b.id} className="flex items-center justify-between text-sm">
                      <span className="truncate">{b.content || "(empty WHO block)"}</span>
                      <Button variant="ghost" size="sm" className="h-7 gap-1 text-xs" onClick={() => setExcluded(note, b.id, false)}>
                        <Eye className="h-3.5 w-3.5" /> Include
                      </Button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>
        ))}
      </div>

    </div>
  )
}
