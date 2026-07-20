export type {
  TimelineKind,
  NotifierPermission,
  TimelineReminder,
  ReminderCandidate,
} from './types'

export {
  REMINDER_STORAGE_KEY,
  REMINDER_MIN_LEAD,
  REMINDER_MAX_LEAD,
} from './types'

export {
  clampReminderLead,
  clampEarlyReminderLead,
  isOffsetPast,
  formatReminderCropName,
  formatReminderTitle,
  createReminderFromCandidate,
  applyLeadToReminder,
  applyLeadToReminders,
  restoreReminders,
  sortRemindersByFireTime,
} from './schedule'

export {
  getReminderPermission,
  getNotificationStatusView,
} from './notify'

export {
  formatIcsUtc,
  escapeIcsText,
  foldIcsLine,
  buildReminderUid,
  buildIcsEvent,
  buildIcsCalendar,
  formatIcsFilename,
  createIcsBlob,
  isLikelyMobileBrowser,
  isLikelyAndroid,
  canShareIcsFile,
  downloadIcs,
  openIcs,
  shareIcs,
  exportIcsForCalendar,
  shareOrOpenIcs,
} from './ics'
export type { ShareIcsResult, ShareOrOpenIcsResult } from './ics'

export {
  REMINDERS_EXPORT_VERSION,
  buildRemindersExport,
  parseRemindersExport,
  downloadRemindersJson,
  formatRemindersJsonFilename,
} from './sync'
export type { RemindersExportPayload } from './sync'

export {
  isDesktopApp,
  getDesktopApi,
} from './desktop'
export type { FarmDesktopApi, FarmDesktopInfo } from './desktop'
