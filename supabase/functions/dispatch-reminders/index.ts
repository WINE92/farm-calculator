import { createClient } from 'npm:@supabase/supabase-js@2'
import webpush from 'npm:web-push@3.6.7'

const supabaseUrl = Deno.env.get('SUPABASE_URL')!
const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
const cronSecret = Deno.env.get('CRON_SECRET')!
const publicKey = Deno.env.get('VAPID_PUBLIC_KEY')!
const privateKey = Deno.env.get('VAPID_PRIVATE_KEY')!
const configuredSubject = Deno.env.get('VAPID_SUBJECT')!
const subject = configuredSubject.includes(':') ? configuredSubject : `mailto:${configuredSubject}`

webpush.setVapidDetails(subject, publicKey, privateKey)

Deno.serve(async request => {
  if (request.method !== 'POST') return new Response('Method not allowed', { status: 405 })
  if (!cronSecret || request.headers.get('x-cron-secret') !== cronSecret) {
    return new Response('Unauthorized', { status: 401 })
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { data: reminders, error } = await supabase.rpc('claim_due_reminders', { batch_size: 100 })
  if (error) {
    console.error('Could not claim reminders', error)
    return Response.json({ error: 'claim_failed' }, { status: 500 })
  }

  let sent = 0
  let failed = 0
  for (const reminder of reminders ?? []) {
    const { data: device } = await supabase
      .from('push_devices')
      .select('id, endpoint, p256dh, auth')
      .eq('id', reminder.device_id)
      .maybeSingle()

    if (!device) {
      await supabase.from('remote_reminders').update({ status: 'expired', locked_at: null, last_error: 'device_missing' }).eq('id', reminder.id)
      failed += 1
      continue
    }

    const payload = JSON.stringify({
      reminderId: reminder.id,
      eventId: reminder.event_id,
      cropName: reminder.crop_name,
      action: reminder.action,
      title: `${reminder.crop_name}需要${reminder.action}`,
      body: '农场任务提醒时间到了',
      url: `/?reminderId=${encodeURIComponent(reminder.id)}&eventId=${encodeURIComponent(reminder.event_id)}`,
    })

    try {
      await webpush.sendNotification({
        endpoint: device.endpoint,
        keys: { p256dh: device.p256dh, auth: device.auth },
      }, payload, { TTL: 300, urgency: 'high' })
      await supabase.from('remote_reminders').update({
        status: 'sent',
        sent_at: new Date().toISOString(),
        locked_at: null,
        last_error: null,
        updated_at: new Date().toISOString(),
      }).eq('id', reminder.id)
      sent += 1
    } catch (cause) {
      const pushError = cause as { statusCode?: number; message?: string }
      if (pushError.statusCode === 404 || pushError.statusCode === 410) {
        await supabase.from('push_devices').delete().eq('id', device.id)
      } else {
        const failures = reminder.failure_count + 1
        const terminal = failures >= 3
        const retryAt = new Date(Date.now() + 2 ** (failures - 1) * 60_000).toISOString()
        await supabase.from('remote_reminders').update({
          status: terminal ? 'expired' : 'scheduled',
          failure_count: failures,
          notify_at: terminal ? reminder.notify_at : retryAt,
          locked_at: null,
          last_error: String(pushError.message ?? 'push_failed').slice(0, 500),
          updated_at: new Date().toISOString(),
        }).eq('id', reminder.id)
      }
      failed += 1
    }
  }

  return Response.json({ claimed: reminders?.length ?? 0, sent, failed })
})
