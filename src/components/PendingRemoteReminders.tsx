'use client'

import { BellRing, Check, Clock3, X } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import {
  getRemoteReminders,
  snoozeRemoteReminder,
  updateRemoteReminder,
  type RemoteReminder,
} from '@/lib/reminderApi'
import {
  getInstallationId,
  isRemotePushEnabled,
  PUSH_STATUS_EVENT,
} from '@/lib/pushClient'

export default function PendingRemoteReminders() {
  const [reminders, setReminders] = useState<RemoteReminder[]>([])
  const [busyId, setBusyId] = useState<string | null>(null)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    if (!isRemotePushEnabled()) return
    try {
      const result = await getRemoteReminders(getInstallationId())
      setReminders(result.reminders)
      setError('')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '无法读取待处理提醒')
    }
  }, [])

  useEffect(() => {
    load()
    window.addEventListener(PUSH_STATUS_EVENT, load)
    return () => window.removeEventListener(PUSH_STATUS_EVENT, load)
  }, [load])

  async function finish(reminder: RemoteReminder, status: 'acknowledged' | 'cancelled') {
    setBusyId(reminder.id)
    try {
      await updateRemoteReminder(getInstallationId(), reminder.id, { status })
      setReminders(current => current.filter(item => item.id !== reminder.id))
      setError('')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '提醒更新失败')
    } finally {
      setBusyId(null)
    }
  }

  async function snooze(reminder: RemoteReminder, minutes: 1 | 3 | 5) {
    setBusyId(reminder.id)
    try {
      const result = await snoozeRemoteReminder(getInstallationId(), reminder.id, minutes)
      setReminders(current => current.map(item => item.id === reminder.id ? result.reminder : item))
      setError('')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '稍后提醒设置失败')
    } finally {
      setBusyId(null)
    }
  }

  if (!reminders.length && !error) return null

  return (
    <section className="mx-auto mt-4 max-w-4xl rounded-2xl border border-amber-400/30 bg-slate-900/80 p-5" aria-live="polite">
      <div className="flex items-center gap-2 text-amber-200">
        <BellRing size={20} aria-hidden="true" />
        <h2 className="font-bold">待处理提醒</h2>
      </div>
      {error && <p role="alert" className="mt-3 text-sm text-red-300">{error}</p>}
      <div className="mt-3 space-y-3">
        {reminders.map(reminder => (
          <article key={reminder.id} className="rounded-xl border border-slate-700 bg-slate-950/60 p-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <div className="font-semibold text-white">{reminder.cropName} · {reminder.action}</div>
                <div className="mt-1 text-xs text-slate-400">
                  {reminder.status === 'sent' ? '通知已发送，等待确认' : `计划 ${new Date(reminder.notifyAt).toLocaleString('zh-CN')} 提醒`}
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <button type="button" disabled={busyId === reminder.id} onClick={() => finish(reminder, 'acknowledged')} className="inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-2 text-sm font-semibold text-slate-950 transition hover:bg-emerald-400 disabled:cursor-wait disabled:opacity-50">
                  <Check size={17} aria-hidden="true" />已处理
                </button>
                {[1, 3, 5].map(minutes => (
                  <button key={minutes} type="button" disabled={busyId === reminder.id} onClick={() => snooze(reminder, minutes as 1 | 3 | 5)} className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-blue-400/30 bg-blue-400/10 px-3 py-2 text-sm text-blue-100 transition hover:bg-blue-400/20 disabled:cursor-wait disabled:opacity-50">
                    <Clock3 size={16} aria-hidden="true" />{minutes} 分钟
                  </button>
                ))}
                <button type="button" disabled={busyId === reminder.id} onClick={() => finish(reminder, 'cancelled')} className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-red-400/30 px-3 py-2 text-sm text-red-200 transition hover:bg-red-400/10 disabled:cursor-wait disabled:opacity-50">
                  <X size={16} aria-hidden="true" />取消
                </button>
              </div>
            </div>
          </article>
        ))}
      </div>
    </section>
  )
}
