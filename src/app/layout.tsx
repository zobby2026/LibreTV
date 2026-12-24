import type { Metadata, Viewport } from 'next';
import { Suspense } from 'react';
import './globals.css';
import { Providers } from '@/components/providers';
import { MobileDock } from '@/components/mobile-dock';
import { SITE_NAME, SITE_DESCRIPTION } from '@/lib/brand';

export const metadata: Metadata = {
  title: {
    default: `${SITE_NAME} - 免费在线视频搜索与观看`,
    template: `%s - ${SITE_NAME}`,
  },
  description: SITE_DESCRIPTION,
  referrer: 'no-referrer',
  manifest: '/manifest.webmanifest',
  // 图标与门户站（LibreTV-portal）同一套：同一张 artwork 导出的多尺寸 + 根目录 favicon.ico 兜底。
  // 只声明单张 512 时，抓取端只能拿大图缩放，小尺寸下易糊、看起来「没填满」。
  icons: {
    icon: [
      { url: '/favicon.ico?v=cuereel', sizes: '48x48' },
      { url: '/icons/icon-48.png?v=cuereel', sizes: '48x48', type: 'image/png' },
      { url: '/icons/icon-96.png?v=cuereel', sizes: '96x96', type: 'image/png' },
      { url: '/icons/icon-192.png?v=cuereel', sizes: '192x192', type: 'image/png' },
      { url: '/icons/icon-512.png?v=cuereel', sizes: '512x512', type: 'image/png' },
    ],
    shortcut: [{ url: '/favicon.ico?v=cuereel' }],
    apple: [{ url: '/icons/apple-touch-icon.png?v=cuereel', sizes: '180x180', type: 'image/png' }],
  },
};

export const viewport: Viewport = {
  themeColor: '#08090b',
  width: 'device-width',
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-CN" suppressHydrationWarning>
      <head>
        {/* 首屏前同步主题，避免亮暗闪烁 */}
        <script
          dangerouslySetInnerHTML={{
            __html:
              "(function(){try{var t=localStorage.getItem('libretv-theme')||'dark';var d=t==='dark'||(t==='system'&&window.matchMedia('(prefers-color-scheme: dark)').matches);document.documentElement.classList.toggle('dark',d);}catch(e){}})()",
          }}
        />
      </head>
      <body>
        <Providers>
          {children}
          <Suspense fallback={null}>
            <MobileDock />
          </Suspense>
        </Providers>
      </body>
    </html>
  );
}
