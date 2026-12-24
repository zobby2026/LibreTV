'use client';

import { useState, type RefObject } from 'react';
import type { SiliconRatings } from '@/lib/silicon';
import { CinemaImg } from './cinema-img';
import { RatingBadgeRow } from './rating-badges';
import { TitleLogo } from './title-logo';

export interface HeroSlideItem {
  id: string | number;
  title: string;
  year: number;
  date: string;
  rating: number;
  type: string;
  poster: string;
  backdrop?: string;
  logo?: string;
  overview: string;
  aiIntro?: string;
  accentColor: string;
  accentRgb: string;
  ratings?: SiliconRatings;
}

interface HeroCarouselProps {
  items: HeroSlideItem[];
  activeIndex: number;
  scrolled: boolean;
  heroBgColor?: string;
  heroBgRgb?: string;
  heroIsDark?: boolean;
  railRef: RefObject<HTMLDivElement | null>;
  onScrollRail: () => void;
  onSelectSlide: (idx: number) => void;
  onPlay?: (item: HeroSlideItem) => void;
  onOpenDetail: (item: HeroSlideItem) => void;
}

function toListPoster(url?: string): string {
  if (!url) return '';
  return url
    .replace('/api/img/original/', '/api/img/w342/')
    .replace('/api/img/w500/', '/api/img/w342/')
    .replace('/api/img/w780/', '/api/img/w342/');
}

function toHeroMedia(url?: string): string {
  if (!url) return '';
  return url.replace('/api/img/original/', '/api/img/w780/');
}

/**
 * 映匣风格首页 Hero 大图轮播：
 * - 桌面端 72vh（最高 680px），移动端 68svh（最低 480px），首屏露出下方内容货架
 * - 双层自适应构图：有横版剧照全屏铺满；仅竖版海报时底层模糊氛围 + 上层居中完整展示
 * - 透明艺术字 TitleLogo -> 精简评分徽标 -> 元数据 -> 2 行纯简介 -> 查看详情
 * - 底部圆点/短线指示器，无空心大排名数字、无 AI 文案与决策卡按钮
 */
export function HeroCarousel({
  items,
  activeIndex,
  scrolled,
  heroBgColor = '#141414',
  heroBgRgb = '20, 20, 20',
  heroIsDark = true,
  railRef,
  onScrollRail,
  onSelectSlide,
  onOpenDetail,
}: HeroCarouselProps) {
  const slides = items.slice(0, 10);
  const [brokenBackdrops, setBrokenBackdrops] = useState<Set<string>>(() => new Set());

  const markBackdropBroken = (id: string | number) => {
    const key = String(id);
    setBrokenBackdrops((prev) => {
      if (prev.has(key)) return prev;
      const next = new Set(prev);
      next.add(key);
      return next;
    });
  };

  return (
    <section
      className="relative z-10 h-[68svh] min-h-[480px] w-full overflow-hidden bg-transparent transition-[transform,opacity] duration-300 ease-out lg:h-[72vh] lg:max-h-[680px]"
      style={{
        transform: scrolled ? 'translate3d(0, -8px, 0)' : 'translate3d(0, 0, 0)',
        opacity: scrolled ? 0.94 : 1,
      }}
    >
      {/* 桌面端左右切换箭头 */}
      {slides.length > 1 && (
        <>
          <button
            type="button"
            aria-label="上一部"
            onClick={() => onSelectSlide(activeIndex - 1)}
            className="glass absolute left-5 top-1/2 z-30 hidden h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full text-white/80 backdrop-blur-md transition hover:bg-white/20 lg:flex"
          >
            <svg className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" viewBox="0 0 24 24" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 18l-6-6 6-6" />
            </svg>
          </button>
          <button
            type="button"
            aria-label="下一部"
            onClick={() => onSelectSlide(activeIndex + 1)}
            className="glass absolute right-5 top-1/2 z-30 hidden h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full text-white/80 backdrop-blur-md transition hover:bg-white/20 lg:flex"
          >
            <svg className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" viewBox="0 0 24 24" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="M9 18l6-6-6-6" />
            </svg>
          </button>
        </>
      )}

      {/* 横向 scroll-snap 轮播轨道 */}
      <div
        ref={railRef}
        onScroll={onScrollRail}
        className="no-scrollbar flex h-full w-full snap-x snap-mandatory overflow-x-auto"
        style={{ scrollSnapType: 'x mandatory' }}
      >
        {slides.map((m, idx) => {
          const backdropUrl = toHeroMedia(m.backdrop);
          const posterUrl = toHeroMedia(m.poster) || toListPoster(m.poster);
          const useBackdrop = Boolean(backdropUrl) && !brokenBackdrops.has(String(m.id));
          const isFirst = idx === 0;
          const metaLine = [m.date || (m.year ? String(m.year) : ''), m.type].filter(Boolean).join(' · ');

          return (
            <div
              key={m.id}
              className="relative flex h-full w-full flex-shrink-0 snap-center flex-col justify-end overflow-hidden"
              style={{ backgroundColor: heroBgColor }}
            >
              {/* 双层自适应构图（保留海报原色） */}
              {useBackdrop && backdropUrl ? (
                <CinemaImg
                  src={backdropUrl}
                  alt={m.title}
                  fetchPriority={isFirst ? 'high' : undefined}
                  loading={isFirst ? 'eager' : 'lazy'}
                  decoding="async"
                  onAllFailed={() => markBackdropBroken(m.id)}
                  className="pointer-events-none absolute inset-0 h-full w-full object-cover object-center"
                />
              ) : posterUrl ? (
                <>
                  <CinemaImg
                    src={posterUrl}
                    alt=""
                    fetchPriority={isFirst ? 'high' : undefined}
                    loading={isFirst ? 'eager' : 'lazy'}
                    decoding="async"
                    className="pointer-events-none absolute inset-0 h-full w-full scale-110 object-cover object-center blur-2xl brightness-45"
                  />
                  <div className="pointer-events-none absolute inset-0 flex items-center justify-center pb-16 pt-12 lg:items-end lg:justify-end lg:pb-12 lg:pr-20 lg:pt-20">
                    <CinemaImg
                      src={posterUrl}
                      alt={m.title}
                      fetchPriority={isFirst ? 'high' : undefined}
                      loading={isFirst ? 'eager' : 'lazy'}
                      decoding="async"
                      className="h-full max-h-[76%] w-auto max-w-[76%] rounded-2xl object-contain shadow-[0_24px_60px_rgba(0,0,0,0.85)] ring-1 ring-white/15 lg:max-h-[82%]"
                    />
                  </div>
                </>
              ) : null}

              {/* 左侧轻暗角增强桌面端文字可读性（置于 4 段底色渐变之下，保证底边 100% 实色无缝） */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 hidden lg:block"
                style={{
                  background: heroIsDark
                    ? 'linear-gradient(to right, rgba(0,0,0,0.52) 0%, rgba(0,0,0,0.22) 42%, rgba(0,0,0,0) 76%)'
                    : 'linear-gradient(to right, rgba(255,255,255,0.42) 0%, rgba(255,255,255,0.14) 42%, rgba(255,255,255,0) 76%)',
                }}
              />
              {/* 严格复刻 YingxiaHarmony DiscoverTab.ets 4 段线性渐变，置于最上层实色收口到同一纯色背景 */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 transition-[background] duration-500 ease-out"
                style={{
                  background: `linear-gradient(to bottom, rgba(0,0,0,0.34) 0%, rgba(0,0,0,0) 28%, rgba(${heroBgRgb}, 0.45) 62%, ${heroBgColor} 98%, ${heroBgColor} 100%)`,
                }}
              />

              {/* 前景信息区 */}
              <div className="relative z-10 mx-auto flex w-full max-w-7xl flex-col justify-end px-5 pb-11 lg:px-14 lg:pb-14">
                <div className="max-w-xl">
                  <TitleLogo
                    id={m.id}
                    type={m.type}
                    title={m.title}
                    initialLogo={m.logo}
                    fetchPriority={isFirst ? 'high' : undefined}
                    size="hero"
                  />

                  <div className="mb-2.5 mt-2 flex flex-wrap items-center gap-2.5">
                    <RatingBadgeRow
                      ratings={m.ratings}
                      fallbackRating={m.rating}
                      maxItems={3}
                      compact
                    />
                    {metaLine && (
                      <span className={`font-mono text-xs ${heroIsDark ? 'text-white/75' : 'text-[#141414]/75'}`}>
                        {metaLine}
                      </span>
                    )}
                  </div>

                  {m.overview && (
                    <p
                      className={`mb-5 line-clamp-2 max-w-lg text-xs leading-relaxed lg:text-sm ${
                        heroIsDark ? 'text-[#f3efe6]/84' : 'text-[#141414]/82'
                      }`}
                    >
                      {m.overview}
                    </p>
                  )}

                  <div className="flex items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => onOpenDetail(m)}
                      className={`inline-flex items-center gap-1.5 rounded-full border px-5 py-2 text-xs font-medium backdrop-blur-md transition active:scale-95 lg:px-6 lg:py-2.5 lg:text-sm ${
                        heroIsDark
                          ? 'border-white/15 bg-white/10 text-[#f3efe6] hover:bg-white/18'
                          : 'border-black/15 bg-black/10 text-[#141414] hover:bg-black/18'
                      }`}
                    >
                      <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.8" viewBox="0 0 24 24" aria-hidden="true">
                        <circle cx="12" cy="12" r="9" />
                        <path strokeLinecap="round" d="M12 11v5M12 8h.01" />
                      </svg>
                      <span>查看详情</span>
                    </button>
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* 底部指示器 */}
      {slides.length > 1 && (
        <div
          className="absolute bottom-4 left-1/2 z-30 flex -translate-x-1/2 items-center gap-1.5 lg:bottom-6 lg:left-auto lg:right-14 lg:translate-x-0"
          role="tablist"
          aria-label="精选轮播"
        >
          {slides.map((m, idx) => {
            const isActive = idx === activeIndex;
            return (
              <button
                key={m.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                aria-label={`切换到 ${m.title}`}
                onClick={() => onSelectSlide(idx)}
                className={`h-1.5 rounded-full transition-all duration-300 ${
                  isActive
                    ? heroIsDark
                      ? 'w-6 bg-white'
                      : 'w-6 bg-[#141414]'
                    : heroIsDark
                      ? 'w-1.5 bg-white/35 hover:bg-white/60'
                      : 'w-1.5 bg-black/25 hover:bg-black/45'
                }`}
              />
            );
          })}
        </div>
      )}
    </section>
  );
}
