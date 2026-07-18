import { createClient } from '@supabase/supabase-js'

export function createSupabaseAdmin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY

  if (!url || !serviceRoleKey) {
    throw new Error('Supabase 服务端环境变量未配置')
  }

  return createClient(url, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
}

export function toApiReminder(row: Record<string, unknown>) {
  return {
    id: row.id,
    timelineId: row.timeline_id,
    eventId: row.event_id,
    cropName: row.crop_name,
    action: row.action,
    targetTime: row.target_time,
    leadMinutes: row.lead_minutes,
    notifyAt: row.notify_at,
    status: row.status,
  }
}
