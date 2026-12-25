import type { NoteLine } from './types'
import { emptyLine } from './db'

export const SPLIT_MARKER_ID = '__split_meta__'

export function isMarker(line: NoteLine): boolean {
  return line.id === SPLIT_MARKER_ID || (line as any).split === true
}

export function isSplit(lines: NoteLine[]): boolean {
  return lines.some((l) => isMarker(l) && (l as any).split === true)
}

export function contentLines(lines: NoteLine[]): NoteLine[] {
  return lines.filter((l) => !isMarker(l))
}

export function effectiveSide(line: NoteLine): 'high' | 'low' {
  return line.side === 'low' ? 'low' : 'high'
}

export function markerLines(lines: NoteLine[]): NoteLine[] {
  return lines.filter((l) => isMarker(l))
}

export function setSplit(lines: NoteLine[], on: boolean): NoteLine[] {
  const content = contentLines(lines)
  if (!on) return content
  const marker: NoteLine & { split?: boolean } = { id: SPLIT_MARKER_ID, type: 'text', text: '', split: true }
  const hasMarker = lines.some((l) => isMarker(l))
  if (hasMarker) {
    return lines.map((l) => (isMarker(l) ? { ...l, split: true } : l))
  }
  // When turning on, default existing lines without side to 'high'
  const normalized = content.map((l) => (l.side ? l : { ...l, side: 'high' as const }))
  return [marker, ...normalized]
}

export function normalizeSplitSides(lines: NoteLine[]): NoteLine[] {
  if (!isSplit(lines)) return lines
  return lines.map((l) => {
    if (isMarker(l)) return l
    if (l.side === 'high' || l.side === 'low') return l
    return { ...l, side: 'high' as const }
  })
}

export function ensureSideHasLine(lines: NoteLine[], side: 'high' | 'low'): NoteLine[] {
  const content = contentLines(lines)
  const sideLines = content.filter((l) => l.side === side)
  if (sideLines.length > 0) return lines
  const nl = { ...emptyLine('task'), side }
  // insert after last line of the other side / marker
  const markers = markerLines(lines)
  if (side === 'high') {
    // place before first low line
    const idx = lines.findIndex((l) => !isMarker(l) && l.side === 'low')
    if (idx === -1) return [...lines, nl]
    const copy = [...lines]
    copy.splice(idx, 0, nl)
    return copy
  } else {
    return [...lines, nl]
  }
}

export function sortByPriority(lines: NoteLine[]): NoteLine[] {
  const withP: { line: NoteLine; idx: number }[] = []
  const withoutP: { line: NoteLine; idx: number }[] = []
  lines.forEach((line, idx) => {
    if (typeof line.priority === 'number' && !Number.isNaN(line.priority)) withP.push({ line, idx })
    else withoutP.push({ line, idx })
  })
  withP.sort((a, b) => (a.line.priority! - b.line.priority!) || (a.idx - b.idx))
  return [...withP.map((x) => x.line), ...withoutP.map((x) => x.line)]
}

export function nextPriority(lines: NoteLine[], side?: 'high' | 'low'): number {
  const scope = side ? lines.filter((l) => effectiveSide(l) === side) : lines
  let max = 0
  for (const l of scope) {
    if (typeof l.priority === 'number' && l.priority > max) max = l.priority
  }
  return max + 1
}

export function todayKolkata(): string {
  // en-CA gives YYYY-MM-DD
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
}

export function formatShortDate(isoDate: string): string {
  // isoDate is YYYY-MM-DD
  const [y, m, d] = isoDate.split('-').map(Number)
  if (!y || !m || !d) return isoDate
  const months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec']
  return `${d} ${months[m - 1] ?? ''}`
}

export function isExpiredCompletedUntil(line: NoteLine, today: string): boolean {
  return line.type === 'task' && !!line.checked && !!line.completedUntil && line.completedUntil <= today
}

export function expireCompletedUntilLines(lines: NoteLine[], today: string): { lines: NoteLine[]; changed: boolean } {
  return { lines, changed: false }
}

function compareDates(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0
}

export function sortActiveLines(lines: NoteLine[]): NoteLine[] {
  const withPriority: { line: NoteLine; idx: number }[] = []
  const withDate: { line: NoteLine; idx: number }[] = []
  const rest: NoteLine[] = []
  lines.forEach((line, idx) => {
    if (typeof line.priority === 'number' && !Number.isNaN(line.priority)) withPriority.push({ line, idx })
    else if (line.completedUntil) withDate.push({ line, idx })
    else rest.push(line)
  })
  withPriority.sort((a, b) => (a.line.priority! - b.line.priority!) || (a.idx - b.idx))
  withDate.sort((a, b) => compareDates(a.line.completedUntil!, b.line.completedUntil!) || (a.idx - b.idx))
  return [...withPriority.map((x) => x.line), ...withDate.map((x) => x.line), ...rest]
}

export function sortCompletedLines(lines: NoteLine[]): NoteLine[] {
  const withDate: { line: NoteLine; idx: number }[] = []
  const rest: NoteLine[] = []
  lines.forEach((line, idx) => {
    if (line.completedUntil) withDate.push({ line, idx })
    else rest.push(line)
  })
  withDate.sort((a, b) => compareDates(a.line.completedUntil!, b.line.completedUntil!) || (a.idx - b.idx))
  return [...withDate.map((x) => x.line), ...rest]
}


