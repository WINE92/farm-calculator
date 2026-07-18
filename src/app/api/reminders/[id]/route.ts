import { NextResponse } from 'next/server'
import { createSupabaseAdmin, toApiReminder } from '@/lib/supabaseAdmin'

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params
    const body = await request.json()
    const installationId = typeof body.installationId === 'string' ? body.installationId : ''
    if (!installationId) return NextResponse.json({ error: '缺少 installationId' }, { status: 400 })

    const update: Record<string, unknown> = { updated_at: new Date().toISOString() }
    if (['acknowledged', 'cancelled'].includes(body.status)) update.status = body.status
    if ([1, 3, 5].includes(body.snoozeMinutes)) {
      update.notify_at = new Date(Date.now() + body.snoozeMinutes * 60_000).toISOString()
      update.status = 'scheduled'
      update.locked_at = null
      update.sent_at = null
    }
    if (Number.isInteger(body.leadMinutes) && body.leadMinutes >= 0 && body.leadMinutes <= 10 && !Number.isNaN(Date.parse(body.notifyAt))) {
      update.lead_minutes = body.leadMinutes
      update.notify_at = body.notifyAt
      update.status = 'scheduled'
      update.locked_at = null
    }
    if (Object.keys(update).length === 1) return NextResponse.json({ error: '没有有效更新' }, { status: 400 })

    const supabase = createSupabaseAdmin()
    const { data: device } = await supabase.from('push_devices').select('id').eq('installation_id', installationId).maybeSingle()
    if (!device) return NextResponse.json({ error: '设备不存在' }, { status: 404 })
    const { data, error } = await supabase
      .from('remote_reminders')
      .update(update)
      .eq('id', id)
      .eq('device_id', device.id)
      .in('status', ['scheduled', 'sent'])
      .select()
      .single()
    if (error || !data) return NextResponse.json({ error: '提醒不存在或已经结束' }, { status: 404 })
    return NextResponse.json({ reminder: toApiReminder(data) })
  } catch (error) {
    console.error('Reminder update failed', error)
    return NextResponse.json({ error: '无法更新后台提醒' }, { status: 500 })
  }
}
