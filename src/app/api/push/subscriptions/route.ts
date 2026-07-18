import { NextResponse } from 'next/server'
import { createSupabaseAdmin } from '@/lib/supabaseAdmin'

function isSubscription(value: unknown): value is PushSubscriptionJSON {
  if (!value || typeof value !== 'object') return false
  const candidate = value as PushSubscriptionJSON
  return typeof candidate.endpoint === 'string'
    && typeof candidate.keys?.p256dh === 'string'
    && typeof candidate.keys?.auth === 'string'
}

export async function POST(request: Request) {
  try {
    const body = await request.json()
    const installationId = typeof body.installationId === 'string' ? body.installationId : ''
    const platform = ['ios', 'android', 'desktop'].includes(body.platform) ? body.platform : null
    if (!installationId || !isSubscription(body.subscription)) {
      return NextResponse.json({ error: '订阅参数不完整' }, { status: 400 })
    }

    const supabase = createSupabaseAdmin()
    const { data, error } = await supabase
      .from('push_devices')
      .upsert({
        installation_id: installationId,
        endpoint: body.subscription.endpoint,
        p256dh: body.subscription.keys!.p256dh,
        auth: body.subscription.keys!.auth,
        platform,
        updated_at: new Date().toISOString(),
      }, { onConflict: 'installation_id' })
      .select('id, installation_id')
      .single()

    if (error) throw error
    return NextResponse.json({ id: data.id, installationId: data.installation_id })
  } catch (error) {
    console.error('Push subscription registration failed', error)
    return NextResponse.json({ error: '无法保存推送订阅' }, { status: 500 })
  }
}
