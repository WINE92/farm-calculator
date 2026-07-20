import type { TimelineReminder } from './types'

export interface FarmDesktopInfo {
  isDesktop: boolean
  platform: string
  version: string
  isPackaged: boolean
}

export interface FarmDesktopApi {
  isDesktop: true
  getInfo: () => Promise<FarmDesktopInfo>
  getReminders: () => Promise<TimelineReminder[]>
  syncReminders: (reminders: TimelineReminder[]) => Promise<{ ok: boolean; count: number }>
  exportRemindersJson: () => Promise<{ ok: boolean; canceled?: boolean; path?: string; count?: number; error?: string }>
  importRemindersJson: () => Promise<{ ok: boolean; canceled?: boolean; count?: number; error?: string }>
  getAutostart: () => Promise<{ openAtLogin: boolean }>
  setAutostart: (openAtLogin: boolean) => Promise<{ openAtLogin: boolean }>
  showWindow: () => Promise<{ ok: boolean }>
  minimizeToTray: () => Promise<{ ok: boolean }>
  onReminderFired: (handler: (reminder: TimelineReminder) => void) => () => void
  onReminderFocus: (handler: (reminder: TimelineReminder) => void) => () => void
  onRemindersImported: (handler: (reminders: TimelineReminder[]) => void) => () => void
}

declare global {
  interface Window {
    farmDesktop?: FarmDesktopApi
    __TAURI_INTERNALS__?: unknown
    __TAURI__?: {
      core?: {
        invoke: (cmd: string, args?: Record<string, unknown>) => Promise<unknown>
      }
      event?: {
        listen: (
          event: string,
          handler: (event: { payload: unknown }) => void,
        ) => Promise<() => void>
      }
    }
  }
}

function hasTauriRuntime() {
  return typeof window !== 'undefined' && (!!window.__TAURI_INTERNALS__ || !!window.__TAURI__)
}

async function tauriInvoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  // Prefer official package when available, fallback to global.
  try {
    const mod = await import('@tauri-apps/api/core')
    return (await mod.invoke(cmd, args)) as T
  } catch {
    if (window.__TAURI__?.core?.invoke) {
      return (await window.__TAURI__.core.invoke(cmd, args)) as T
    }
    throw new Error('Tauri invoke unavailable')
  }
}

async function tauriListen<T>(event: string, handler: (payload: T) => void): Promise<() => void> {
  try {
    const mod = await import('@tauri-apps/api/event')
    return await mod.listen<T>(event, (e) => handler(e.payload))
  } catch {
    if (window.__TAURI__?.event?.listen) {
      return await window.__TAURI__.event.listen(event, (e) => handler(e.payload as T))
    }
    return () => {}
  }
}

function createTauriDesktopApi(): FarmDesktopApi {
  return {
    isDesktop: true,
    getInfo: async () => {
      const info = await tauriInvoke<FarmDesktopInfo>('get_info')
      return { ...info, isDesktop: true }
    },
    getReminders: () => tauriInvoke<TimelineReminder[]>('get_reminders'),
    syncReminders: (reminders) =>
      tauriInvoke<{ ok: boolean; count: number }>('sync_reminders', { reminders }),
    exportRemindersJson: () => tauriInvoke('export_reminders_json'),
    importRemindersJson: () => tauriInvoke('import_reminders_json'),
    getAutostart: () => tauriInvoke<{ openAtLogin: boolean }>('get_autostart'),
    setAutostart: (openAtLogin) =>
      tauriInvoke<{ openAtLogin: boolean }>('set_autostart', { open_at_login: openAtLogin }),
    showWindow: () => tauriInvoke<{ ok: boolean }>('show_window'),
    minimizeToTray: () => tauriInvoke<{ ok: boolean }>('minimize_to_tray'),
    onReminderFired: (handler) => {
      let off = () => {}
      void tauriListen<TimelineReminder>('reminders:fired', handler).then((unlisten) => {
        off = unlisten
      })
      return () => off()
    },
    onReminderFocus: (handler) => {
      let off = () => {}
      void tauriListen<TimelineReminder>('reminders:focus', handler).then((unlisten) => {
        off = unlisten
      })
      return () => off()
    },
    onRemindersImported: (handler) => {
      let off = () => {}
      void tauriListen<TimelineReminder[]>('reminders:imported', handler).then((unlisten) => {
        off = unlisten
      })
      return () => off()
    },
  }
}

let cachedApi: FarmDesktopApi | null = null

export function isDesktopApp() {
  if (typeof window === 'undefined') return false
  if (window.farmDesktop?.isDesktop) return true
  return hasTauriRuntime()
}

export function getDesktopApi(): FarmDesktopApi | null {
  if (typeof window === 'undefined') return null
  if (window.farmDesktop?.isDesktop) return window.farmDesktop
  if (!hasTauriRuntime()) return null
  if (!cachedApi) {
    cachedApi = createTauriDesktopApi()
    window.farmDesktop = cachedApi
  }
  return cachedApi
}
