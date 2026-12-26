import { useEffect, useRef, useState } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import {
  Pin, Archive, Trash2, Palette, EyeOff, Eye, RotateCcw, X,
  Image as ImageIcon, Bell, BellOff, Minimize2, Copy, ChevronDown, ChevronUp, PanelRight,
  Columns2, ListOrdered, Eraser, Type, ListChecks, ZoomIn, ZoomOut
} from 'lucide-react'
import { Capacitor } from '@capacitor/core'
import type { Note, NoteLine } from '@/lib/types'
import { useNotes } from '@/context/NotesContext'
import { useTheme } from '@/context/ThemeContext'
import { useSettings } from '@/context/SettingsContext'
import { COLOR_ORDER, NOTE_COLORS, noteBg, noteBorder } from '@/lib/colors'
import LineEditor from './LineEditor'
import RemindersList from './RemindersList'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/context/AuthContext'
import { contentLines, isSplit, setSplit, normalizeSplitSides, ensureSideHasLine, sortActiveLines, sortCompletedLines, nextPriority, markerLines, effectiveSide, SPLIT_MARKER_ID } from '@/lib/splitNote'

interface Props {
  note: Note
  noteRect?: DOMRect | null
  onClose: () => void
  onAddToSidebar?: () => void
  sidebarWidth?: number
  isMobileWeb?: boolean
  zoom?: number
  onZoomIn?: () => void
  onZoomOut?: () => void
}

function hasRealContent(note: Note) {
  const lines = contentLines(note.lines)
  return note.title.trim() !== '' || lines.some((l) => l.text.trim() !== '') || !!note.image_url
}

export default function NoteEditor({ note, noteRect, onClose, onAddToSidebar, sidebarWidth = 0, isMobileWeb = false, zoom = 1, onZoomIn, onZoomOut }: Props) {
  const { updateNote, saveNoteNow, trashNote, addNote, deleteForever } = useNotes()
  const { theme } = useTheme()
  const { user } = useAuth()
  const { settings } = useSettings()
  const [local, setLocal] = useState<Note>(note)
  const [showPalette, setShowPalette] = useState(false)
  const [collapseChecked, setCollapseChecked] = useState(false)
  const [collapseCheckedHigh, setCollapseCheckedHigh] = useState(false)
  const [collapseCheckedLow, setCollapseCheckedLow] = useState(false)
  const [priorityMode, setPriorityMode] = useState(false)
  const [narrow, setNarrow] = useState(() => typeof window !== 'undefined' && window.innerWidth < 640)
  const fileRef = useRef<HTMLInputElement>(null)
  const dirtyRef = useRef(false)

  useEffect(() => {
    if (typeof window === 'undefined') return
    const mq = window.matchMedia('(max-width: 639px)')
    const onChange = () => setNarrow(mq.matches)
    onChange()
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])

  useEffect(() => {
    if (!dirtyRef.current) setLocal(note)
  }, [note])

  useEffect(() => {
    document.body.classList.add('editor-open')
    return () => document.body.classList.remove('editor-open')
  }, [])

  const commit = (patch: Partial<Note>) => {
    dirtyRef.current = true
    setLocal((prev) => ({ ...prev, ...patch }))
    updateNote(note.id, patch)
  }

  const bg = noteBg(local.color, theme === 'dark')
  const bd = noteBorder(local.color, theme === 'dark')

  const close = async () => {
    if (!hasRealContent(local)) {
      try { await deleteForever(note.id) } catch { /* ignore */ }
      dirtyRef.current = false
      onClose()
      return
    }
    try { await saveNoteNow(note.id) } catch { /* ignore save errors on close */ }
    dirtyRef.current = false
    onClose()
  }

  const onImage = async (file: File) => {
    if (!user) return
    const ext = file.name.split('.').pop()
    const path = `${user.id}/${note.id}.${ext}`
    const { error } = await supabase.storage.from('note-images').upload(path, file, { upsert: true })
    if (error) { console.error(error); return }
    const { data } = supabase.storage.from('note-images').getPublicUrl(path)
    commit({ image_url: data.publicUrl })
  }

  const toggleCheckAll = () => {
    const content = contentLines(local.lines)
    const tasks = content.filter((l) => l.type === 'task')
    const allUnchecked = tasks.length > 0 && tasks.every((l) => !l.checked)
    const next = local.lines.map((l) => {
      if (l.type !== 'task') return l
      return { ...l, checked: allUnchecked }
    })
    commit({ lines: next })
  }

  const switchAllLineTypes = () => {
    const content = contentLines(local.lines)
    const allTask = content.length > 0 && content.every((l) => l.type === 'task')
    const target = allTask ? 'text' : 'task'
    commit({ lines: local.lines.map((l) => {
      if (l.id === SPLIT_MARKER_ID || (l as any).split) return l
      if (target === 'task') return { ...l, type: 'task' as const, checked: l.checked ?? false }
      return { ...l, type: 'text' as const }
    }) })
  }

  const duplicate = () => {
    addNote({
      title: local.title + ' (copy)',
      lines: local.lines.map((l) => {
        if (l.id === '__split_meta__' || (l as any).split) return { ...l }
        return { ...l, id: Math.random().toString(36).slice(2) }
      }),
      color: local.color,
      is_reminder_note: false
    })
  }

  const toggleSplit = () => {
    const currentlySplit = isSplit(local.lines)
    if (currentlySplit) {
      commit({ lines: setSplit(local.lines, false) })
    } else {
      let next = setSplit(local.lines, true)
      next = normalizeSplitSides(next)
      next = ensureSideHasLine(next, 'high')
      next = ensureSideHasLine(next, 'low')
      commit({ lines: next })
    }
  }

  const clearPriorities = () => {
    commit({ lines: local.lines.map((l) => {
      if (typeof l.priority !== 'number') return l
      const { priority: _p, ...rest } = l as any
      return rest as NoteLine
    }) })
  }

  const handlePriorityPick = (lineId: string, side?: 'high' | 'low') => {
    const line = local.lines.find((l) => l.id === lineId)
    if (!line) return
    if (line.checked) return
    if (typeof line.priority === 'number') return
    const scope = side ? contentLines(local.lines).filter((l) => effectiveSide(l) === side) : contentLines(local.lines)
    const n = nextPriority(scope)
    commit({ lines: local.lines.map((l) => (l.id === lineId ? { ...l, priority: n } : l)) })
  }

  if (!local?.lines) return null

  const split = isSplit(local.lines)
  const allContent = contentLines(local.lines)
  const allTask = allContent.length > 0 && allContent.every((l) => l.type === 'task')
  const noteDefaultLineType: 'task' | 'text' = allContent.length > 0 && allContent.every((l) => l.type !== 'task') ? 'text' : 'task'

  const buildSections = (lines: NoteLine[]) => {
    const textLines = lines.filter((l) => l.type !== 'task')
    const uncheckedTasks = lines.filter((l) => l.type === 'task' && !l.checked)
    const doneLines = sortCompletedLines(lines.filter((l) => l.type === 'task' && l.checked))
    const active = sortActiveLines([...textLines, ...uncheckedTasks])
    return { active, doneLines }
  }

  const renderColumn = (side: 'high' | 'low', label: string, collapse: boolean, setCollapse: (v: boolean) => void, stacked = false) => {
    const sideLines = allContent.filter((l) => effectiveSide(l) === side)
    const { active, doneLines } = buildSections(sideLines)
    return (
      <div className={`min-w-0 flex flex-col ${stacked ? 'w-full' : (side === 'high' ? 'flex-[13]' : 'flex-[7]')}`}>
        <div className="flex items-center gap-2 mb-2">
          <div className={`text-xs font-bold uppercase tracking-wide ${side === 'high' ? 'text-amber-600 dark:text-amber-400' : 'text-sky-600 dark:text-sky-400'}`}>{label}</div>
          <div className="flex-1 h-px bg-border" />
        </div>
        <div className={`${stacked ? '' : 'flex-1 min-h-0 min-w-0 overflow-y-auto overflow-x-hidden pr-1'}`}>
          <LineEditor
            lines={active}
            showCheckboxes={local.show_checkboxes}
            priorityMode={priorityMode}
            onPriorityPick={(id) => handlePriorityPick(id, side)}
            side={side}
            defaultLineType={noteDefaultLineType}
            compact
            onChange={(newActive) => commitSide(side, contentLines(newActive), doneLines)}
          />
          {doneLines.length > 0 && (
            <div className="my-2">
              <button
                onClick={() => setCollapse(!collapse)}
                className="w-full flex items-center gap-2 py-1.5 text-sm text-muted hover:text-text transition-colors"
              >
                <div className="flex-1 h-px bg-border" />
                <span className="flex items-center gap-1 text-xs font-medium whitespace-nowrap">
                  {collapse ? <ChevronDown size={13} /> : <ChevronUp size={13} />}
                  ✓ {doneLines.length} completed
                </span>
                <div className="flex-1 h-px bg-border" />
              </button>
            </div>
          )}
          <AnimatePresence initial={false}>
            {doneLines.length > 0 && !collapse && (
              <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.2 }}>
                <LineEditor
                  lines={doneLines}
                  showCheckboxes={local.show_checkboxes}
                  priorityMode={priorityMode}
                  onPriorityPick={(id) => handlePriorityPick(id, side)}
                  side={side}
                  defaultLineType={noteDefaultLineType}
                  compact
                  onChange={(newDone) => {
                    commitSide(side, active, contentLines(newDone))
                  }}
                />
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    )
  }

  const commitSide = (side: 'high' | 'low', newActive: NoteLine[], newDone: NoteLine[]) => {
    const markers = markerLines(local.lines)
    const otherSide = contentLines(local.lines)
      .filter((l) => effectiveSide(l) !== side)
      .map((l) => (l.side ? l : { ...l, side: 'high' as const }))
    const sideCombined = [...newActive, ...newDone].map((l) => ({ ...l, side }))
    const high = side === 'high' ? sideCombined : otherSide
    const low = side === 'low' ? sideCombined : otherSide.filter((l) => effectiveSide(l) === 'low')
    commit({ lines: [...markers, ...high, ...low] })
  }

  // non-split sections
  const { active: activeLines, doneLines } = buildSections(allContent)

  const vw = typeof window !== 'undefined' ? window.innerWidth : 640
  const vh = typeof window !== 'undefined' ? window.innerHeight : 800
  const desktop = vw >= 640
  const isNativeApp = Capacitor.isNativePlatform()
  const useMobileAppEditor = !desktop && isNativeApp
  const editorMaxW = split ? (desktop ? 'max-w-[1000px]' : 'max-w-[calc(100vw-1rem)]') : 'max-w-2xl'

  const toolbar = (isMobile: boolean) => (
    <>
      <Tool title={local.archived ? 'Unarchive' : 'Archive'} onClick={() => { commit({ archived: !local.archived }); close() }}>
        <Archive size={18} />
      </Tool>
      <Tool title="Move to trash" onClick={() => { if (note.pinned && !window.confirm('This note is pinned. Move it to trash?')) return; trashNote(note.id); dirtyRef.current = false; onClose() }}><Trash2 size={18} /></Tool>
      <Tool title="Add image" onClick={() => fileRef.current?.click()}><ImageIcon size={18} /></Tool>
      <Tool title={local.is_reminder_note ? 'Disable reminders' : 'Enable reminders'} onClick={() => commit({ is_reminder_note: !local.is_reminder_note })}>
        {local.is_reminder_note ? <Bell size={18} className="text-amber-500" /> : <BellOff size={18} />}
      </Tool>
      <Tool title={local.show_checkboxes ? 'Hide checkboxes' : 'Show checkboxes'} onClick={() => commit({ show_checkboxes: !local.show_checkboxes })}>
        {local.show_checkboxes ? <Eye size={18} /> : <EyeOff size={18} />}
      </Tool>
      <Tool title="Toggle check all" onClick={toggleCheckAll}><RotateCcw size={18} /></Tool>
      <Tool title={allTask ? 'Switch all lines to text' : 'Switch all lines to checkboxes'} onClick={switchAllLineTypes}>
        {allTask ? <Type size={18} /> : <ListChecks size={18} />}
      </Tool>
      <Tool title="Duplicate note" onClick={duplicate}><Copy size={18} /></Tool>
      <Tool title={local.collapsed ? 'Expand default' : 'Collapse by default'} onClick={() => commit({ collapsed: !local.collapsed })}>
        <Minimize2 size={18} />
      </Tool>
      <Tool title="Color" onClick={() => setShowPalette((s) => !s)}><Palette size={18} /></Tool>
      <Tool title={split ? 'Remove split' : 'Split into high focus / low focus'} onClick={toggleSplit}>
        <Columns2 size={18} className={split ? 'text-amber-500' : ''} />
      </Tool>
      <Tool title={priorityMode ? 'Exit priority mode' : 'Set priority'} onClick={() => setPriorityMode((m) => !m)}>
        <ListOrdered size={18} className={priorityMode ? 'text-amber-500' : ''} />
      </Tool>
      <Tool title="Reset priority" onClick={clearPriorities}><Eraser size={18} /></Tool>
      {!isMobile && onAddToSidebar && <Tool title="Pin to sidebar" onClick={() => { onAddToSidebar(); close() }}><PanelRight size={18} /></Tool>}
      <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={(e) => e.target.files?.[0] && onImage(e.target.files[0])} />
    </>
  )

  const bodyContent = () => (
    <>
      {priorityMode && (
        <div className="mb-2 px-2 py-1.5 rounded-lg bg-amber-500/10 text-amber-700 dark:text-amber-300 text-xs font-medium">
          Priority mode: tap lines in order
        </div>
      )}
      {split ? (
        narrow ? (
          <div className="flex flex-col gap-4 min-h-0">
            {renderColumn('high', 'High focus', collapseCheckedHigh, setCollapseCheckedHigh, true)}
            <div className="h-px bg-border shrink-0" />
            {renderColumn('low', 'Low focus', collapseCheckedLow, setCollapseCheckedLow, true)}
          </div>
        ) : (
          <div className="flex gap-3 min-h-0" style={{ minHeight: 120 }}>
            {renderColumn('high', 'High focus', collapseCheckedHigh, setCollapseCheckedHigh)}
            <div className="w-px bg-border self-stretch shrink-0" />
            {renderColumn('low', 'Low focus', collapseCheckedLow, setCollapseCheckedLow)}
          </div>
        )
      ) : (
        <>
          <LineEditor
            lines={activeLines}
            showCheckboxes={local.show_checkboxes}
            priorityMode={priorityMode}
            onPriorityPick={(id) => handlePriorityPick(id)}
            defaultLineType={noteDefaultLineType}
            onChange={(newActive) => {
              commit({ lines: [...markerLines(local.lines), ...contentLines(newActive), ...doneLines] })
            }}
          />

          {doneLines.length > 0 && (
            <div className="my-2">
              <button
                onClick={() => setCollapseChecked((c) => !c)}
                className="w-full flex items-center gap-2 py-1.5 text-sm text-muted hover:text-text transition-colors"
              >
                <div className="flex-1 h-px bg-border" />
                <span className="flex items-center gap-1 text-xs font-medium whitespace-nowrap">
                  {collapseChecked ? <ChevronDown size={13} /> : <ChevronUp size={13} />}
                  ✓ {doneLines.length} completed
                </span>
                <div className="flex-1 h-px bg-border" />
              </button>
            </div>
          )}

          <AnimatePresence initial={false}>
            {doneLines.length > 0 && !collapseChecked && (
              <motion.div
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: 'auto', opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                transition={{ duration: 0.2 }}
              >
                <LineEditor
                  lines={doneLines}
                  showCheckboxes={local.show_checkboxes}
                  priorityMode={priorityMode}
                  onPriorityPick={(id) => handlePriorityPick(id)}
                  defaultLineType={noteDefaultLineType}
                  onChange={(newDone) => commit({ lines: [...markerLines(local.lines), ...activeLines, ...contentLines(newDone)] })}
                />
              </motion.div>
            )}
          </AnimatePresence>
        </>
      )}
      {local.is_reminder_note && <div className="mt-3"><RemindersList noteId={note.id} /></div>}
    </>
  )

  if (useMobileAppEditor) {
    return (
      <>
        <div
          data-note-editor
          className="fixed inset-0 z-[52] bg-bg flex flex-col overflow-hidden"
          style={{ top: 0, height: '100dvh' }}
        >
          {local.image_url && (
            <div className="relative shrink-0">
              <img src={local.image_url} alt="" className="w-full max-h-48 object-cover" />
              <button
                onClick={() => commit({ image_url: null })}
                className="absolute top-2 right-2 bg-black/50 text-white rounded-full p-1 min-w-[44px] min-h-[44px] flex items-center justify-center"
              ><X size={14} /></button>
            </div>
          )}

          <div className="flex items-center px-3 pt-3 pb-1 shrink-0 safe-top">
            <button onClick={() => close()} className="p-2.5 rounded-full hover:bg-black/5 dark:hover:bg-white/10 text-muted min-w-[44px] min-h-[44px] flex items-center justify-center mr-1">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M15 18l-6-6 6-6"/></svg>
            </button>
            <input
              value={local.title}
              onChange={(e) => commit({ title: e.target.value })}
              placeholder="Title"
              className="line-input font-semibold flex-1"
              style={{ fontSize: `calc(${settings.headingFontSize}px * var(--note-zoom, 1))` }}
            />
            <button
              onClick={() => commit({ pinned: !local.pinned })}
              className={`p-2 rounded-full transition-colors ${local.pinned ? 'text-amber-500' : 'text-muted/60 hover:text-amber-500'}`}
            ><Pin size={18} fill={local.pinned ? 'currentColor' : 'none'} /></button>
          </div>

          <div className="px-3 py-2 flex-1 min-h-0 overflow-y-auto">
            {bodyContent()}
          </div>

          <div className="flex items-center gap-1 px-3 py-2 border-t border-black/5 dark:border-white/5 flex-wrap flex-shrink-0 safe-bottom">
            {toolbar(true)}
            <div className="ml-auto flex items-center gap-1">
              <button onClick={() => close()} className="text-sm font-medium px-4 py-2.5 rounded-lg bg-amber-500 text-white hover:bg-amber-600 transition-colors min-h-[44px]">
                Done
              </button>
            </div>
          </div>

          {showPalette && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              className="px-4 pb-3 flex flex-wrap gap-2 shrink-0"
            >
              {COLOR_ORDER.map((c) => (
                <button
                  key={c}
                  onClick={() => { commit({ color: c }); setShowPalette(false) }}
                  className="w-9 h-9 rounded-full border-2 transition-transform hover:scale-110"
                  style={{ backgroundColor: theme === 'dark' ? NOTE_COLORS[c].dark : NOTE_COLORS[c].light, borderColor: local.color === c ? '#f59e0b' : 'transparent' }}
                  title={NOTE_COLORS[c].name}
                />
              ))}
            </motion.div>
          )}
        </div>
      </>
    )
  }

  const reservedRight = desktop ? sidebarWidth : 0
  const editorW = desktop
    ? (split ? Math.min(1000, vw - 32 - sidebarWidth) : Math.min(640, vw - 32))
    : (split ? Math.min(1000, vw - 16) : Math.min(640, vw - 16))

  let initial: Record<string, any>
  let animate: Record<string, any>
  let exit: Record<string, any>

  if (noteRect) {
    const cx = noteRect.left + noteRect.width / 2
    const cy = noteRect.top + noteRect.height / 2
    const sX = noteRect.width / editorW
    const s = Math.min(sX, 1)
    const startTop = cy - noteRect.height / 2
    const startLeft = cx - editorW * s / 2
    const endTop = desktop ? '50%' : 24
    const endLeft = desktop ? (vw - sidebarWidth - editorW) / 2 : Math.max(8, (vw - editorW) / 2)

    initial = { position: 'fixed' as const, top: startTop, left: startLeft, width: editorW, scale: s, borderRadius: 12, opacity: 1 }
    animate = { position: 'fixed' as const, top: endTop, left: endLeft, width: editorW, y: desktop ? '-50%' : 0, scale: 1, borderRadius: 16, opacity: 1 }
    exit = { position: 'fixed' as const, top: startTop, left: startLeft, width: editorW, scale: s, borderRadius: 12, opacity: 0 }
  } else {
    const endTop = desktop ? '50%' : 24
    const endLeft = desktop ? (vw - sidebarWidth - editorW) / 2 : Math.max(8, (vw - editorW) / 2)
    initial = { position: 'fixed' as const, top: endTop, left: endLeft, width: editorW, y: desktop ? '-40%' : 40, scale: 0.92, opacity: 0 }
    animate = { position: 'fixed' as const, top: endTop, left: endLeft, width: editorW, y: desktop ? '-50%' : 0, scale: 1, opacity: 1 }
    exit = { position: 'fixed' as const, top: endTop, left: endLeft, width: editorW, y: desktop ? '-45%' : 20, scale: 0.94, opacity: 0 }
  }

  return (
    <>
      <motion.div
        className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm"
        style={{ right: reservedRight }}
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.15 }}
        onClick={() => close()}
      />

      <div className="fixed inset-0 z-[52] pointer-events-none" style={{ right: reservedRight }} onClick={() => close()}>
        <div className={`w-full h-full flex ${desktop ? 'items-center justify-center p-4' : 'items-start justify-center p-2 pt-3'}`}>
          <motion.div
            data-note-editor
            className={`pointer-events-auto w-full ${editorMaxW} flex flex-col ${desktop ? 'max-h-[calc(100dvh-6rem)] sm:max-h-[85vh]' : 'max-h-[calc(100dvh-1.5rem)]'} overflow-hidden`}
            style={{ backgroundColor: bg, borderColor: bd, borderWidth: 1 }}
            initial={initial}
            animate={animate}
            exit={exit}
            transition={{ type: 'spring', stiffness: 420, damping: 32 }}
            onClick={(e) => e.stopPropagation()}
          >
            {local.image_url && (
              <div className="relative">
                <img src={local.image_url} alt="" className="w-full max-h-56 object-cover" />
                <button
                  onClick={() => commit({ image_url: null })}
                  className="absolute top-2 right-2 bg-black/50 text-white rounded-full p-1"
                ><X size={14} /></button>
              </div>
            )}

            <div className="flex items-center justify-between px-3 pt-3">
              <input
                value={local.title}
                onChange={(e) => commit({ title: e.target.value })}
                placeholder="Title"
                className="line-input font-semibold flex-1"
                style={{ fontSize: `calc(${settings.headingFontSize}px * var(--note-zoom, 1))` }}
              />
              <button
                onClick={() => commit({ pinned: !local.pinned })}
                className={`p-2 rounded-full transition-colors ${local.pinned ? 'text-amber-500' : 'text-muted/60 hover:text-amber-500'}`}
              ><Pin size={18} fill={local.pinned ? 'currentColor' : 'none'} /></button>
            </div>

            <div className="px-3 py-2 flex-1 min-h-0 overflow-y-auto">
              {bodyContent()}
            </div>

            <div className="flex items-center gap-1 px-3 py-2 border-t border-black/5 dark:border-white/5 flex-wrap flex-shrink-0">
              {toolbar(false)}
              <div className="ml-auto flex items-center gap-1 shrink-0">
                {isMobileWeb && (
                  <div className="flex items-center rounded-full border border-border bg-surface mr-1">
                    <button onClick={onZoomOut} disabled={zoom <= 0.8}
                      className="p-1.5 text-muted hover:bg-black/5 dark:hover:bg-white/10 rounded-l-full min-w-[32px] min-h-[32px] flex items-center justify-center disabled:opacity-40" title="Zoom out" aria-label="Zoom out">
                      <ZoomOut size={14} />
                    </button>
                    <span className="text-[10px] font-medium text-muted w-8 text-center tabular-nums select-none">{Math.round(zoom * 100)}%</span>
                    <button onClick={onZoomIn} disabled={zoom >= 2}
                      className="p-1.5 text-muted hover:bg-black/5 dark:hover:bg-white/10 rounded-r-full min-w-[32px] min-h-[32px] flex items-center justify-center disabled:opacity-40" title="Zoom in" aria-label="Zoom in">
                      <ZoomIn size={14} />
                    </button>
                  </div>
                )}
                <button onClick={() => close()} className="text-sm font-medium px-4 py-2.5 rounded-lg bg-amber-500 text-white hover:bg-amber-600 transition-colors min-h-[44px]">
                  Done
                </button>
              </div>
            </div>

            {showPalette && (
              <motion.div
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: 'auto', opacity: 1 }}
                className="px-4 pb-3 flex flex-wrap gap-2"
              >
                {COLOR_ORDER.map((c) => (
                  <button
                    key={c}
                    onClick={() => { commit({ color: c }); setShowPalette(false) }}
                    className="w-9 h-9 rounded-full border-2 transition-transform hover:scale-110"
                    style={{ backgroundColor: theme === 'dark' ? NOTE_COLORS[c].dark : NOTE_COLORS[c].light, borderColor: local.color === c ? '#f59e0b' : 'transparent' }}
                    title={NOTE_COLORS[c].name}
                  />
                ))}
              </motion.div>
            )}
          </motion.div>
        </div>
      </div>
    </>
  )
}

function Tool({ children, title, onClick }: { children: React.ReactNode; title: string; onClick: () => void }) {
  return (
    <button onClick={onClick} title={title} className="p-2.5 rounded-full text-muted hover:bg-black/5 dark:hover:bg-white/10 hover:text-amber-500 transition-colors min-w-[44px] min-h-[44px] flex items-center justify-center">
      {children}
    </button>
  )
}



