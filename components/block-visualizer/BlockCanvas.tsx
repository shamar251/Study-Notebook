"use client"

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react"
import ReactFlow, {
  Background,
  ConnectionMode,
  Controls,
  Handle,
  MarkerType,
  MiniMap,
  Position,
  ReactFlowProvider,
  useReactFlow,
  useNodesState,
  type Connection,
  type Edge,
  type Node,
  type NodeProps,
  type ReactFlowInstance,
} from "react-flow-renderer"
import type { Block } from "@/lib/db"
import { LayoutGrid, Play, Plus } from "lucide-react"

/**
 * Canvas view of a note's blocks. Same blocks as the editor: position lives in
 * `block.data.x/y`, links in `linkedBlockIds`. A block created here starts as an
 * untyped idea (type "note" + `data.untyped`) and becomes a real WHO/WHAT/HOW/...
 * once the user picks a type.
 */

const TYPE_OPTIONS: { type: Block["type"]; label: string }[] = [
  { type: "who", label: "WHO" },
  { type: "what", label: "WHAT" },
  { type: "how", label: "HOW" },
  { type: "why", label: "WHY" },
  { type: "when", label: "WHEN" },
  { type: "where", label: "WHERE" },
  { type: "note", label: "NOTE" },
]

const ACCENT: Record<string, string> = {
  who: "#3b82f6", what: "#10b981", how: "#f97316", why: "#6366f1", when: "#ec4899",
  where: "#14b8a6", note: "#8b5cf6", check: "#059669", code: "#6b7280", image: "#f59e0b", video: "#ef4444",
}

const isUntyped = (b: Block) => !!(b.data && (b.data as any).untyped)
const NODE_W = 220

/** A connection point on each side. All are "source" handles; loose mode lets any of them receive a link. */
const SIDES = [["top", Position.Top], ["right", Position.Right], ["bottom", Position.Bottom], ["left", Position.Left]] as const

/** Image blocks keep the picture (a data URL or a link) in `content`; other blocks may carry one in `image`. */
const imageSrc = (b: Block): string | null => (b.type === "image" ? b.content || null : b.image || null)
/** YouTube links get a real thumbnail; other video links just show their host. */
function videoInfo(url: string): { thumb: string | null; host: string } {
  const text = url.trim()
  let host = ""
  try { host = new URL(text).hostname.replace(/^www\./, "") } catch { host = text.slice(0, 30) }
  const m = text.match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/))([\w-]{11})/)
  return { thumb: m ? `https://img.youtube.com/vi/${m[1]}/hqdefault.jpg` : null, host }
}
const shortText = (t: string) => (t.length > 400 ? t.slice(0, 400) + "…" : t)

interface CanvasProps {
  blocks: Block[]
  onChange: (blocks: Block[]) => void | Promise<void>
}

interface BlockNodeData {
  block: Block
  makesCard: boolean
  editing: boolean
  onStartEdit: (id: string) => void
  onCommit: (id: string, content: string) => void
  onCancel: (id: string) => void
  onSetType: (id: string, type: Block["type"]) => void
  onResize: (id: string, w: number, h: number) => void
}

function BlockNode({ data, selected }: NodeProps<BlockNodeData>) {
  const { block, makesCard, editing } = data
  const untyped = isUntyped(block)
  const accent = untyped ? "#9ca3af" : ACCENT[block.type] ?? "#9ca3af"
  const [draft, setDraft] = useState(block.content ?? "")
  const { getZoom } = useReactFlow()
  const rootRef = useRef<HTMLDivElement>(null)
  const savedW = (block.data as any)?.w as number | undefined
  const savedH = (block.data as any)?.h as number | undefined
  const [size, setSize] = useState<{ w: number; h?: number }>({ w: savedW ?? NODE_W, h: savedH })
  useEffect(() => { setSize({ w: savedW ?? NODE_W, h: savedH }) }, [savedW, savedH])

  const startResize = (e: React.PointerEvent) => {
    e.stopPropagation(); e.preventDefault()
    const el = rootRef.current
    if (!el) return
    const startW = el.offsetWidth, startH = el.offsetHeight, sx = e.clientX, sy = e.clientY, z = getZoom() || 1
    let last = { w: startW, h: startH }
    const move = (ev: PointerEvent) => {
      last = { w: Math.max(160, Math.round(startW + (ev.clientX - sx) / z)), h: Math.max(80, Math.round(startH + (ev.clientY - sy) / z)) }
      setSize(last)
    }
    const up = () => {
      window.removeEventListener("pointermove", move)
      window.removeEventListener("pointerup", up)
      data.onResize(block.id, last.w, last.h)
    }
    window.addEventListener("pointermove", move)
    window.addEventListener("pointerup", up)
  }

  useEffect(() => { if (editing) setDraft(block.content ?? "") }, [editing, block.content])

  return (
    <div
      ref={rootRef}
      className="group relative flex flex-col rounded-lg bg-white text-sm text-gray-900 shadow-sm dark:bg-gray-900 dark:text-gray-100"
      style={{
        width: size.w, height: size.h, borderStyle: "solid", borderWidth: "1px",
        borderColor: selected ? "#6b7280" : "#e5e7eb",
      }}
      onDoubleClick={e => { e.stopPropagation(); if (block.type !== "image") data.onStartEdit(block.id) }}
    >
      {SIDES.map(([id, position]) => (
        <Handle key={id} id={id} type="source" position={position} style={{ background: "#9ca3af", width: 10, height: 10, border: "2px solid white" }} />
      ))}
      <div className="flex items-center justify-between px-3 pt-2 text-[11px] text-gray-500 dark:text-gray-400">
        <span className="font-medium" style={{ color: untyped ? undefined : accent }}>{untyped ? "Idea" : block.type.toUpperCase()}</span>
        {makesCard && <span className="rounded border px-1.5 text-gray-500">Anki card</span>}
      </div>
      <div className={`px-3 pb-2 pt-1 ${size.h ? "min-h-0 flex-1 overflow-auto" : ""}`}>
        {editing ? (
          <textarea
            autoFocus
            className="nodrag w-full resize-none rounded border border-gray-300 bg-transparent p-1 text-sm outline-none focus:border-gray-500"
            rows={3}
            value={draft}
            onChange={e => setDraft(e.target.value)}
            onBlur={() => data.onCommit(block.id, draft)}
            onKeyDown={e => {
              if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); data.onCommit(block.id, draft) }
              if (e.key === "Escape") data.onCancel(block.id)
            }}
          />
        ) : (
          <>
            {imageSrc(block) && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={imageSrc(block)!} alt="" className={`mb-1 w-full rounded object-contain ${size.h ? "max-h-full" : "max-h-48"}`} draggable={false} />
            )}
            {block.type === "video" && block.content && (() => {
              const v = videoInfo(block.content)
              return (
                <div className="relative mb-1 flex h-28 w-full items-center justify-center overflow-hidden rounded bg-gray-100 dark:bg-gray-800">
                  {v.thumb && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={v.thumb} alt="" className="absolute inset-0 h-full w-full object-cover" draggable={false} />
                  )}
                  <span className="relative flex h-9 w-9 items-center justify-center rounded-full bg-black/60 text-white"><Play className="h-4 w-4" /></span>
                  {!v.thumb && <span className="absolute bottom-1 left-2 right-2 truncate text-[11px] text-gray-500">{v.host}</span>}
                </div>
              )
            })()}
            {block.type !== "image" && block.type !== "video" && (
              <div className="whitespace-pre-wrap break-words">
                {block.content ? shortText(block.content) : <span className="text-gray-400">Double-click to write</span>}
              </div>
            )}
          </>
        )}
      </div>
      {selected && !editing && (
        <div className="nodrag flex flex-wrap gap-1 border-t px-2 py-1.5">
          {TYPE_OPTIONS.map(o => (
            <button
              key={o.type}
              className={`rounded-full border px-2 py-0.5 text-[11px] ${!untyped && block.type === o.type ? "border-gray-900 bg-gray-900 text-white" : "text-gray-600 hover:bg-gray-50 dark:text-gray-300 dark:hover:bg-gray-800"}`}
              onClick={() => data.onSetType(block.id, o.type)}
            >
              {o.label}
            </button>
          ))}
        </div>
      )}
      <div
        className="nodrag absolute bottom-0.5 right-0.5 h-3 w-3 cursor-nwse-resize rounded-sm border-b-2 border-r-2 border-gray-400 opacity-0 group-hover:opacity-100"
        style={selected ? { opacity: 1 } : undefined}
        onPointerDown={startResize}
        title="Drag to resize"
      />
    </div>
  )
}

const nodeTypes = { block: BlockNode }

/** Rough rendered height of a node, so stacked nodes don't overlap. */
const blockW = (b: Block): number => (b.data as any)?.w ?? NODE_W

function estimateHeight(b: Block): number {
  const fixed = (b.data as any)?.h
  if (typeof fixed === "number") return fixed
  const img = b.type === "image" || b.image ? 200 : b.type === "video" ? 120 : 0
  const text = b.type === "image" || b.type === "video" ? "" : b.content ?? ""
  const lines = text.split(String.fromCharCode(10)).reduce((n, l) => n + Math.max(1, Math.ceil(l.length / 26)), 0)
  return 64 + img + (text ? Math.min(lines, 14) * 20 : 0)
}

/**
 * Positions for blocks that don't have one yet. Each connected group is a tree flowing
 * downward: parents on top, children in a horizontal row below, centred under their parent.
 * Groups sit side by side.
 */
function autoLayout(blocks: Block[]): Map<string, { x: number; y: number }> {
  const out = new Map<string, { x: number; y: number }>()
  const byId = new Map(blocks.map(b => [b.id, b]))
  const hasParent = new Set<string>()
  blocks.forEach(b => b.linkedBlockIds?.forEach(id => hasParent.add(id)))
  const roots = blocks.filter(b => !hasParent.has(b.id))
  const seen = new Set<string>()
  const X_GAP = 40, Y_GAP = 70, GROUP_GAP = 100
  let left = 0

  const placeGroup = (root: Block) => {
    // Spanning tree: each block hangs under the first block that reaches it.
    const children = new Map<string, string[]>()
    const depthOf = new Map<string, number>([[root.id, 0]])
    const queue = [root.id]
    seen.add(root.id)
    for (let i = 0; i < queue.length; i++) {
      const id = queue[i]
      const kids: string[] = []
      ;(byId.get(id)?.linkedBlockIds ?? []).forEach(cid => {
        if (byId.has(cid) && !seen.has(cid)) { seen.add(cid); depthOf.set(cid, depthOf.get(id)! + 1); kids.push(cid); queue.push(cid) }
      })
      children.set(id, kids)
    }

    let cursor = left
    const xs = new Map<string, number>()
    const place = (id: string) => {
      const kids = children.get(id) ?? []
      if (kids.length === 0) { xs.set(id, cursor); cursor += blockW(byId.get(id)!) + X_GAP; return }
      kids.forEach(place)
      xs.set(id, (xs.get(kids[0])! + xs.get(kids[kids.length - 1])!) / 2)
    }
    place(root.id)

    const levelH: number[] = []
    depthOf.forEach((d, id) => { levelH[d] = Math.max(levelH[d] ?? 0, estimateHeight(byId.get(id)!)) })
    const levelY: number[] = []
    levelH.reduce((y, h, d) => { levelY[d] = y; return y + h + Y_GAP }, 0)
    depthOf.forEach((d, id) => out.set(id, { x: xs.get(id)!, y: levelY[d] }))
    left = cursor + GROUP_GAP
  }

  roots.forEach(placeGroup)
  blocks.filter(b => !seen.has(b.id)).forEach(placeGroup) // cycles with no root
  return out
}

function CanvasInner({ blocks, onChange }: CanvasProps) {
  const wrapper = useRef<HTMLDivElement>(null)
  const [rf, setRf] = useState<ReactFlowInstance | null>(null)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [edgeEdit, setEdgeEdit] = useState<{ source: string; target: string; x: number; y: number; text: string } | null>(null)
  const [edgeMenu, setEdgeMenu] = useState<{ source: string; target: string; x: number; y: number } | null>(null)
  const [nodes, setNodes, onNodesChange] = useNodesState<BlockNodeData>([])

  const visible = useMemo(() => blocks.filter(b => b.type !== "where-ref"), [blocks])

  const commit = useCallback((next: Block[]) => { onChange(next) }, [onChange])

  const patchBlock = useCallback((id: string, patch: (b: Block) => Block) => {
    commit(blocks.map(b => (b.id === id ? { ...patch(b), lastModified: new Date() } : b)))
  }, [blocks, commit])

  const handlers = useMemo(() => ({
    onStartEdit: (id: string) => setEditingId(id),
    onCancel: () => setEditingId(null),
    onCommit: (id: string, content: string) => {
      setEditingId(null)
      const cur = blocks.find(b => b.id === id)
      if (cur && (cur.content ?? "") !== content) patchBlock(id, b => ({ ...b, content }))
    },
    onResize: (id: string, w: number, h: number) =>
      patchBlock(id, b => ({ ...b, data: { ...(b.data ?? {}), w, h } })),
    onSetType: (id: string, type: Block["type"]) =>
      patchBlock(id, b => ({ ...b, type, data: { ...(b.data ?? {}), untyped: false } })),
  }), [blocks, patchBlock])

  // Rebuild nodes from the blocks whenever they change, keeping selection.
  useEffect(() => {
    const laid = autoLayout(visible)
    const linkedTo = (b: Block, t: Block["type"][]) =>
      visible.some(o => o.id !== b.id && t.includes(o.type) && !isUntyped(o) &&
        ((b.linkedBlockIds ?? []).includes(o.id) || (o.linkedBlockIds ?? []).includes(b.id)))
    setNodes(prev => visible.map(b => {
      const d = b.data as any
      const pos = typeof d?.x === "number" && typeof d?.y === "number" ? { x: d.x, y: d.y } : laid.get(b.id)!
      return {
        id: b.id,
        type: "block",
        position: pos,
        selected: prev.find(n => n.id === b.id)?.selected ?? false,
        data: { block: b, makesCard: b.type === "who" && !isUntyped(b) && linkedTo(b, ["what", "how"]), editing: editingId === b.id, ...handlers },
      } as Node<BlockNodeData>
    }))
  }, [visible, editingId, handlers, setNodes])

  const edges = useMemo<Edge[]>(() => {
    const ids = new Set(visible.map(b => b.id))
    return visible.flatMap(b => (b.linkedBlockIds ?? []).filter(t => ids.has(t)).map(t => ({
      id: `${b.id}->${t}`, source: b.id, target: t,
      sourceHandle: (b.data as any)?.linkSides?.[t]?.from ?? "bottom",
      targetHandle: (b.data as any)?.linkSides?.[t]?.to ?? "top",
      style: { stroke: "#6b7280", strokeWidth: 1.5 },
      markerEnd: { type: MarkerType.ArrowClosed, color: "#6b7280" },
      label: (b.data as any)?.linkLabels?.[t] || undefined,
      labelStyle: { fontSize: 12, fill: "#374151" },
      labelBgStyle: { fill: "#ffffff", fillOpacity: 0.95 },
      labelBgPadding: [6, 3] as [number, number],
      labelBgBorderRadius: 4,
    })))
  }, [visible])

  const newBlockAt = useCallback((x: number, y: number) => {
    const now = new Date()
    const id = `block-${Date.now()}`
    const nb: Block = { id, type: "note", content: "", createdAt: now, lastModified: now, sortOrder: blocks.length, data: { untyped: true, x, y } }
    commit([...blocks, nb])
    setEditingId(id)
  }, [blocks, commit])

  const onDoubleClick = (e: React.MouseEvent) => {
    if (!rf || !wrapper.current) return
    if (!(e.target as HTMLElement).classList.contains("react-flow__pane")) return
    const r = wrapper.current.getBoundingClientRect()
    const p = rf.project({ x: e.clientX - r.left, y: e.clientY - r.top })
    newBlockAt(p.x - NODE_W / 2, p.y - 30)
  }

  const addAtCenter = () => {
    if (!rf || !wrapper.current) return
    const r = wrapper.current.getBoundingClientRect()
    const p = rf.project({ x: r.width / 2, y: r.height / 2 })
    newBlockAt(p.x - NODE_W / 2 + Math.random() * 40, p.y - 30 + Math.random() * 40)
  }

  const tidy = () => {
    const laid = autoLayout(visible)
    commit(blocks.map(b => {
      const p = laid.get(b.id)
      return p ? { ...b, data: { ...(b.data ?? {}), x: p.x, y: p.y } } : b
    }))
    setTimeout(() => rf?.fitView({ padding: 0.15 }), 150)
  }

  /** The blocks with every card's on-screen position saved, so changing a link never moves a card. */
  const pinned = (): Block[] => blocks.map(b => {
    const p = nodes.find(n => n.id === b.id)?.position
    return p ? { ...b, data: { ...(b.data ?? {}), x: p.x, y: p.y } } : b
  })

  const onConnect = (c: Connection) => {
    if (!c.source || !c.target || c.source === c.target) return
    commit(pinned().map(b => (b.id !== c.source ? b : {
      ...b,
      linkedBlockIds: Array.from(new Set([...(b.linkedBlockIds ?? []), c.target!])),
      data: { ...(b.data ?? {}), linkSides: { ...((b.data as any)?.linkSides ?? {}), [c.target!]: { from: c.sourceHandle, to: c.targetHandle } } },
      lastModified: new Date(),
    })))
  }

  const onEdgesDelete = (deleted: Edge[]) => {
    setEdgeMenu(null)
    commit(pinned().map(b => {
      const gone = deleted.filter(e => e.source === b.id).map(e => e.target)
      if (!gone.length) return b
      const labels = { ...((b.data as any)?.linkLabels ?? {}) }
      gone.forEach(id => delete labels[id])
      return { ...b, linkedBlockIds: (b.linkedBlockIds ?? []).filter(id => !gone.includes(id)), data: { ...(b.data ?? {}), linkLabels: labels } }
    }))
  }

  const onEdgeClick = (e: React.MouseEvent, edge: Edge) => {
    const r = wrapper.current?.getBoundingClientRect()
    setEdgeMenu({ source: edge.source, target: edge.target, x: e.clientX - (r?.left ?? 0), y: e.clientY - (r?.top ?? 0) })
  }

  /** Removes the link between two blocks, whichever of them holds it. */
  const unlink = (a: string, z: string) => {
    setEdgeMenu(null)
    commit(pinned().map(b => {
      const other = b.id === a ? z : b.id === z ? a : null
      if (!other || !b.linkedBlockIds?.includes(other)) return b
      const labels = { ...((b.data as any)?.linkLabels ?? {}) }
      const sides = { ...((b.data as any)?.linkSides ?? {}) }
      delete labels[other]
      delete sides[other]
      return { ...b, linkedBlockIds: b.linkedBlockIds.filter(id => id !== other), data: { ...(b.data ?? {}), linkLabels: labels, linkSides: sides }, lastModified: new Date() }
    }))
  }

  const onEdgeDoubleClick = (e: React.MouseEvent, edge: Edge) => {
    e.stopPropagation()
    setEdgeMenu(null)
    const r = wrapper.current?.getBoundingClientRect()
    const src = blocks.find(b => b.id === edge.source)
    setEdgeEdit({
      source: edge.source, target: edge.target,
      x: e.clientX - (r?.left ?? 0), y: e.clientY - (r?.top ?? 0),
      text: (src?.data as any)?.linkLabels?.[edge.target] ?? "",
    })
  }

  const saveEdgeLabel = () => {
    if (!edgeEdit) return
    const { source, target, text } = edgeEdit
    setEdgeEdit(null)
    patchBlock(source, b => {
      const labels = { ...((b.data as any)?.linkLabels ?? {}) }
      if (text.trim()) labels[target] = text.trim(); else delete labels[target]
      return { ...b, data: { ...(b.data ?? {}), linkLabels: labels } }
    })
  }

  const onNodesDelete = (deleted: Node[]) => {
    const gone = new Set(deleted.map(n => n.id))
    commit(blocks.filter(b => !gone.has(b.id)).map(b => ({
      ...b, linkedBlockIds: (b.linkedBlockIds ?? []).filter(id => !gone.has(id)),
    })))
  }

  const onNodeDragStop = (_: unknown, node: Node) => {
    patchBlock(node.id, b => ({ ...b, data: { ...(b.data ?? {}), x: node.position.x, y: node.position.y } }))
  }

  return (
    <div ref={wrapper} className="relative h-full w-full bg-gray-50 dark:bg-gray-950" onDoubleClick={onDoubleClick}>
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        onNodesChange={onNodesChange}
        onConnect={onConnect}
        onEdgesDelete={onEdgesDelete}
        onEdgeClick={onEdgeClick}
        onEdgeDoubleClick={onEdgeDoubleClick}
        onPaneClick={() => setEdgeMenu(null)}
        onMoveStart={() => setEdgeMenu(null)}
        onNodeDragStart={() => setEdgeMenu(null)}
        connectionMode={ConnectionMode.Loose}
        onNodesDelete={onNodesDelete}
        onNodeDragStop={onNodeDragStop}
        onInit={setRf}
        zoomOnDoubleClick={false}
        connectionLineStyle={{ stroke: "#6b7280", strokeWidth: 1.5 }}
        fitView
        // Open zoomed in enough to read; a wide note is panned rather than shrunk to fit.
        fitViewOptions={{ padding: 0.15, minZoom: 1, maxZoom: 1.25 }}
        minZoom={0.2}
        deleteKeyCode={["Backspace", "Delete"]}
      >
        <Background gap={20} color="#e5e7eb" />
        <Controls showInteractive={false} />
        <MiniMap nodeColor={n => ACCENT[(n.data as BlockNodeData)?.block?.type] ?? "#9ca3af"} />
      </ReactFlow>
      <button
        className="absolute left-4 top-4 z-10 flex items-center gap-1.5 rounded-md border bg-white px-3 py-1.5 text-sm shadow-sm hover:bg-gray-50 dark:bg-gray-900"
        onClick={addAtCenter}
      >
        <Plus className="h-4 w-4" /> Add block
      </button>
      <button
        className="absolute left-32 top-4 z-10 flex items-center gap-1.5 rounded-md border bg-white px-3 py-1.5 text-sm shadow-sm hover:bg-gray-50 dark:bg-gray-900"
        onClick={tidy}
        title="Re-arrange all blocks into tidy horizontal rows"
      >
        <LayoutGrid className="h-4 w-4" /> Tidy up
      </button>
      {edgeMenu && (
        <button
          className="absolute z-20 -translate-x-1/2 rounded-md border bg-white px-2.5 py-1 text-xs shadow-md hover:bg-gray-50 dark:bg-gray-900"
          style={{ left: edgeMenu.x, top: edgeMenu.y + 10 }}
          onClick={() => unlink(edgeMenu.source, edgeMenu.target)}
        >
          Unlink
        </button>
      )}
      {edgeEdit && (
        <input
          autoFocus
          className="absolute z-20 w-40 rounded-md border bg-white px-2 py-1 text-sm shadow-md outline-none focus:border-gray-500 dark:bg-gray-900"
          style={{ left: edgeEdit.x - 80, top: edgeEdit.y - 16 }}
          placeholder="Label this link"
          value={edgeEdit.text}
          onChange={e => setEdgeEdit({ ...edgeEdit, text: e.target.value })}
          onBlur={saveEdgeLabel}
          onKeyDown={e => {
            if (e.key === "Enter") saveEdgeLabel()
            if (e.key === "Escape") setEdgeEdit(null)
          }}
        />
      )}
      {visible.length === 0 && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-sm text-gray-400">
          Double-click anywhere to add a block
        </div>
      )}
    </div>
  )
}

export function BlockCanvas(props: CanvasProps) {
  return (
    <ReactFlowProvider>
      <CanvasInner {...props} />
    </ReactFlowProvider>
  )
}
