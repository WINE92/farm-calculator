import { NextResponse } from 'next/server'
import { createSupabaseAdmin, toApiReminder } from '@/lib/supabaseAdmin'

function validReminder(value: Record<string, unknown>) {
  return ['real', 'plant'].includes(String(value.timelineId))
    && typeof value.eventId === 'string'
    && typeof value.cropName === 'string'
    && typeof value.action === 'string'
    && Number.isInteger(value.leadMinutes)
    && Number(value.leadMinutes) >= 0
    && Number(value.leadMinutes) <= 10
    && !Number.isNaN(Date.parse(String(value.targetTime)))
    && !Number.isNaN(Date.parse(String(value.notifyAt)))
}

export async function POST(request: Request) {
  try {
    const body = await request.json()
    const installationId = typeof body.installationId === 'string' ? body.installationId : ''
    const reminders = Array.isArray(body.reminders) ? body.reminders : []
    if (!installationId || !reminders.length || reminders.length > 100 || !reminders.every(validReminder)) {
      return NextResponse.json({ error: '提醒参数无效' }, { status: 400 })
    }

    const supabase = createSupabaseAdmin()
    const { data: device, error: deviceError } = await supabase
      .from('push_devices')
      .select('id')
      .eq('installation_id', installationId)
      .single()
    if (deviceError || !device) return NextResponse.json({ error: '当前设备尚未启用后台提醒' }, { status: 404 })

    const rows = reminders.map((item: Record<string, unknown>) => ({
      device_id: device.id,
      timeline_id: item.timelineId,
      event_id: item.eventId,
      crop_name: item.cropName,
      action: item.action,
      target_time: item.targetTime,
      lead_minutes: item.leadMinutes,
      notify_at: item.notifyAt,
    }))
    const { data, error } = await supabase.from('remote_reminders').insert(rows).select()
    if (error) throw error
    return NextResponse.json({ reminders: data.map(toApiReminder) }, { status: 201 })
  } catch (error) {
    console.error('Reminder creation failed', error)
    return NextResponse.json({ error: '无法创建后台提醒' }, { status: 500 })
  }
}

export async function GET(request: Request) {
  try {
    const installationId = new URL(request.url).searchParams.get('installationId')
    if (!installationId) return NextResponse.json({ error: '缺少 installationId' }, { status: 400 })
    const supabase = createSupabaseAdmin()
    const { data: device } = await supabase.from('push_devices').select('id').eq('installation_id', installationId).maybeSingle()
    if (!device) return NextResponse.json({ reminders: [] })
    const { data, error } = await supabase
      .from('remote_reminders')
      .select()
      .eq('device_id', device.id)
      .in('status', ['scheduled', 'sent'])
      .order('notify_at')
    if (error) throw error
    return NextResponse.json({ reminders: data.map(toApiReminder) })
  } catch (error) {
    console.error('Reminder recovery failed', error)
    return NextResponse.json({ error: '无法恢复后台提醒' }, { status: 500 })
  }
}
