import {
  REMINDER_MAX_LEAD,
  REMINDER_MIN_LEAD,
  type ReminderCandidate,
  type TimelineReminder,
} from './types'

export function clampReminderLead(value: number) {
  if (!Number.isFinite(value)) return REMINDER_MIN_LEAD
  return Math.min(REMINDER_MAX_LEAD, Math.max(REMINDER_MIN_LEAD, Math.floor(value)))
}

export function clampEarlyReminderLead(value: number) {
  if (!Number.isFinite(value)) return 1
  return Math.min(REMINDER_MAX_LEAD, Math.max(1, Math.floor(value)))
}

/** Whether a relative offset (minutes from now) is already past for the given lead. */
export function isOffsetPast(offsetMinutes: number, leadMinutes: number, now = Date.now()) {
  const remindAt = now + (offsetMinutes - leadMinutes) * 60 * 1000
  return remindAt <= now
}

export function formatReminderCropName(cropName: string) {
  return `当前${cropName}作物`
}

export function formatReminderTitle(reminder: Pick<TimelineReminder, 'cropName' | 'action'>) {
  return `${formatReminderCropName(reminder.cropName)}需要${reminder.action}`
}

export function createReminderFromCandidate(
  candidate: Pick<ReminderCandidate, 'id' | 'timelineId' | 'eventId' | 'cropName' | 'action' | 'targetTime'>,
  leadMinutes: number,
  now = Date.now(),
): TimelineReminder {
  const lead = clampReminderLead(leadMinutes)
  const targetTime = now + Math.max(0, candidate.targetTime) * 60 * 1000
  return {
    id: candidate.id,
    timelineId: candidate.timelineId,
    eventId: candidate.eventId,
    cropName: candidate.cropName,
    action: candidate.action,
    targetTime,
    leadMinutes: lead,
    remindAt: targetTime - lead * 60 * 1000,
  }
}

export function applyLeadToReminder(
  reminder: TimelineReminder,
  leadMinutes: number,
): TimelineReminder {
  const lead = clampReminderLead(leadMinutes)
  return {
    ...reminder,
    leadMinutes: lead,
    remindAt: reminder.targetTime - lead * 60 * 1000,
  }
}

export function applyLeadToReminders(
  reminders: TimelineReminder[],
  leadMinutes: number,
  now = Date.now(),
): TimelineReminder[] {
  return reminders
    .map(reminder => applyLeadToReminder(reminder, leadMinutes))
    .filter(reminder => reminder.remindAt > now)
}

export interface RestoreRemindersResult {
  restored: TimelineReminder[]
  missedLeadCount: number
  expiredCount: number
}

/** Rehydrate stored reminders; missed lead times become on-time, expired are dropped. */
export function restoreReminders(
  items: TimelineReminder[],
  now = Date.now(),
): RestoreRemindersResult {
  let missedLeadCount = 0
  let expiredCount = 0
  const restored = items.flatMap(item => {
    if (item.remindAt > now) return [item]
    if (item.targetTime > now) {
      missedLeadCount += 1
      return [{ ...item, leadMinutes: 0, remindAt: item.targetTime }]
    }
    expiredCount += 1
    return []
  })
  return { restored, missedLeadCount, expiredCount }
}

export function sortRemindersByFireTime(reminders: TimelineReminder[]) {
  return [...reminders].sort((a, b) => a.remindAt - b.remindAt)
}
