'use client';

import type { SiliconRatings } from '@/lib/silicon';

export interface RatingBadgeItem {
  key: string;
  label: string;
  value: string;
  accent: string;
}

export function buildRatingBadges(
  ratings: SiliconRatings | undefined,
  tmdbRating = 0,
  tmdbVotes = 0
): RatingBadgeItem[] {
  const list: RatingBadgeItem[] = [];
  if (ratings?.douban?.rating) {
    list.push({
      key: 'douban',
      label: '豆瓣',
      value: ratings.douban.rating.toFixed(1),
      accent: 'text-[#6fcf97] border-[#6fcf97]/25 bg-[#6fcf97]/10',
    });
  }
  if (ratings?.bangumi?.rating) {
    list.push({
      key: 'bangumi',
      label: 'BGM',
      value: ratings.bangumi.rating.toFixed(1),
      accent: 'text-[#f09199] border-[#f09199]/25 bg-[#f09199]/10',
    });
  }
  if (ratings?.imdb?.rating) {
    list.push({
      key: 'imdb',
      label: 'IMDb',
      value: ratings.imdb.rating.toFixed(1),
      accent: 'text-[#f5c518] border-[#f5c518]/30 bg-[#f5c518]/10',
    });
  }
  if (ratings?.trakt?.rating) {
    list.push({
      key: 'trakt',
      label: 'Trakt',
      value: `${Math.round(ratings.trakt.rating * 10)}%`,
      accent: 'text-[#ed5565] border-[#ed5565]/25 bg-[#ed5565]/10',
    });
  }
  if (typeof ratings?.rottenTomatoes?.critics === 'number') {
    const fresh = ratings.rottenTomatoes.criticsState !== 'rotten';
    list.push({
      key: 'rt-critics',
      label: fresh ? '番茄新鲜' : '烂番茄',
      value: `${Math.round(ratings.rottenTomatoes.critics)}%`,
      accent: fresh
        ? 'text-[#fa5252] border-[#fa5252]/25 bg-[#fa5252]/10'
        : 'text-[#a3e635] border-[#a3e635]/25 bg-[#a3e635]/10',
    });
  }
  if (typeof ratings?.rottenTomatoes?.audience === 'number') {
    const upright = ratings.rottenTomatoes.audienceState !== 'spilled';
    list.push({
      key: 'rt-audience',
      label: upright ? '爆米花' : '打翻',
      value: `${Math.round(ratings.rottenTomatoes.audience)}%`,
      accent: upright
        ? 'text-[#ffd27a] border-[#ffd27a]/25 bg-[#ffd27a]/10'
        : 'text-white/70 border-white/15 bg-white/[0.06]',
    });
  }
  if (tmdbRating > 0 && tmdbVotes >= 10) {
    list.push({
      key: 'tmdb',
      label: 'TMDB',
      value: tmdbRating.toFixed(1),
      accent: 'text-[#60a5fa] border-[#60a5fa]/25 bg-[#60a5fa]/10',
    });
  }
  if (typeof ratings?.metascore === 'number' && ratings.metascore > 0) {
    list.push({
      key: 'metascore',
      label: 'MC',
      value: String(ratings.metascore),
      accent: 'text-[#fbbf24] border-[#fbbf24]/25 bg-[#fbbf24]/10',
    });
  }
  if (ratings?.letterboxd?.rating) {
    list.push({
      key: 'letterboxd',
      label: 'LB',
      value: ratings.letterboxd.rating.toFixed(1),
      accent: 'text-[#34d399] border-[#34d399]/25 bg-[#34d399]/10',
    });
  }
  return list;
}

/**
 * 卡片角标主评分（优先豆瓣 -> IMDb -> fallbackRating）
 */
export function pickPrimaryRating(
  ratings: SiliconRatings | undefined,
  fallbackRating = 0
): { label: string; value: number } | null {
  if (ratings?.douban?.rating && ratings.douban.rating > 0) {
    return { label: '豆瓣', value: ratings.douban.rating };
  }
  if (ratings?.imdb?.rating && ratings.imdb.rating > 0) {
    return { label: 'IMDb', value: ratings.imdb.rating };
  }
  if (fallbackRating > 0) {
    return { label: '', value: fallbackRating };
  }
  return null;
}

export function StarIcon({ className = 'h-3 w-3' }: { className?: string }) {
  return (
    <svg className={`${className} fill-current`} viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 2l2.9 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l7.1-1.01L12 2z" />
    </svg>
  );
}

/**
 * 映匣风格多站评分徽标行（单行可横滑，无 Emoji）
 */
export function RatingBadgeRow({
  ratings,
  fallbackRating = 0,
  tmdbVotes = 0,
  maxItems,
  compact = false,
}: {
  ratings?: SiliconRatings;
  fallbackRating?: number;
  tmdbVotes?: number;
  maxItems?: number;
  compact?: boolean;
}) {
  const all = buildRatingBadges(ratings, fallbackRating, tmdbVotes);
  const items = typeof maxItems === 'number' ? all.slice(0, maxItems) : all;

  if (items.length === 0 && fallbackRating > 0) {
    return (
      <div className="inline-flex items-center gap-1 rounded-md border border-white/15 bg-black/50 px-2 py-1 font-mono text-[11px] leading-none text-[#ffd27a]">
        <StarIcon className="h-3 w-3" />
        <span className="font-semibold text-[#f3efe6]">{fallbackRating.toFixed(1)}</span>
      </div>
    );
  }

  if (items.length === 0) return null;

  return (
    <div className="no-scrollbar flex items-center gap-2 overflow-x-auto pb-0.5">
      {items.map((b) => (
        <span
          key={b.key}
          className={`inline-flex shrink-0 items-center gap-1.5 rounded-md border font-mono leading-none ${
            compact ? 'px-1.5 py-0.5 text-[10px]' : 'px-2 py-1 text-[11px]'
          } ${b.accent}`}
        >
          <span className="opacity-80">{b.label}</span>
          <span className="font-semibold text-[#f3efe6]">{b.value}</span>
        </span>
      ))}
    </div>
  );
}
