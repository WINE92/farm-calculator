import CropCalculator from '@/components/CropCalculator'
import DesktopDownload from '@/components/DesktopDownload'

export default function HomePage() {
  return (
    <main className="min-h-screen bg-[#0b1020] text-white">
      <header className="sticky top-0 z-50 border-b border-slate-800 bg-[#0b1020]/90 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-3 sm:px-6 sm:py-5">
          <div className="min-w-0">
            <div className="truncate text-xl font-black text-emerald-400 sm:text-3xl">
              王者荣耀世界
            </div>
            <div className="truncate text-xs text-slate-400 sm:text-sm">
              种植收益计算器 / 便捷平台
            </div>
          </div>
          <nav className="hidden gap-8 text-slate-300 xl:flex">
            <a href="#calculator" className="transition hover:text-white">计算器</a>
            <a href="#recommend" className="transition hover:text-white">智能推荐</a>
            <a href="#strategy" className="transition hover:text-white">双倍周攻略</a>
            <a href="#profit" className="transition hover:text-white">商人收益</a>
            <a href="#desktop-client" className="transition hover:text-white">Windows客户端</a>
          </nav>
        </div>
      </header>
      <section className="relative overflow-hidden border-b border-slate-800">
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_top,rgba(16,185,129,0.15),transparent_40%)]" />
        <div className="relative mx-auto max-w-7xl px-4 py-12 sm:px-6 sm:py-20 lg:py-28">
          <div className="max-w-4xl">
            <div className="mb-4 inline-flex rounded-full border border-emerald-500/20 bg-emerald-500/10 px-3 py-1.5 text-xs text-emerald-400 sm:mb-6 sm:px-4 sm:py-2 sm:text-sm">
              实时计算 · 双倍周种植规划 · 商人收益
            </div>
            <h1 className="mb-4 text-3xl font-black leading-tight sm:mb-8 sm:text-5xl lg:text-6xl">
              王者荣耀世界
              <span className="mt-2 block max-w-3xl text-base font-semibold leading-snug text-slate-400 sm:text-xl">
                居所种植时间收益便捷查询工具
              </span>
            </h1>
            <p className="max-w-3xl text-sm leading-7 text-slate-400 sm:text-xl sm:leading-9">
              实时计算浇水时间、双倍周路线、居所浇水收益细则
              <br className="hidden sm:block" />
              <span className="sm:hidden"> · </span>
              商人售价、最佳种植方案
              <br />
              Always free to use by WINE
            </p>
            <div className="mt-6 grid grid-cols-3 gap-2 sm:mt-10 sm:flex sm:flex-wrap sm:gap-4">
              <div className="rounded-xl border border-slate-700 bg-slate-900/70 px-3 py-3 sm:rounded-2xl sm:px-6 sm:py-4">
                <div className="text-[11px] text-slate-400 sm:text-sm">实时计算</div>
                <div className="text-base font-black sm:text-2xl">秒级刷新</div>
              </div>
              <div className="rounded-xl border border-slate-700 bg-slate-900/70 px-3 py-3 sm:rounded-2xl sm:px-6 sm:py-4">
                <div className="text-[11px] text-slate-400 sm:text-sm">智能推荐</div>
                <div className="text-base font-black sm:text-2xl">自动路线</div>
              </div>
              <div className="rounded-xl border border-slate-700 bg-slate-900/70 px-3 py-3 sm:rounded-2xl sm:px-6 sm:py-4">
                <div className="text-[11px] text-slate-400 sm:text-sm">平台状态</div>
                <div className="text-base font-black text-emerald-400 sm:text-2xl">Online</div>
              </div>
            </div>
          </div>
        </div>
      </section>
      <section id="calculator" className="mx-auto max-w-7xl px-3 py-8 sm:px-6 sm:py-16">
        <CropCalculator />
      </section>
      <DesktopDownload />
      <footer className="border-t border-slate-800 py-8 sm:py-10">
        <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-3 px-4 text-center text-sm text-slate-500 sm:gap-4 sm:px-6 xl:flex-row xl:text-left">
          <div>© 2026 王者荣耀世界种植工具站</div>
          <div className="flex flex-wrap justify-center gap-4 sm:gap-6">
            <div>实时计算系统</div>
            <div>双倍周规划</div>
            <div>收益模拟器</div>
          </div>
        </div>
      </footer>
    </main>
  )
}
