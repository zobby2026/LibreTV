'use client';

import type { SiliconRatings } from '@/lib/silicon';

export type RatingSiteKey =
  | 'douban'
  | 'bangumi'
  | 'imdb'
  | 'trakt'
  | 'rt-fresh'
  | 'rt-rotten'
  | 'rt-audience-up'
  | 'rt-audience-spilled'
  | 'tmdb'
  | 'metascore'
  | 'letterboxd';

export interface RatingBadgeItem {
  key: string;
  site: RatingSiteKey;
  label: string;
  value: string;
  accent: string;
}

export function RatingSiteIcon({
  site,
  className = 'h-3.5 w-3.5',
}: {
  site: RatingSiteKey;
  className?: string;
}) {
  switch (site) {
    case 'douban':
      return (
        <svg className={className} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <rect x="3" y="3" width="18" height="2.4" rx="1" />
          <rect x="5" y="7.4" width="14" height="7.6" rx="1.6" fill="none" stroke="currentColor" strokeWidth="2" />
          <path d="M7.6 15.6l1.3 3.2M16.4 15.6l-1.3 3.2" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          <rect x="3" y="19" width="18" height="2.4" rx="1" />
        </svg>
      );
    case 'bangumi':
      return (
        <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <rect x="3.5" y="6.5" width="17" height="13" rx="3" />
          <path strokeLinecap="round" strokeLinejoin="round" d="M8.5 3.5l3.5 3 3.5-3" />
          <circle cx="9.2" cy="13" r="1.2" fill="currentColor" stroke="none" />
          <circle cx="14.8" cy="13" r="1.2" fill="currentColor" stroke="none" />
        </svg>
      );
    case 'imdb':
      return (
        <svg className={className} viewBox="0 0 28 16" fill="none" aria-hidden="true">
          <rect x="0.5" y="0.5" width="27" height="15" rx="3" fill="currentColor" />
          <text
            x="14"
            y="11.6"
            textAnchor="middle"
            fontSize="8.8"
            fontWeight="800"
            fontFamily="ui-sans-serif, system-ui, sans-serif"
            fill="#0b0c10"
            letterSpacing="-0.3"
          >
            IMDb
          </text>
        </svg>
      );
    case 'trakt':
      return (
        <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <circle cx="12" cy="12" r="9.5" stroke="currentColor" strokeWidth="2" />
          <path stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" d="M7.5 12.2l2.9 2.9 6.2-6.2" />
        </svg>
      );
    case 'rt-fresh':
      return (
        <svg className={className} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <circle cx="12" cy="13.5" r="7.5" />
          <path
            d="M12 6.8c-1.8-2.2-4.2-2.6-5.2-1.8 1.5.5 2.7 1.5 3.4 2.7M12 6.8c1.8-2.2 4.2-2.6 5.2-1.8-1.5.5-2.7 1.5-3.4 2.7M12 6.8V3.2"
            fill="none"
            stroke="#6fcf97"
            strokeWidth="1.9"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'rt-rotten':
      return (
        <svg className={className} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <path d="M12 4.5l2.2 3.4 4-1-1 3.9 3.3 2.3-3.4 2 1 3.9-4-.9-2.1 3.4-2.1-3.4-4 .9 1-3.9-3.4-2 3.3-2.3-1-3.9 4 1z" />
        </svg>
      );
    case 'rt-audience-up':
      return (
        <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
          <circle cx="9.2" cy="6.8" r="2" fill="currentColor" stroke="none" />
          <circle cx="12" cy="5.5" r="2.2" fill="currentColor" stroke="none" />
          <circle cx="14.8" cy="6.8" r="2" fill="currentColor" stroke="none" />
          <path strokeLinejoin="round" d="M6.2 9.5h11.6l-1.5 11H7.7l-1.5-11z" />
          <path strokeLinecap="round" d="M10.2 9.5l.6 11M13.8 9.5l-.6 11" />
        </svg>
      );
    case 'rt-audience-spilled':
      return (
        <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
          <path strokeLinejoin="round" d="M5 10.5l9.5-3.5 3.8 10.2L8.8 20.7 5 10.5z" />
          <circle cx="19" cy="18.8" r="1.4" fill="currentColor" stroke="none" />
          <circle cx="21" cy="15.4" r="1.1" fill="currentColor" stroke="none" />
        </svg>
      );
    case 'tmdb':
      return (
        <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <rect x="2.5" y="5" width="19" height="14" rx="3" />
          <path strokeLinecap="round" d="M6.8 10.2h3.4M8.5 10.2v4.6" />
          <rect x="13" y="10.2" width="4.4" height="4.6" rx="1.8" fill="currentColor" stroke="none" />
        </svg>
      );
    case 'metascore':
      return (
        <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <circle cx="12" cy="12" r="9.5" stroke="currentColor" strokeWidth="2" />
          <path
            d="M8.5 15.8l1.6-7.6L12 12l3.8-2.6"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'letterboxd':
      return (
        <svg className={className} viewBox="0 0 26 14" fill="none" aria-hidden="true">
          <circle cx="5.5" cy="7" r="4.5" fill="#ff8000" fillOpacity="0.92" />
          <circle cx="13" cy="7" r="4.5" fill="#00e054" fillOpacity="0.88" />
          <circle cx="20.5" cy="7" r="4.5" fill="#40bcf4" fillOpacity="0.92" />
        </svg>
      );
  }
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
      site: 'douban',
      label: '豆瓣',
      value: ratings.douban.rating.toFixed(1),
      accent: 'text-[#6fcf97] border-[#6fcf97]/25 bg-[#6fcf97]/10',
    });
  }
  if (ratings?.bangumi?.rating) {
    list.push({
      key: 'bangumi',
      site: 'bangumi',
      label: 'Bangumi',
      value: ratings.bangumi.rating.toFixed(1),
      accent: 'text-[#f09199] border-[#f09199]/25 bg-[#f09199]/10',
    });
  }
  if (ratings?.imdb?.rating) {
    list.push({
      key: 'imdb',
      site: 'imdb',
      label: 'IMDb',
      value: ratings.imdb.rating.toFixed(1),
      accent: 'text-[#f5c518] border-[#f5c518]/30 bg-[#f5c518]/10',
    });
  }
  if (ratings?.trakt?.rating) {
    list.push({
      key: 'trakt',
      site: 'trakt',
      label: 'Trakt',
      value: `${Math.round(ratings.trakt.rating * 10)}%`,
      accent: 'text-[#ed5565] border-[#ed5565]/25 bg-[#ed5565]/10',
    });
  }
  if (typeof ratings?.rottenTomatoes?.critics === 'number') {
    const fresh = ratings.rottenTomatoes.criticsState !== 'rotten';
    list.push({
      key: 'rt-critics',
      site: fresh ? 'rt-fresh' : 'rt-rotten',
      label: fresh ? '烂番茄新鲜度' : '烂番茄（烂）',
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
      site: upright ? 'rt-audience-up' : 'rt-audience-spilled',
      label: upright ? '爆米花指数' : '观众打翻',
      value: `${Math.round(ratings.rottenTomatoes.audience)}%`,
      accent: upright
        ? 'text-[#ffd27a] border-[#ffd27a]/25 bg-[#ffd27a]/10'
        : 'text-white/70 border-white/15 bg-white/[0.06]',
    });
  }
  if (tmdbRating > 0 && tmdbVotes >= 10) {
    list.push({
      key: 'tmdb',
      site: 'tmdb',
      label: 'TMDB',
      value: tmdbRating.toFixed(1),
      accent: 'text-[#60a5fa] border-[#60a5fa]/25 bg-[#60a5fa]/10',
    });
  }
  if (typeof ratings?.metascore === 'number' && ratings.metascore > 0) {
    list.push({
      key: 'metascore',
      site: 'metascore',
      label: 'Metascore',
      value: String(ratings.metascore),
      accent: 'text-[#fbbf24] border-[#fbbf24]/25 bg-[#fbbf24]/10',
    });
  }
  if (ratings?.letterboxd?.rating) {
    list.push({
      key: 'letterboxd',
      site: 'letterboxd',
      label: 'Letterboxd',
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
 * 映匣风格多站评分徽标行（SVG 品牌图标 + 数值，单行可横滑，无 Emoji）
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
      {items.map((b) => {
        const iconSize =
          b.site === 'imdb'
            ? compact
              ? 'h-3 w-auto'
              : 'h-3.5 w-auto'
            : b.site === 'letterboxd'
              ? compact
                ? 'h-2.5 w-auto'
                : 'h-3 w-auto'
              : compact
                ? 'h-3 w-3'
                : 'h-3.5 w-3.5';

        return (
          <span
            key={b.key}
            title={`${b.label} ${b.value}`}
            aria-label={`${b.label} ${b.value}`}
            className={`inline-flex shrink-0 items-center gap-1.5 rounded-md border font-mono leading-none ${
              compact ? 'px-1.5 py-0.5 text-[10px]' : 'px-2 py-1 text-[11px]'
            } ${b.accent}`}
          >
            <RatingSiteIcon site={b.site} className={`shrink-0 ${iconSize}`} />
            <span className="font-semibold text-[#f3efe6]">{b.value}</span>
          </span>
        );
      })}
    </div>
  );
}
