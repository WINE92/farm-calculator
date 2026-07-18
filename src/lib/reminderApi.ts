export type TimelineKind = 'real' | 'plant'

export interface RemoteReminderInput {
  timelineId: TimelineKind
  eventId: string
  cropName: string
  action: string
  targetTime: string
  leadMinutes: number
  notifyAt: string
}

export interface RemoteReminder extends RemoteReminderInput {
  id: string
  status: 'scheduled' | 'sent' | 'acknowledged' | 'cancelled' | 'expired'
}

export interface PushSubscriptionResult {
  id: string
  installationId: string
}

async function readJson<T>(response: Response): Promise<T> {
  const body = await response.json().catch(() => null)
  if (!response.ok) {
    throw new Error(body?.error ?? '提醒服务请求失败，请稍后重试')
  }
  return body as T
}

export async function registerPushSubscription(
  installationId: string,
  subscription: PushSubscriptionJSON,
  platform: 'ios' | 'android' | 'desktop',
) {
  const response = await fetch('/api/push/subscriptions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ installationId, subscription, platform }),
  })
  return readJson<PushSubscriptionResult>(response)
}

export async function createRemoteReminders(installationId: string, reminders: RemoteReminderInput[]) {
  const response = await fetch('/api/reminders', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ installationId, reminders }),
  })
  return readJson<{ reminders: RemoteReminder[] }>(response)
}

export async function updateRemoteReminder(
  installationId: string,
  id: string,
  update: { status?: 'acknowledged' | 'cancelled'; leadMinutes?: number; notifyAt?: string },
) {
  const response = await fetch(`/api/reminders/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ installationId, ...update }),
  })
  return readJson<{ reminder: RemoteReminder }>(response)
}

export async function cancelRemoteReminders(installationId: string, ids: string[]) {
  await Promise.all(ids.map(id => updateRemoteReminder(installationId, id, { status: 'cancelled' })))
}

export async function getRemoteReminders(installationId: string) {
  const response = await fetch(`/api/reminders?installationId=${encodeURIComponent(installationId)}`, { cache: 'no-store' })
  return readJson<{ reminders: RemoteReminder[] }>(response)
}

export async function snoozeRemoteReminder(installationId: string, id: string, minutes: 1 | 3 | 5) {
  const response = await fetch(`/api/reminders/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ installationId, snoozeMinutes: minutes }),
  })
  return readJson<{ reminder: RemoteReminder }>(response)
}
