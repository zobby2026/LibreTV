'use client';

import { useState, type ReactNode, type RefObject } from 'react';
import { CinemaImg } from './cinema-img';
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
  aiIntro: string;
  accentColor: string;
  accentRgb: string;
}

interface HeroCarouselProps {
  items: HeroSlideItem[];
  activeIndex: number;
  scrolled: boolean;
  railRef: RefObject<HTMLDivElement | null>;
  onScrollRail: () => void;
  onSelectSlide: (idx: number) => void;
  onPlay: (item: HeroSlideItem) => void;
  onQuickCard: (item: HeroSlideItem) => void;
  searchSlot?: ReactNode;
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
 * 首页整屏海报轮播（HeroCarousel）：
 * - 高度 calc(100svh - 70px)（min-height: 520px），横向 scroll-snap-type: x mandatory
 * - 双层自适应构图：有横版剧照直接全屏 object-cover；仅竖版豆瓣海报时底层 scale-110 blur-2xl brightness-50，上层居中完整展示
 * - 三段式暗色渐隐遮罩：linear-gradient(to top, #08090b 10%, rgba(8,9,11,0.55) 48%, rgba(8,9,11,0.15) 100%)
 * - 顶部 10 段 Stories 进度条 + 左下角描边排名(1~10)、琥珀色评分、衬线大标题、等宽 AI ▸ 看点与主题色立即播放按钮
 * - 下滑时仅做轻微 translateY 与 opacity 过渡，严禁在滚动监听中动态修改 blur()
 */
export function HeroCarousel({
  items,
  activeIndex,
  scrolled,
  railRef,
  onScrollRail,
  onSelectSlide,
  onPlay,
  onQuickCard,
  searchSlot,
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
      className="relative z-10 h-[calc(100svh-70px)] min-h-[520px] w-full overflow-hidden bg-[#08090b] transition-[transform,opacity] duration-300 ease-out"
      style={{
        transform: scrolled ? 'translate3d(0, -10px, 0)' : 'translate3d(0, 0, 0)',
        opacity: scrolled ? 0.92 : 1,
      }}
    >
      {/* 顶部 10 段 Stories 进度条 */}
      {slides.length > 0 && (
        <div
          className="absolute inset-x-4 top-3 z-30 flex items-center gap-1.5 lg:inset-x-10 lg:top-[74px]"
          role="tablist"
          aria-label="今日推荐进度"
        >
          {slides.map((m, idx) => {
            const isActive = idx === activeIndex;
            const isPast = idx < activeIndex;
            return (
              <button
                key={m.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                aria-label={`第 ${idx + 1} 部：${m.title}`}
                onClick={() => onSelectSlide(idx)}
                className="group relative h-1 flex-1 overflow-hidden rounded-full bg-white/25 transition-opacity hover:bg-white/40"
              >
                <span
                  className="block h-full w-full rounded-full transition-transform duration-300 origin-left"
                  style={{
                    backgroundColor: isActive || isPast ? '#f3efe6' : 'transparent',
                    transform: isActive || isPast ? 'scaleX(1)' : 'scaleX(0)',
                    opacity: isPast ? 0.5 : 0.92,
                  }}
                />
              </button>
            );
          })}
        </div>
      )}

      {/* 桌面端左右切换箭头 */}
      {slides.length > 1 && (
        <>
          <button
            type="button"
            aria-label="上一部"
            onClick={() => onSelectSlide(activeIndex - 1)}
            className="glass absolute left-5 top-1/2 z-30 hidden h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full text-lg text-white/80 backdrop-blur-md transition hover:bg-white/20 lg:flex"
          >
            <svg className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 18l-6-6 6-6" />
            </svg>
          </button>
          <button
            type="button"
            aria-label="下一部"
            onClick={() => onSelectSlide(activeIndex + 1)}
            className="glass absolute right-5 top-1/2 z-30 hidden h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full text-lg text-white/80 backdrop-blur-md transition hover:bg-white/20 lg:flex"
          >
            <svg className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" viewBox="0 0 24 24">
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

          return (
            <div
              key={m.id}
              className="relative flex h-full w-full flex-shrink-0 snap-center flex-col justify-end overflow-hidden bg-[#08090b]"
              style={{
                background: `linear-gradient(155deg, ${m.accentColor}2a 0%, #08090b 65%)`,
              }}
            >
              {/* 双层自适应构图 */}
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
                  {/* 底层：放大并高斯模糊的同源海报填满氛围 */}
                  <CinemaImg
                    src={posterUrl}
                    alt=""
                    fetchPriority={isFirst ? 'high' : undefined}
                    loading={isFirst ? 'eager' : 'lazy'}
                    decoding="async"
                    className="pointer-events-none absolute inset-0 h-full w-full scale-110 object-cover object-center blur-2xl brightness-50"
                  />
                  {/* 上层：居中叠加清晰度完整的竖版海报 */}
                  <div className="pointer-events-none absolute inset-0 flex items-center justify-center pb-24 pt-10 lg:pb-12 lg:pt-20">
                    <CinemaImg
                      src={posterUrl}
                      alt={m.title}
                      fetchPriority={isFirst ? 'high' : undefined}
                      loading={isFirst ? 'eager' : 'lazy'}
                      decoding="async"
                      className="h-full max-h-[76%] w-auto max-w-[82%] rounded-2xl object-contain shadow-[0_24px_60px_rgba(0,0,0,0.85)] ring-1 ring-white/15"
                    />
                  </div>
                </>
              ) : null}

              {/* 三段式暗色渐隐遮罩 */}
              <div
                className="pointer-events-none absolute inset-0"
                style={{
                  background:
                    'linear-gradient(to top, #08090b 10%, rgba(8,9,11,0.55) 48%, rgba(8,9,11,0.15) 100%)',
                }}
              />

              {/* 前景信息区 */}
              <div className="relative z-10 mx-auto flex w-full max-w-7xl flex-col justify-end px-5 pb-[96px] lg:flex-row lg:items-end lg:justify-between lg:px-14 lg:pb-12">
                <div className="max-w-xl">
                  <div
                    className="rank-stroke -mb-6 select-none font-mono"
                    style={{ WebkitTextStroke: '1.5px rgba(255, 255, 255, 0.28)' }}
                  >
                    {idx + 1}
                  </div>
                  <div className="mb-1.5 flex items-center gap-2 font-mono text-xs">
                    {m.rating > 0 && (
                      <span className="inline-flex items-center gap-1 rounded border border-white/15 bg-black/55 px-2 py-0.5 text-[#ffd27a]">
                        <svg className="h-3 w-3 fill-current" viewBox="0 0 24 24" aria-hidden="true">
                          <path d="M12 2l2.9 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l7.1-1.01L12 2z" />
                        </svg>
                        <span>{m.rating.toFixed(1)}</span>
                      </span>
                    )}
                    <span className="text-white/75">
                      {m.date || (m.year ? String(m.year) : '精选')} · {m.type}
                    </span>
                  </div>
                  <TitleLogo
                    id={m.id}
                    type={m.type}
                    title={m.title}
                    initialLogo={m.logo}
                    fetchPriority={isFirst ? 'high' : undefined}
                    size="hero"
                  />
                  <p className="mb-5 line-clamp-2 font-mono text-xs leading-relaxed text-[#f3efe6]/85 lg:text-sm">
                    AI ▸ {m.aiIntro || m.overview || '精选高分影视'}
                  </p>
                  <div className="flex items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => onPlay(m)}
                      className="inline-flex items-center gap-1.5 rounded-full bg-[#f3efe6] px-5 py-2 text-xs font-semibold text-[#08090b] transition hover:bg-white active:scale-95 lg:text-sm"
                    >
                      <svg className="h-3.5 w-3.5 fill-current" viewBox="0 0 24 24" aria-hidden="true">
                        <path d="M8 5v14l11-7z" />
                      </svg>
                      <span>立即播放</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onQuickCard(m)}
                      className="glass inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs text-white/90 transition hover:bg-white/15 lg:text-sm"
                    >
                      <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.8" viewBox="0 0 24 24" aria-hidden="true">
                        <path strokeLinecap="round" strokeLinejoin="round" d="M12 3l2.2 5.8L20 11l-5.8 2.2L12 19l-2.2-5.8L4 11l5.8-2.2L12 3z" />
                      </svg>
                      <span>30 秒决策卡</span>
                    </button>
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* 移动端悬浮极光搜索框插槽 */}
      {searchSlot}
    </section>
  );
}
