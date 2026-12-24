'use client';

import { SITE_NAME } from '@/lib/brand';

/**
 * 播放器起播开屏遮罩：
 * 1:1 复刻 YingxiaHarmony/LaunchSplashOverlay.ets 动效：
 * 暖金环境光晕 → 单条放映机扇形光束从 C 盘开口射出 → 金色胶片 Logo 轻弹落位 → Cue Reel 字标上浮渐显。
 * 缓冲期循环柔和呼吸，视频首帧就绪即由父层平滑淡出。
 */
export function PlayerPoster() {
  return (
    <div className="pointer-events-none absolute inset-0 z-20 flex select-none flex-col items-center justify-center overflow-hidden bg-black transition-opacity duration-300">
      <div className="relative flex flex-col items-center justify-center">
        <div className="relative flex h-36 w-36 items-center justify-center sm:h-44 sm:w-44">
          {/* 1. 暖金环境光晕 */}
          <div
            aria-hidden="true"
            className="cuereel-halo pointer-events-none absolute h-[148%] w-[148%] rounded-full"
            style={{
              background:
                'radial-gradient(circle, rgba(245,196,122,0.30) 0%, rgba(232,168,86,0.12) 45%, rgba(0,0,0,0) 72%)',
            }}
          />

          {/* 2. 单条放映机扇形光束（对齐 C 盘右侧 V 形开口） */}
          <div
            aria-hidden="true"
            className="cuereel-beam pointer-events-none absolute left-[52%] top-1/2 h-[155%] w-[150%] -translate-y-1/2 origin-left"
            style={{
              background:
                'linear-gradient(to right, rgba(255,232,188,0.40) 0%, rgba(232,168,86,0.22) 34%, rgba(232,168,86,0.07) 68%, rgba(0,0,0,0) 100%)',
              clipPath: 'polygon(0% 47%, 100% 0%, 100% 100%, 0% 53%)',
            }}
          />

          {/* 3. Cue Reel 金色胶片 Logo */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/brand/cuereel-mark.png"
            alt={SITE_NAME}
            draggable={false}
            decoding="async"
            className="cuereel-icon relative z-10 h-full w-full object-contain drop-shadow-[0_10px_28px_rgba(232,168,86,0.35)]"
          />
        </div>

        {/* 4. 图标下方 Cue Reel 字标 */}
        <span className="cuereel-title relative z-10 mt-1 text-base font-medium tracking-[0.22em] text-[#F5D8A8] sm:text-lg">
          {SITE_NAME}
        </span>

        {/* 5. 极简缓冲提示 */}
        <div className="mt-3 flex items-center gap-2">
          <span
            className="inline-block h-1.5 w-1.5 animate-ping rounded-full"
            style={{ background: '#E8A856' }}
          />
          <span className="font-mono text-[11px] font-medium tracking-wide text-[#a8a59d]">
            正在缓冲片源…
          </span>
        </div>
      </div>
    </div>
  );
}
