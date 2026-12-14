"use client"

import { useSortable } from "@dnd-kit/sortable"
import { CSS } from "@dnd-kit/utilities"
import { File, FolderIcon, ChevronDown, ChevronRight, ArrowBigRightDash, Bookmark } from "lucide-react"
import type { Folder, Note } from "@/components/note-app"

interface DraggableItemProps {
  id: string
  type: 'folder' | 'note'
  name: string
  depth: number
  isActive?: boolean
  noteCount?: number
  hint?: string
  isExpanded?: boolean
  hasChildren?: boolean
  favorite?: boolean
  onClick?: () => void
  onToggle?: (e: React.MouseEvent) => void
  isOver?: boolean
  dragMode?: 'reorder' | 'move' | null
}

export function DraggableItem({
  id,
  type,
  name,
  depth,
  isActive,
  noteCount,
  hint,
  isExpanded,
  hasChildren,
  favorite,
  onClick,
  onToggle,
  isOver,
  dragMode,
}: DraggableItemProps) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id })

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.5 : 1,
  }

  // Determine the visual style based on drag mode and state
  const getDragStyle = () => {
    if (!isOver) return '';
    if (type === 'folder') {
      // Strong highlight for drop target, ensure high z-index and relative
      return 'bg-muted border-2 border-primary shadow-lg z-30 relative';
    }
    return '';
  };

  // Generate indentation lines
  const renderIndentation = () => {
    if (depth === 0) return null;

    // Each line sits under its ancestor's chevron, left of the text. The row itself is already
    // indented by totalIndent, so the offset is measured back from there.
    return Array.from({ length: depth }).map((_, index) => (
      <div
        key={index}
        className="pointer-events-none absolute top-0 bottom-0 border-l border-border/50"
        style={{ left: `${index * 12 + 16 - totalIndent}px` }}
      />
    ));
  };

  // Calculate the base indentation
  const baseIndent = type === 'note' && depth > 0 ? 24 : 0;
  const totalIndent = (depth * 12) + baseIndent;

  return (
    <div
      ref={setNodeRef}
      style={{ ...style, marginLeft: `${totalIndent}px` }}
      className={`group flex items-center py-1 px-2 rounded-sm cursor-pointer relative
        ${isActive ? "bg-accent/50" : "hover:bg-accent/20"}
        ${getDragStyle()}
      `}
      onClick={onClick}
      {...attributes}
      {...listeners}
    >
      {renderIndentation()}
      <div className="flex items-center flex-1 min-w-0">
        {type === 'folder' ? (
          <div
            className="w-4 h-4 p-0 mr-1 text-muted-foreground cursor-pointer flex items-center justify-center"
            onClick={onToggle}
          >
            {hasChildren ? (
              isExpanded ? (
                <ChevronDown className="w-3 h-3" />
              ) : (
                <ChevronRight className="w-3 h-3" />
              )
            ) : (
              <div className="w-3" />
            )}
          </div>
        ) : (
          depth === 0 && <div className="w-4 h-4 mr-1" />
        )}
        <span className={'truncate text-sm font-normal text-foreground'}>{name}</span>
        {hint && <span className="ml-2 shrink-0 text-xs text-muted-foreground">{hint}</span>}
        {/* Tooltip overlay for move target */}
        {isOver && type === 'folder' && (
          <div className="absolute left-full top-1/2 -translate-y-1/2 ml-2 px-3 py-2 rounded bg-black text-white text-xs shadow-lg whitespace-nowrap z-50 pointer-events-none">
            <FolderIcon className="inline w-4 h-4 mr-1 -mt-0.5" />
            <span className="font-medium">{name}</span>
            <span className="ml-1 text-muted-foreground">Move into "{name}"</span>
          </div>
        )}
      </div>
      {type === 'folder' && noteCount !== undefined && noteCount > 0 && (
        <span className="text-xs text-muted-foreground ml-1 opacity-0 group-hover:opacity-100 transition-opacity">{noteCount}</span>
      )}
    </div>
  )
} 