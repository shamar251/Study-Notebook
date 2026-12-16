"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import { CheckCircle2, Loader2, EyeOff, Eye } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Switch } from "@/components/ui/switch"
import { useToast } from "@/components/ui/use-toast"
import type { Note, Folder } from "@/lib/db"
import { AnkiConnect, AnkiError, checkAnki, type AnkiStatus } from "@/lib/anki/ankiconnect"
import { ANKI_SETTINGS_EVENT, loadAnkiSettings, saveAnkiSettings, type AnkiSettings } from "@/lib/anki/settings"
import { buildNoteCards, flattenDesired } from "@/lib/anki/service"
import { loadExisting, planSync, syncCards, type ExistingNote, type SyncResult } from "@/lib/anki/sync"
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
          setExisting(await loadExisting(client, settings.rootDeck))
        } catch {
          setExisting(null)
        }
      } else {
        setExisting(null)
      }
    } finally {
      setChecking(false)
    }
  }, [settings.rootDeck])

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

  const sync = async () => {
    setSyncing(true)
    try {
      const result = await syncCards(new AnkiConnect(), desired, scope, { orphans: settings.orphans, root: settings.rootDeck })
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
  const pendingCount = plan
    ? plan.add.length + plan.update.length + plan.move.length + plan.orphanTag.length + plan.orphanDelete.length + plan.restore.length
    : 0
  const orphanCount = plan ? plan.orphanTag.length + plan.orphanDelete.length : 0
  const connected = status?.connected === true

  return (
    <div className="flex h-full flex-col overflow-hidden">
      {/* Header */}
      <div className="border-b px-6 py-3">
        <div className="flex items-center gap-4">
          <h2 className="min-w-0 flex-1 truncate text-base font-medium">
            Anki cards <span className="font-normal text-muted-foreground">· {totalCards} · {title}</span>
          </h2>
          {status && !connected ? (
            <span className="text-sm text-muted-foreground" title="Install the AnkiConnect add-on (code 2055492159) and keep Anki open.">
              Open Anki to sync
            </span>
          ) : null}
          <label className="flex items-center gap-2 text-sm text-muted-foreground">
            <Switch checked={settings.autoSync} onCheckedChange={v => updateSettings({ autoSync: v })} />
            Auto-sync
          </label>
          <Button size="sm" onClick={sync} disabled={!connected || syncing || (totalCards === 0 && !plan?.orphanTag.length)}>
            {syncing || checking ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
            {pendingCount > 0 ? `Sync ${pendingCount}` : "Sync"}
          </Button>
        </div>

        {orphanCount > 0 && (
          <p className="mt-3 text-sm text-muted-foreground">
            {orphanCount} card{orphanCount === 1 ? "" : "s"} in Anki no longer match a block and will be{" "}
            {settings.orphans === "delete" ? "deleted" : "tagged sophia_removed"} on the next sync.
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
              <h3 className="mb-3 text-sm font-medium uppercase tracking-wide text-muted-foreground">{note.title || "Untitled"}</h3>
            )}
            <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
              {cards.map(({ card }) => {
                const state = stateOf(card.id)
                return (
                  <div key={card.id} className="rounded-lg border bg-card p-4 shadow-sm">
                    <div className="mb-3 flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Badge variant="outline">{card.kind === "sequence" ? "Sequence" : "Basic"}</Badge>
                        {state !== "unknown" && <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${STATE_CLASS[state]}`}>
                          {state === "synced" && <CheckCircle2 className="mr-1 inline h-3 w-3" />}
                          {STATE_LABEL[state]}
                        </span>}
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
