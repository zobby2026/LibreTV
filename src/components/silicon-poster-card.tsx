'use client';

import type { SiliconRatings } from '@/lib/silicon';
import { CinemaImg } from './cinema-img';
import { pickPrimaryRating, StarIcon } from './rating-badges';

function toListPoster(url?: string): string {
  if (!url) return '';
  return url
    .replace('/api/img/original/', '/api/img/w342/')
    .replace('/api/img/w500/', '/api/img/w342/')
    .replace('/api/img/w780/', '/api/img/w342/');
}

export interface SiliconPosterCardProps {
  title: string;
  poster?: string;
  rating?: number;
  ratings?: SiliconRatings;
  year?: number | string;
  date?: string;
  type?: string;
  accent?: string;
  onClick: () => void;
  className?: string;
}

/**
 * 映匣风格极简 2:3 海报卡片：
 * - 纯海报画面，右上角最多 1 个主评分角标（无 Emoji）
 * - 悬停轻微上浮并浮现简洁播放按钮
 * - 下方固定 1 行片名 + 1 行年份/类型
 */
export function SiliconPosterCard({
  title,
  poster,
  rating = 0,
  ratings,
  year,
  date,
  type,
  accent = '#dba64a',
  onClick,
  className = '',
}: SiliconPosterCardProps) {
  const posterUrl = toListPoster(poster);
  const primaryScore = pickPrimaryRating(ratings, rating);
  const metaYear = date ? String(date).slice(0, 4) : year ? String(year) : '';
  const metaLine = [metaYear, type].filter(Boolean).join(' · ');

  return (
    <button
      type="button"
      onClick={onClick}
      className={`group flex flex-col text-left transition-transform duration-200 hover:-translate-y-1 active:scale-[0.98] ${className}`}
    >
      <div
        className="relative aspect-[2/3] w-full overflow-hidden rounded-xl border border-white/10 bg-[#111318]"
        style={
          posterUrl
            ? undefined
            : { background: `linear-gradient(155deg, ${accent}2a 0%, #0d0f14 75%)` }
        }
      >
        {posterUrl ? (
          <CinemaImg
            src={posterUrl}
            alt={title}
            loading="lazy"
            decoding="async"
            draggable={false}
            className="h-full w-full select-none object-cover transition-transform duration-300 group-hover:scale-[1.03]"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center p-3 text-center font-serif text-xs text-white/45">
            {title}
          </div>
        )}

        {/* 右上角最多 1 个主评分角标 */}
        {primaryScore && (
          <span className="pointer-events-none absolute right-1.5 top-1.5 inline-flex items-center gap-1 rounded-md border border-white/10 bg-black/70 px-1.5 py-0.5 font-mono text-[10px] font-semibold leading-none text-[#ffd27a] backdrop-blur-sm">
            <StarIcon className="h-2.5 w-2.5" />
            <span>{primaryScore.value.toFixed(1)}</span>
          </span>
        )}

        {/* 桌面端悬停播放浮层 */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/35 opacity-0 transition-opacity duration-200 group-hover:opacity-100"
        >
          <span className="flex h-10 w-10 items-center justify-center rounded-full border border-white/25 bg-[#08090b]/80 text-[#f3efe6] backdrop-blur-md">
            <svg className="ml-0.5 h-4 w-4 fill-current" viewBox="0 0 24 24">
              <path d="M8 5v14l11-7z" />
            </svg>
          </span>
        </span>
      </div>

      <span className="mt-2 block truncate text-xs font-medium text-[#f3efe6]/95 transition-colors group-hover:text-white lg:text-[13px]">
        {title}
      </span>
      {metaLine && (
        <span className="mt-0.5 block truncate font-mono text-[10px] text-white/45">
          {metaLine}
        </span>
      )}
    </button>
  );
}
