'use client'

import { useEffect, useMemo, useState } from 'react'
import { isDesktopApp } from '@/lib/reminders'

type DownloadFile = {
  kind: string
  name: string
  path: string
  size: number
  sha256: string
}

type LatestManifest = {
  version: string
  generatedAt?: string
  platform?: string
  setup: DownloadFile | null
  portable: DownloadFile | null
  files: DownloadFile[]
}

function formatBytes(size: number) {
  if (!Number.isFinite(size) || size <= 0) return ''
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(0)} KB`
  return `${(size / (1024 * 1024)).toFixed(1)} MB`
}

function shortenHash(hash: string) {
  if (!hash || hash.length < 16) return hash
  return `${hash.slice(0, 12)}…${hash.slice(-12)}`
}

export default function DesktopDownload() {
  const [hidden, setHidden] = useState(false)
  const [manifest, setManifest] = useState<LatestManifest | null>(null)
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    setHidden(isDesktopApp())
  }, [])

  useEffect(() => {
    let cancelled = false
    fetch('/downloads/latest.json', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: LatestManifest | null) => {
        if (!cancelled && data?.version) setManifest(data)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [])

  const envSetup = process.env.NEXT_PUBLIC_DESKTOP_SETUP_URL ?? ''
  const envPortable = process.env.NEXT_PUBLIC_DESKTOP_PORTABLE_URL ?? ''
  const envVersion = process.env.NEXT_PUBLIC_DESKTOP_VERSION ?? ''
  const envSha = process.env.NEXT_PUBLIC_DESKTOP_SHA256 ?? ''

  const setupUrl = envSetup || manifest?.setup?.path || ''
  const portableUrl = envPortable || manifest?.portable?.path || ''
  const version = envVersion || manifest?.version || '0.1.0'
  // Prefer portable checksum when portable is the primary download.
  const sha256 =
    envSha ||
    manifest?.portable?.sha256 ||
    manifest?.setup?.sha256 ||
    ''
  const setupSize = manifest?.setup?.size ?? 0
  const portableSize = manifest?.portable?.size ?? 0
  const shaSourceUrl = portableUrl || setupUrl
  const shaFileName = portableUrl
    ? `FarmCalculator-${version}-x64-portable.exe`
    : `FarmCalculator-${version}-x64-setup.exe`

  const hasSetup = Boolean(setupUrl)
  const hasPortable = Boolean(portableUrl)
  const hasAnyDownload = hasSetup || hasPortable

  const setupLabel = useMemo(() => {
    const sizeText = formatBytes(setupSize)
    return sizeText ? `完整安装包（${sizeText}）` : '完整安装包'
  }, [setupSize])

  const portableLabel = useMemo(() => {
    const sizeText = formatBytes(portableSize)
    return sizeText ? `下载便携版（推荐 · ${sizeText}）` : '下载便携版（推荐）'
  }, [portableSize])

  const copySha = async () => {
    if (!sha256 || typeof navigator === 'undefined' || !navigator.clipboard) return
    try {
      await navigator.clipboard.writeText(sha256)
      setCopied(true)
      setTimeout(() => setCopied(false), 1600)
    } catch {
      // ignore
    }
  }

  if (hidden) return null

  return (
    <section id="desktop-client" className="mx-auto max-w-7xl scroll-mt-24 px-3 pb-10 sm:px-6 sm:pb-16 sm:scroll-mt-28">
      <div className="rounded-2xl border border-sky-500/20 bg-sky-500/5 p-4 sm:p-6 md:p-8">
        <div className="mb-1 flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
          <div className="text-sm font-semibold uppercase tracking-wide text-sky-300">
            推荐 · Windows
          </div>
          <div className="text-xs text-slate-500">
            v{version} · Windows 10/11 x64 · 托盘常驻 · 关窗仍提醒
          </div>
        </div>
        <h2 className="mb-3 text-2xl font-black text-sky-300 sm:text-3xl">Windows 客户端</h2>
        <div className="mb-4 max-w-3xl space-y-1 text-sm leading-6 text-slate-300 sm:text-base sm:leading-7">
          <p>当前浏览器提醒需要保持网页开启，如刚需稳定提醒，请使用轻量级客户端。</p>
          <p>安装 Windows 客户端后，关闭窗口仍可托盘常驻，到点弹出系统通知，稳定可靠有效。</p>
          <p>手机用户请在提醒面板使用「下载到日历 / 导出 ICS」。</p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 sm:gap-3">
          {hasPortable ? (
            <a
              href={portableUrl}
              className="inline-flex items-center justify-center rounded-xl bg-sky-600 px-5 py-2.5 text-sm font-bold text-white shadow-sm shadow-sky-900/30 transition hover:bg-sky-500"
            >
              {portableLabel}
            </a>
          ) : (
            <button
              type="button"
              disabled
              className="inline-flex cursor-not-allowed items-center justify-center rounded-xl bg-slate-700 px-5 py-2.5 text-sm font-bold text-slate-300"
            >
              下载便携版（即将上线）
            </button>
          )}

          {hasSetup ? (
            <a
              href={setupUrl}
              className="inline-flex items-center justify-center rounded-xl border border-sky-400/35 bg-sky-950/30 px-4 py-2.5 text-sm font-semibold text-sky-100/90 transition hover:bg-sky-900/45"
            >
              {setupLabel}
            </a>
          ) : null}

          <a
            href="#calculator"
            className="inline-flex items-center justify-center rounded-xl border border-slate-600/80 bg-transparent px-4 py-2.5 text-sm font-medium text-slate-300 transition hover:bg-slate-800/60"
          >
            继续使用网页版
          </a>
        </div>


        <div className="mt-3 rounded-xl border border-slate-700/80 bg-slate-950/50 px-4 py-2.5 text-xs leading-6 text-slate-400 sm:text-sm">
          <span className="font-medium text-slate-300">安全说明：</span>
          请从本站官方链接下载。若 Windows SmartScreen 提示“未知发布者”，多为尚未代码签名时的常见提示，确认来源为本站后再安装。
        </div>

        {sha256 ? (
          <div className="mt-3 rounded-xl border border-slate-700 bg-slate-950/60 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-sm font-semibold text-slate-200">便携版 SHA-256 校验</div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => { void copySha() }}
                  className="rounded-md border border-slate-600 bg-slate-900 px-3 py-1.5 text-xs text-slate-200 transition hover:bg-slate-800"
                >
                  {copied ? '已复制' : '复制完整哈希'}
                </button>
                {shaSourceUrl ? (
                  <a
                    href={`${shaSourceUrl}.sha256`}
                    className="rounded-md border border-slate-600 bg-slate-900 px-3 py-1.5 text-xs text-slate-200 transition hover:bg-slate-800"
                  >
                    下载 .sha256 文件
                  </a>
                ) : null}
              </div>
            </div>
            <p className="mt-2 break-all font-mono text-xs leading-5 text-emerald-300/90">
              {sha256}
            </p>
            <p className="mt-2 text-xs leading-5 text-slate-500">
              下载后可在 PowerShell 执行：
              <span className="mt-1 block break-all font-mono text-[11px] text-slate-400">
                Get-FileHash .\{shaFileName} -Algorithm SHA256
              </span>
              结果应与上方哈希一致（显示 {shortenHash(sha256)}）。
            </p>
          </div>
        ) : null}

        {!hasAnyDownload ? (
          <p className="mt-4 text-xs leading-5 text-slate-500">
            官方安装包发布后，这里会出现可点击的下载按钮。在此之前请继续使用网页版提醒，或用手机日历 ICS。
          </p>
        ) : null}
      </div>
    </section>
  )
}