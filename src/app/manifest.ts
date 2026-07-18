import type { MetadataRoute } from 'next'

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: '王者荣耀世界农场计算器',
    short_name: '农场计算器',
    description: '种植时间、收益计算与手机后台提醒',
    start_url: '/',
    display: 'standalone',
    background_color: '#0b1020',
    theme_color: '#10b981',
    lang: 'zh-CN',
    icons: [
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
    ],
  }
}
