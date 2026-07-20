import type { NotifierPermission } from './types'
import { isDesktopApp } from './desktop'

export function getReminderPermission(): NotifierPermission {
  if (isDesktopApp()) return 'granted'
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported'
  return Notification.permission
}

export function getNotificationStatusView(permission: NotifierPermission) {
  const base = 'reminder-status rounded-lg border px-3 py-2 text-[12px] leading-5 transition-all duration-300'

  if (isDesktopApp()) {
    return {
      text: 'Windows 客户端已连接，关闭窗口后仍可通过托盘提醒。',
      className: `${base} reminder-status-granted`,
      badge: '桌面端',
      accent: '主路线：系统通知 + 托盘常驻',
    }
  }

  if (permission === 'granted') {
    return {
      text: '浏览器通知已开启，到点后会自动提醒。',
      className: `${base} reminder-status-granted`,
      badge: '已授权',
      accent: '网页需保持开启；也可用 ICS 或 Windows 客户端',
    }
  }
  if (permission === 'denied') {
    return {
      text: '未授权，改用页面内提醒。',
      className: `${base} reminder-status-denied`,
      badge: '未授权',
      accent: '到点后会高亮对应时间轴，或导出 ICS',
    }
  }
  if (permission === 'unsupported') {
    return {
      text: '浏览器不支持通知。',
      className: `${base} reminder-status-denied`,
      badge: '不支持',
      accent: '请导出 ICS，或使用 Windows 客户端',
    }
  }
  return {
    text: '首次开启提醒时会请求浏览器通知权限。',
    className: `${base} reminder-status-pending`,
    badge: '待授权',
    accent: '推荐安装 Windows 客户端获得可靠提醒',
  }
}
