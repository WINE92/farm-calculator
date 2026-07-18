import { NextResponse } from 'next/server'
import { createSupabaseAdmin } from '@/lib/supabaseAdmin'

export async function DELETE(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params
    const installationId = new URL(request.url).searchParams.get('installationId')
    if (!installationId) return NextResponse.json({ error: '缺少 installationId' }, { status: 400 })

    const { error } = await createSupabaseAdmin()
      .from('push_devices')
      .delete()
      .eq('id', id)
      .eq('installation_id', installationId)
    if (error) throw error
    return new NextResponse(null, { status: 204 })
  } catch (error) {
    console.error('Push subscription removal failed', error)
    return NextResponse.json({ error: '无法移除推送订阅' }, { status: 500 })
  }
}
