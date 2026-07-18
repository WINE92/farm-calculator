'use client'

import { BellRing, CheckCircle2, LoaderCircle, Smartphone } from 'lucide-react'
import { useEffect, useState } from 'react'
import { registerPushSubscription } from '@/lib/reminderApi'
import {
  getInstallationId,
  PUSH_DEVICE_KEY,
  PUSH_STATUS_EVENT,
  urlBase64ToUint8Array,
} from '@/lib/pushClient'

type SetupState = 'checking' | 'hidden' | 'unavailable' | 'install-required' | 'ready' | 'enabling' | 'enabled' | 'denied' | 'error'

class SetupTimeoutError extends Error {}

function withTimeout<T>(promise: Promise<T>, milliseconds: number, message: string) {
  return Promise.race([
    promise,
    new Promise<never>((_, reject) => {
      window.setTimeout(() => reject(new SetupTimeoutError(message)), milliseconds)
    }),
  ])
}

function isIos() {
  return /iPad|iPhone|iPod/.test(navigator.userAgent)
    || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1)
}

function isMobileDevice() {
  return isIos() || /Android/.test(navigator.userAgent)
}

function isStandalone() {
  return window.matchMedia('(display-mode: standalone)').matches
    || ('standalone' in navigator && (navigator as Navigator & { standalone?: boolean }).standalone === true)
}

function getPlatform(): 'ios' | 'android' | 'desktop' {
  if (isIos()) return 'ios'
  if (/Android/.test(navigator.userAgent)) return 'android'
  return 'desktop'
}

function getEnableErrorMessage(error: unknown) {
  if (error instanceof SetupTimeoutError) return error.message
  const candidate = error as { name?: string; message?: string }
  if (candidate.name === 'NotAllowedError') {
    return '通知或推送权限未获允许，请在浏览器和系统设置中检查通知权限。'
  }
  if (candidate.name === 'AbortError' || /push service|registration failed|network/i.test(candidate.message ?? '')) {
    return '无法连接浏览器推送服务。Android Chrome 依赖 Google/FCM，请确认设备具备 Google 服务且当前网络可以访问；否则无法使用 Web Push。'
  }
  return '启用失败。请检查浏览器通知权限、系统推送服务与当前网络后重试。'
}

export default function PushReminderSetup() {
  const [state, setState] = useState<SetupState>('checking')
  const [message, setMessage] = useState('正在检查手机后台提醒支持情况…')

  useEffect(() => {
    let cancelled = false
    async function restore() {
      if (!isMobileDevice()) {
        setState('hidden')
        return
      }
      if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
        setState('unavailable')
        setMessage('当前浏览器不支持 Web Push，请继续使用网页内提醒。')
        return
      }
      if (isIos() && !isStandalone()) {
        setState('install-required')
        setMessage('iPhone 请先用 Safari“添加到主屏幕”，再从主屏幕打开应用。')
        return
      }
      try {
        await withTimeout(navigator.serviceWorker.register('/sw.js', { scope: '/' }), 10_000, 'Service Worker 注册超时，请刷新页面后重试。')
        const registration = await withTimeout(navigator.serviceWorker.ready, 10_000, 'Service Worker 启动超时，请刷新页面后重试。')
        const subscription = await withTimeout(registration.pushManager.getSubscription(), 10_000, '读取推送订阅超时，请检查浏览器推送服务。')
        if (cancelled) return
        if (subscription && Notification.permission === 'granted') {
          const result = await registerPushSubscription(getInstallationId(), subscription.toJSON(), getPlatform())
          window.localStorage.setItem(PUSH_DEVICE_KEY, result.id)
          window.dispatchEvent(new Event(PUSH_STATUS_EVENT))
          setState('enabled')
          setMessage('手机后台提醒已启用，由服务器按时推送。')
        } else if (Notification.permission === 'denied') {
          setState('denied')
          setMessage('通知权限已关闭，请在系统设置中允许后再返回。')
        } else {
          setState('ready')
          setMessage('启用后，即使关闭网页也可接收服务器推送。')
        }
      } catch (error) {
        if (!cancelled) {
          setState('error')
          setMessage(getEnableErrorMessage(error))
        }
      }
    }
    restore()
    return () => { cancelled = true }
  }, [])

  async function enable() {
    setState('enabling')
    setMessage('正在申请通知权限并注册此设备…')
    try {
      const permission = await withTimeout(Notification.requestPermission(), 20_000, '等待通知授权超时，请检查浏览器是否弹出了权限请求。')
      if (permission !== 'granted') {
        setState('denied')
        setMessage('未获得通知权限。请在系统设置中允许通知后再返回。')
        return
      }
      const registration = await withTimeout(navigator.serviceWorker.ready, 10_000, 'Service Worker 启动超时，请刷新页面后重试。')
      const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY
      if (!publicKey) throw new Error('VAPID public key missing')
      const subscription = await withTimeout(registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(publicKey),
      }), 20_000, '连接浏览器推送服务超时。Android Chrome 需要可用的 Google/FCM 网络。')
      const result = await withTimeout(
        registerPushSubscription(getInstallationId(), subscription.toJSON(), getPlatform()),
        15_000,
        '保存设备订阅超时，请检查网络后重试。',
      )
      window.localStorage.setItem(PUSH_DEVICE_KEY, result.id)
      window.dispatchEvent(new Event(PUSH_STATUS_EVENT))
      setState('enabled')
      setMessage('手机后台提醒已启用，由服务器按时推送。')
    } catch (error) {
      console.error('Push enable failed', error)
      setState('error')
      setMessage(getEnableErrorMessage(error))
    }
  }

  const canEnable = state === 'ready' || state === 'error'

  if (state === 'hidden') return null

  return (
    <section className="mx-auto mt-8 max-w-4xl rounded-2xl border border-emerald-400/30 bg-slate-900/80 p-5 shadow-xl shadow-emerald-950/20" aria-live="polite">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-start gap-3">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-emerald-400/15 text-emerald-300">
            {state === 'enabled' ? <CheckCircle2 aria-hidden="true" /> : <Smartphone aria-hidden="true" />}
          </div>
          <div>
            <h2 className="text-lg font-bold text-white">手机后台提醒</h2>
            <p className="mt-1 max-w-2xl text-sm leading-6 text-slate-300">{message}</p>
            <p className="mt-1 text-xs leading-5 text-slate-400">到达时间仍会受手机网络、专注模式和系统通知设置影响。</p>
          </div>
        </div>
        {canEnable && (
          <button type="button" onClick={enable} className="inline-flex min-h-12 shrink-0 cursor-pointer items-center justify-center gap-2 rounded-xl bg-emerald-500 px-5 py-3 font-semibold text-slate-950 transition hover:bg-emerald-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-300 active:bg-emerald-600">
            <BellRing size={20} aria-hidden="true" />
            启用手机后台提醒
          </button>
        )}
        {(state === 'checking' || state === 'enabling') && <LoaderCircle className="shrink-0 animate-spin text-emerald-300" aria-hidden="true" />}
      </div>
    </section>
  )
}
