import type { TimelineReminder } from './types'

export const REMINDERS_EXPORT_VERSION = 1

export interface RemindersExportPayload {
  version: number
  exportedAt: string
  reminders: TimelineReminder[]
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isTimelineReminder(value: unknown): value is TimelineReminder {
  if (!isRecord(value)) return false
  return (
    typeof value.id === 'string' &&
    (value.timelineId === 'real' || value.timelineId === 'plant') &&
    typeof value.eventId === 'string' &&
    typeof value.cropName === 'string' &&
    typeof value.action === 'string' &&
    typeof value.targetTime === 'number' &&
    typeof value.leadMinutes === 'number' &&
    typeof value.remindAt === 'number'
  )
}

export function buildRemindersExport(reminders: TimelineReminder[], now = new Date()): RemindersExportPayload {
  return {
    version: REMINDERS_EXPORT_VERSION,
    exportedAt: now.toISOString(),
    reminders: reminders.filter((item) => item.targetTime > now.getTime()),
  }
}

export function parseRemindersExport(raw: unknown, now = Date.now()): TimelineReminder[] {
  const list = Array.isArray(raw)
    ? raw
    : isRecord(raw) && Array.isArray(raw.reminders)
      ? raw.reminders
      : null
  if (!list) throw new Error('无效的提醒导出文件')
  return list.filter(isTimelineReminder).filter((item) => item.targetTime > now)
}

export function downloadRemindersJson(filename: string, payload: RemindersExportPayload) {
  if (typeof document === 'undefined') return
  const content = JSON.stringify(payload, null, 2)
  const blob = new Blob([content], { type: 'application/json;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  anchor.rel = 'noopener'
  document.body.appendChild(anchor)
  anchor.click()
  document.body.removeChild(anchor)
  URL.revokeObjectURL(url)
}

export function formatRemindersJsonFilename(date = new Date()) {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `farm-reminders-${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}.json`
}
