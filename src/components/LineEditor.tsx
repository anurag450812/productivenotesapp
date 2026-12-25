import { useEffect, useRef } from 'react'
import { nanoid } from 'nanoid'
import { Check, Square, Heading1, Type, GripVertical, CalendarDays, X as XIcon } from 'lucide-react'
import { DndContext, closestCenter, PointerSensor, useSensor, useSensors } from '@dnd-kit/core'
import type { DragEndEvent } from '@dnd-kit/core'
import { SortableContext, useSortable, verticalListSortingStrategy, arrayMove } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import type { NoteLine } from '@/lib/types'
import { emptyLine } from '@/lib/db'
import { useSettings } from '@/context/SettingsContext'
import { contentLines, markerLines, formatShortDate, todayKolkata } from '@/lib/splitNote'

interface Props {
  lines: NoteLine[]
  showCheckboxes: boolean
  readOnly?: boolean
  onChange: (lines: NoteLine[]) => void
  priorityMode?: boolean
  onPriorityPick?: (lineId: string) => void
  side?: 'high' | 'low'
}

function AutoInput({
  value, onChange, onEnter, onBackspaceEmpty, onPaste, placeholder, className, style, readOnly, tabIndex
}: {
  value: string
  onChange: (v: string) => void
  onEnter: () => void
  onBackspaceEmpty: () => void
  onPaste?: (text: string) => void
  placeholder?: string
  className?: string
  style?: React.CSSProperties
  readOnly?: boolean
  tabIndex?: number
}) {
  const ref = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = el.scrollHeight + 'px'
  }, [value])

  return (
    <textarea
      ref={ref}
      rows={1}
      className={`line-input ${className ?? ''}`}
      placeholder={placeholder}
      value={value}
      style={style}
      readOnly={readOnly}
      tabIndex={tabIndex}
      onChange={(e) => onChange(e.target.value)}
      onKeyDown={(e) => {
        if (readOnly) return
        if (e.key === 'Enter' && !e.shiftKey) {
          e.preventDefault()
          onEnter()
        } else if (e.key === 'Backspace' && value === '') {
          e.preventDefault()
          onBackspaceEmpty()
        }
      }}
      onPaste={(e) => {
        if (readOnly) return
        const text = e.clipboardData.getData('text')
        if (text.includes('\n') || text.includes('\r')) {
          e.preventDefault()
          onPaste?.(text)
        }
      }}
    />
  )
}

function SortableLine({
  line, showCheckboxes, onUpdate, onCycleType, onToggleCheck, onPaste, onInsertAfter, onRemove,
  priorityMode, onPriorityPick, defaultSide
}: {
  line: NoteLine
  showCheckboxes: boolean
  onUpdate: (id: string, patch: Partial<NoteLine>) => void
  onCycleType: (id: string) => void
  onToggleCheck: (id: string) => void
  onPaste: (id: string, text: string) => void
  onInsertAfter: (id: string, nl?: NoteLine) => void
  onRemove: (id: string) => void
  priorityMode?: boolean
  onPriorityPick?: (id: string) => void
  defaultSide: 'high' | 'low'
}) {
  const {
    attributes, listeners, setNodeRef, transform, transition, isDragging,
  } = useSortable({ id: line.id, disabled: !!priorityMode })

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.4 : 1,
    zIndex: isDragging ? 50 : undefined,
  }

  const isTask = line.type === 'task'
  const showBox = isTask && showCheckboxes
  const dateInputRef = useRef<HTMLInputElement>(null)

  const openDatePicker = (fromInput: boolean): boolean => {
    const input = dateInputRef.current
    if (!input) return false
    if (typeof input.showPicker === 'function') {
      try {
        input.showPicker()
        return true
      } catch { /* fall back to native click */ }
    }
    input.focus()
    if (!fromInput) input.click()
    return false
  }

  const handleRowClick = (e: React.MouseEvent) => {
    if (!priorityMode) return
    e.preventDefault()
    e.stopPropagation()
    onPriorityPick?.(line.id)
  }

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={`group flex items-start gap-2 ${priorityMode ? 'cursor-pointer rounded-md hover:bg-amber-500/10' : ''}`}
      onClick={handleRowClick}
    >
      <div
        {...attributes}
        {...(priorityMode ? {} : listeners)}
        className={`mt-1.5 shrink-0 p-0.5 rounded transition-colors touch-none ${priorityMode ? 'text-muted/10 cursor-default' : 'cursor-grab active:cursor-grabbing text-muted/30 hover:text-amber-500'}`}
        onPointerDown={(e) => { if (!priorityMode) { listeners?.onPointerDown?.(e as any); e.stopPropagation() } }}
      >
        <GripVertical size={14} />
      </div>

      <button
        type="button"
        onClick={(e) => { if (priorityMode) { handleRowClick(e); return } e.stopPropagation(); onCycleType(line.id) }}
        className="mt-1.5 shrink-0 text-muted/60 hover:text-amber-500 transition-colors"
        title="Toggle: text / checkbox / heading"
      >
        {line.type === 'heading' ? <Heading1 size={16} /> : line.type === 'task' ? <Square size={16} /> : <Type size={16} />}
      </button>

      {showBox && (
        <button
          type="button"
          onClick={(e) => { if (priorityMode) { handleRowClick(e); return } e.stopPropagation(); onToggleCheck(line.id) }}
          className={`shrink-0 p-2 -m-2 rounded-md transition-all flex items-center justify-center min-w-[44px] min-h-[44px]`}
          aria-label={line.checked ? 'Mark incomplete' : 'Mark complete'}
        >
          <span className={`w-4 h-4 rounded border-2 flex items-center justify-center shrink-0 ${
            line.checked
              ? 'bg-amber-500 border-amber-500 text-white'
              : 'border-muted/50'
          }`}>
            {line.checked && <Check size={11} strokeWidth={3} />}
          </span>
        </button>
      )}

      {typeof line.priority === 'number' && (
        <span
          className="mt-1 shrink-0 inline-flex items-center justify-center min-w-[22px] h-[22px] px-1 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30 text-[14px] font-bold leading-none"
          title={`Priority ${line.priority}`}
        >
          {line.priority}
        </span>
      )}

      {isTask && line.checked && line.completedUntil && (
        <span className="mt-1 shrink-0 inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-700 dark:text-amber-300 text-[11px] font-semibold whitespace-nowrap" title={`Complete until ${line.completedUntil}`}>
          <CalendarDays size={11} />
          {formatShortDate(line.completedUntil)}
        </span>
      )}

      <div className="flex-1 min-w-0" data-line-id={line.id}>
        <AutoInput
          value={line.text}
          placeholder={line.type === 'heading' ? 'Heading' : line.type === 'task' ? 'List item' : 'Note'}
          className={
            line.type === 'heading'
              ? 'font-semibold'
              : isTask && line.checked
              ? 'line-through text-muted'
              : ''
          }
          readOnly={priorityMode}
          tabIndex={priorityMode ? -1 : 0}
          style={priorityMode ? { pointerEvents: 'none' } : undefined}
          onChange={(v) => onUpdate(line.id, { text: v })}
          onPaste={(v) => onPaste(line.id, v)}
          onEnter={() => onInsertAfter(line.id, { ...emptyLine(isTask ? 'task' : 'text'), side: line.side ?? defaultSide })}
          onBackspaceEmpty={() => {
            if (line.type !== 'text') {
              onUpdate(line.id, { type: 'text', checked: undefined, completedUntil: undefined })
            } else {
              onRemove(line.id)
            }
          }}
        />
      </div>

      {isTask && !priorityMode && (
        <div className="shrink-0 flex items-center gap-0.5 mt-0.5">
          {line.completedUntil && (
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); onUpdate(line.id, { completedUntil: undefined }) }}
              className="p-1.5 rounded text-muted/50 hover:text-red-500 transition-colors opacity-100 sm:opacity-0 sm:group-hover:opacity-100"
              title="Clear completion date"
            >
              <XIcon size={13} />
            </button>
          )}
          <div className="relative">
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); openDatePicker(false) }}
              className={`p-1.5 rounded transition-colors ${line.completedUntil ? 'text-amber-500' : 'text-muted/40 hover:text-amber-500 opacity-100 sm:opacity-0 sm:group-hover:opacity-100'}`}
              title="Complete until date"
            >
              <CalendarDays size={15} />
            </button>
            <input
              ref={dateInputRef}
              type="date"
              value={line.completedUntil || ''}
              className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
              aria-label="Complete until date"
              onClick={(e) => {
                e.stopPropagation()
                if (openDatePicker(true)) e.preventDefault()
              }}
              onChange={(e) => {
                const v = e.target.value
                if (v) {
                  const expired = v <= todayKolkata()
                  onUpdate(line.id, expired
                    ? { checked: false, completedUntil: undefined }
                    : { checked: true, completedUntil: v })
                } else {
                  onUpdate(line.id, { checked: false, completedUntil: undefined })
                }
              }}
            />
          </div>
        </div>
      )}
    </div>
  )
}

export default function LineEditor({ lines, showCheckboxes, readOnly, onChange, priorityMode, onPriorityPick, side }: Props) {
  const { settings } = useSettings()
  const defaultSide = side ?? 'high'
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } })
  )

  // Strip markers from rendered list but keep them for onChange passthrough
  const markers = markerLines(lines)
  const visibleLines = contentLines(lines)
  const lineIds = visibleLines.map((l) => l.id)

  const emit = (nextVisible: NoteLine[]) => {
    // Re-attach markers at the front (stable)
    onChange([...markers, ...nextVisible])
  }

  const update = (id: string, patch: Partial<NoteLine>) =>
    emit(visibleLines.map((l) => (l.id === id ? { ...l, ...patch } : l)))

  const insertAfter = (id: string, newLine?: NoteLine) => {
    const idx = visibleLines.findIndex((l) => l.id === id)
    const nl = newLine
      ? { ...newLine, side: newLine.side ?? defaultSide }
      : { ...emptyLine('text'), side: defaultSide }
    const copy = [...visibleLines]
    copy.splice(idx + 1, 0, nl)
    emit(copy)
    requestAnimationFrame(() => {
      const container = document.querySelector<HTMLDivElement>(`[data-line-id="${nl.id}"]`)
      const textarea = container?.querySelector<HTMLTextAreaElement>('textarea')
      textarea?.focus()
    })
  }

  const removeLine = (id: string) => {
    if (visibleLines.length <= 1) {
      emit([{ ...emptyLine('text'), side: defaultSide }])
      return
    }
    const idx = visibleLines.findIndex((l) => l.id === id)
    const copy = visibleLines.filter((l) => l.id !== id)
    emit(copy)
    const focusId = copy[Math.max(0, idx - 1)]?.id
    if (focusId) {
      requestAnimationFrame(() => {
        const container = document.querySelector<HTMLDivElement>(`[data-line-id="${focusId}"]`)
        const textarea = container?.querySelector<HTMLTextAreaElement>('textarea')
        if (textarea) {
          textarea.focus()
          const len = textarea.value.length
          textarea.setSelectionRange(len, len)
        }
      })
    }
  }

  const toggleCheck = (id: string) => {
    const line = visibleLines.find((l) => l.id === id)
    if (!line) return
    if (line.checked) {
      // manual uncheck: clear completedUntil
      update(id, { checked: false, completedUntil: undefined })
    } else {
      update(id, { checked: true })
    }
  }

  const cycleType = (id: string) => {
    const line = visibleLines.find((l) => l.id === id)
    if (!line) return
    const order: NoteLine['type'][] = ['text', 'task', 'heading']
    const next = order[(order.indexOf(line.type) + 1) % order.length]
    update(id, { type: next, checked: next === 'task' ? line.checked ?? false : undefined, completedUntil: next === 'task' ? line.completedUntil : undefined })
  }

  const handlePaste = (id: string, text: string) => {
    const idx = visibleLines.findIndex((l) => l.id === id)
    if (idx === -1) return
    const line = visibleLines[idx]
    const pastedLines = text.split(/\r?\n/)
    const newLines: NoteLine[] = pastedLines.map((t) => ({
      id: nanoid(12),
      type: line.type,
      text: t,
      side: line.side ?? defaultSide,
      ...(line.type === 'task' ? { checked: false } : {})
    }))
    const copy = [...visibleLines]
    copy.splice(idx, 1, ...newLines)
    emit(copy)
    const lastNewId = newLines[newLines.length - 1].id
    requestAnimationFrame(() => {
      const container = document.querySelector<HTMLDivElement>(`[data-line-id="${lastNewId}"]`)
      const textarea = container?.querySelector<HTMLTextAreaElement>('textarea')
      if (textarea) {
        textarea.focus()
        const len = textarea.value.length
        textarea.setSelectionRange(len, len)
      }
    })
  }

  const handleDragEnd = (event: DragEndEvent) => {
    if (priorityMode) return
    const { active, over } = event
    if (!over || active.id === over.id) return
    const oldIdx = visibleLines.findIndex((l) => l.id === active.id)
    const newIdx = visibleLines.findIndex((l) => l.id === over.id)
    if (oldIdx === -1 || newIdx === -1) return
    emit(arrayMove(visibleLines, oldIdx, newIdx))
  }

  if (readOnly) {
    return (
      <div className="space-y-0.5">
        {visibleLines.map((line) => {
          const isTask = line.type === 'task'
          const showBox = isTask && showCheckboxes
          return (
            <div key={line.id} className="flex items-start gap-2" data-line-id={line.id}>
              {showBox && (
                <button type="button" disabled
                  className={`mt-1 shrink-0 rounded-md border-2 flex items-center justify-center ${
                    line.checked ? 'bg-amber-500 border-amber-500 text-white' : 'border-muted/50'
                  }`}
                  style={{ width: 18, height: 18 }}
                >
                  {line.checked && <Check size={13} strokeWidth={3} />}
                </button>
              )}
              {typeof line.priority === 'number' && (
                <span className="mt-0.5 shrink-0 inline-flex items-center justify-center min-w-[20px] h-[20px] px-1 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30 text-[12px] font-bold leading-none">{line.priority}</span>
              )}
              {isTask && line.checked && line.completedUntil && (
                <span className="mt-0.5 shrink-0 inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-700 dark:text-amber-300 text-[11px] font-semibold whitespace-nowrap">
                  <CalendarDays size={11} />{formatShortDate(line.completedUntil)}
                </span>
              )}
              <div className="flex-1 min-w-0">
                <AutoInput
                  value={line.text}
                  readOnly
                  placeholder=""
                  className={
                    line.type === 'heading' ? 'font-semibold'
                      : isTask && line.checked ? 'line-through text-muted' : ''
                  }
                  style={line.type === 'heading' ? { fontSize: settings.headingFontSize } : undefined}
                  onChange={() => {}}
                  onEnter={() => {}}
                  onBackspaceEmpty={() => {}}
                />
              </div>
            </div>
          )
        })}
      </div>
    )
  }

  return (
    <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
      <SortableContext items={lineIds} strategy={verticalListSortingStrategy}>
        <div className="space-y-0.5">
          {visibleLines.map((line) => (
            <SortableLine
              key={line.id}
              line={line}
              showCheckboxes={showCheckboxes}
              onUpdate={update}
              onCycleType={cycleType}
              onToggleCheck={toggleCheck}
              onPaste={handlePaste}
              onInsertAfter={insertAfter}
              onRemove={removeLine}
              priorityMode={priorityMode}
              onPriorityPick={onPriorityPick}
              defaultSide={defaultSide}
            />
          ))}
        </div>
      </SortableContext>
    </DndContext>
  )
}



