import type { TimelineReminder } from './types'
import { formatReminderTitle } from './schedule'
const PRODID = '-//Farm Calculator//Reminders//CN'
const EVENT_DURATION_MS = 5 * 60 * 1000
const ICS_MIME = 'text/calendar;charset=utf-8'
const SHARE_TIMEOUT_MS = 1200

function pad2(value: number) {
  return String(value).padStart(2, '0')
}

/** Format a Date as ICS UTC datetime: YYYYMMDDTHHMMSSZ */

export function formatIcsUtc(date: Date): string {
  return (
    `${date.getUTCFullYear()}` +
    `${pad2(date.getUTCMonth() + 1)}` +
    `${pad2(date.getUTCDate())}` +
    'T' +
    `${pad2(date.getUTCHours())}` +
    `${pad2(date.getUTCMinutes())}` +
    `${pad2(date.getUTCSeconds())}` +
    'Z'
  )
}

/** Escape text for ICS property values (RFC 5545). */

export function escapeIcsText(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
}

/** Fold long lines at 75 octets using CRLF + space continuation. */

export function foldIcsLine(line: string): string {
  if (line.length <= 75) return line
  const parts: string[] = []
  let remaining = line
  parts.push(remaining.slice(0, 75))
  remaining = remaining.slice(75)
  while (remaining.length > 0) {
    parts.push(` ${remaining.slice(0, 74)}`)
    remaining = remaining.slice(74)
  }
  return parts.join('\r\n')
}

function timelineLabel(timelineId: TimelineReminder['timelineId']) {
  return timelineId === 'real' ? '实时模拟' : '种植日程'
}

export function buildReminderUid(reminder: Pick<TimelineReminder, 'id'>, domain = 'farm-calculator.local') {
  const safeId = reminder.id.replace(/[^a-zA-Z0-9_.@-]/g, '-')
  return `${safeId}@${domain}`
}

export function buildIcsEvent(
  reminder: TimelineReminder,
  options?: { now?: Date },
): string {
  const now = options?.now ?? new Date()
  const start = new Date(reminder.targetTime)
  const end = new Date(reminder.targetTime + EVENT_DURATION_MS)
  const summary = `${reminder.cropName} · ${reminder.action}`
  const description = [
    formatReminderTitle(reminder),
    `来源：${timelineLabel(reminder.timelineId)}`,
    reminder.leadMinutes > 0 ? `提前 ${reminder.leadMinutes} 分钟提醒` : '到点提醒',
  ].join('\n')
  const lines = [
    'BEGIN:VEVENT',
    `UID:${buildReminderUid(reminder)}`,
    `DTSTAMP:${formatIcsUtc(now)}`,
    `DTSTART:${formatIcsUtc(start)}`,
    `DTEND:${formatIcsUtc(end)}`,
    `SUMMARY:${escapeIcsText(summary)}`,
    `DESCRIPTION:${escapeIcsText(description)}`,
  ]
  if (reminder.leadMinutes > 0) {
    lines.push('BEGIN:VALARM')
    lines.push('ACTION:DISPLAY')
    lines.push(`DESCRIPTION:${escapeIcsText(summary)}`)
    lines.push(`TRIGGER:-PT${reminder.leadMinutes}M`)
    lines.push('END:VALARM')
  } else {
    lines.push('BEGIN:VALARM')
    lines.push('ACTION:DISPLAY')
    lines.push(`DESCRIPTION:${escapeIcsText(summary)}`)
    lines.push('TRIGGER:PT0S')
    lines.push('END:VALARM')
  }
  lines.push('END:VEVENT')
  return lines.map(foldIcsLine).join('\r\n')
}

export function buildIcsCalendar(
  reminders: TimelineReminder[],
  options?: { now?: Date; calendarName?: string },
): string {
  const now = options?.now ?? new Date()
  const calendarName = options?.calendarName ?? '种植提醒'
  const sorted = [...reminders].sort((a, b) => a.targetTime - b.targetTime)
  const header = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    `PRODID:${PRODID}`,
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeIcsText(calendarName)}`,
  ].map(foldIcsLine)
  const events = sorted.map(reminder => buildIcsEvent(reminder, { now }))
  const footer = ['END:VCALENDAR']
  return `${[...header, ...events, ...footer].join('\r\n')}\r\n`
}

export function formatIcsFilename(date = new Date()): string {
  const stamp =
    `${date.getFullYear()}` +
    `${pad2(date.getMonth() + 1)}` +
    `${pad2(date.getDate())}` +
    `-${pad2(date.getHours())}` +
    `${pad2(date.getMinutes())}`
  return `farm-reminders-${stamp}.ics`
}

export function createIcsBlob(content: string): Blob {
  return new Blob([content], { type: ICS_MIME })
}

export function isLikelyMobileBrowser(userAgent = typeof navigator !== 'undefined' ? navigator.userAgent : ''): boolean {
  return /Android|webOS|iPhone|iPad|iPod|BlackBerry|Windows Phone/i.test(userAgent || '')
}

export function isLikelyAndroid(userAgent = typeof navigator !== 'undefined' ? navigator.userAgent : ''): boolean {
  return /Android/i.test(userAgent || '')
}

function delay(ms: number) {
  return new Promise<void>(resolve => {
    if (typeof window !== 'undefined' && typeof window.setTimeout === 'function') {
      window.setTimeout(() => resolve(), ms)
    } else {
      setTimeout(() => resolve(), ms)
    }
  })
}

function createIcsFile(filename: string, content: string): File {
  return new File([content], filename, { type: 'text/calendar' })
}

function isSecureBrowserContext(): boolean {
  return typeof window !== 'undefined' && window.isSecureContext
}

/** Probe whether Web Share can send an .ics file (mainly mobile browsers). */

export function canShareIcsFile(): boolean {
  if (!isSecureBrowserContext()) return false
  if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') return false
  try {
    const file = createIcsFile('probe.ics', 'BEGIN:VCALENDAR\r\nVERSION:2.0\r\nEND:VCALENDAR\r\n')
    if (typeof navigator.canShare === 'function') {
      return navigator.canShare({ files: [file] })
    }
    // iOS Safari often supports file share without canShare
    return isLikelyMobileBrowser() && !isLikelyAndroid()
  } catch {
    return false
  }
}

function triggerAnchor(href: string, filename?: string) {
  const anchor = document.createElement('a')
  anchor.href = href
  if (filename) anchor.download = filename
  anchor.rel = 'noopener'
  anchor.style.display = 'none'
  document.body.appendChild(anchor)
  anchor.click()
  document.body.removeChild(anchor)
}

/**
 * Trigger a browser download for an ICS file.
 * Uses blob URL first, then data-URL fallback (more reliable on some Android browsers).
 * Returns whether a download trigger was issued.
 */

export function downloadIcs(filename: string, content: string): boolean {
  if (typeof document === 'undefined') return false
  try {
    const url = URL.createObjectURL(createIcsBlob(content))
    triggerAnchor(url, filename)
    if (typeof window !== 'undefined') {
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000)
    }
    return true
  } catch {
    // continue to data URL
  }
  try {
    const dataUrl = `data:text/calendar;charset=utf-8,${encodeURIComponent(content)}`
    triggerAnchor(dataUrl, filename)
    return true
  } catch {
    return false
  }
}

/**
 * Open ICS without forcing download (same-tab navigation preferred; popups are often blocked on mobile).
 */

export function openIcs(content: string): boolean {
  if (typeof document === 'undefined' || typeof window === 'undefined') return false
  try {
    const url = URL.createObjectURL(createIcsBlob(content))
    // Prefer same-tab assign: popup blockers frequently swallow target=_blank on Android.
    window.location.assign(url)
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000)
    return true
  } catch {
    try {
      const dataUrl = `data:text/calendar;charset=utf-8,${encodeURIComponent(content)}`
      window.location.assign(dataUrl)
      return true
    } catch {
      return false
    }
  }
}

export type ShareIcsResult = 'shared' | 'aborted' | 'unsupported' | 'failed' | 'timeout'

/** Share ICS via Web Share API (files). */

export async function shareIcs(filename: string, content: string): Promise<ShareIcsResult> {
  if (!isSecureBrowserContext() || typeof navigator === 'undefined' || typeof navigator.share !== 'function') {
    return 'unsupported'
  }
  try {
    const file = createIcsFile(filename, content)
    const data: ShareData = {
      files: [file],
      title: '种植提醒',
      text: '导入手机日历',
    }
    if (typeof navigator.canShare === 'function' && !navigator.canShare(data)) {
      return 'unsupported'
    }
    await navigator.share(data)
    return 'shared'
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') return 'aborted'
    if (error instanceof Error && error.name === 'AbortError') return 'aborted'
    return 'failed'
  }
}

async function shareIcsWithTimeout(filename: string, content: string): Promise<ShareIcsResult> {
  let timedOut = false
  const timeoutPromise = delay(SHARE_TIMEOUT_MS).then(() => {
    timedOut = true
    return 'timeout' as const
  })
  const sharePromise = shareIcs(filename, content)
  const result = await Promise.race([sharePromise, timeoutPromise])
  // Let a late AbortError settle without unhandled rejection.
  void sharePromise.catch(() => undefined)
  if (result === 'timeout' || timedOut) return 'timeout'
  return result
}

export type ShareOrOpenIcsResult = 'shared' | 'opened' | 'downloaded' | 'aborted' | 'failed'

/**
 * Export ICS for phone/desktop calendars.
 * - Android / desktop: download .ics (primary, reliable)
 * - iOS: try Web Share files when available, else download
 * Does not claim one-tap calendar import on Android.
 */
export async function exportIcsForCalendar(
  filename: string,
  content: string,
): Promise<ShareOrOpenIcsResult> {
  // iOS enhancement only — Android file share is flaky and confuses users when both paths download.
  if (!isLikelyAndroid() && canShareIcsFile()) {
    const shared = await shareIcsWithTimeout(filename, content)
    if (shared === 'shared') return 'shared'
    if (shared === 'aborted') return 'aborted'
  }

  if (downloadIcs(filename, content)) {
    return 'downloaded'
  }

  return 'failed'
}

/** @deprecated Use exportIcsForCalendar */
export async function shareOrOpenIcs(
  filename: string,
  content: string,
): Promise<ShareOrOpenIcsResult> {
  return exportIcsForCalendar(filename, content)
}
