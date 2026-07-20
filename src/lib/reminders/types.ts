export type TimelineKind = 'real' | 'plant'

export type NotifierPermission = NotificationPermission | 'unsupported'

export interface TimelineReminder {
  id: string
  timelineId: TimelineKind
  eventId: string
  cropName: string
  action: string
  /** Absolute Unix timestamp (ms) when the action should happen. */
  targetTime: number
  leadMinutes: number
  /** Absolute Unix timestamp (ms) when the reminder should fire. */
  remindAt: number
}

export interface ReminderCandidate {
  id: string
  timelineId: TimelineKind
  eventId: string
  cropName: string
  action: string
  /** Minutes from now until the action. */
  targetTime: number
  disabled: boolean
}

export const REMINDER_STORAGE_KEY = 'farm-calculator-reminders'
export const REMINDER_MIN_LEAD = 0
export const REMINDER_MAX_LEAD = 10
