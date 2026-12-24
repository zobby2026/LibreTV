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
        <svg className={className} viewBox="0 0 20 20" fill="none" aria-hidden="true">
          <rect x="0.5" y="0.5" width="19" height="19" rx="4.5" fill="#00B51D" />
          <text
            x="10"
            y="14.2"
            textAnchor="middle"
            fontSize="12"
            fontWeight="700"
            fontFamily="PingFang SC, Hiragino Sans GB, Microsoft YaHei, sans-serif"
            fill="#FFFFFF"
          >
            豆
          </text>
        </svg>
      );
    case 'bangumi':
      return (
        <svg className={className} viewBox="0 0 20 20" fill="none" aria-hidden="true">
          <rect x="0.5" y="0.5" width="19" height="19" rx="4.5" fill="#F09199" />
          <rect x="3.5" y="6.2" width="13" height="9.4" rx="2.4" fill="#FFFFFF" />
          <path d="M7.2 4.2l2.8 2.2 2.8-2.2" stroke="#FFFFFF" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
          <circle cx="7.7" cy="10.9" r="1.15" fill="#F09199" />
          <circle cx="12.3" cy="10.9" r="1.15" fill="#F09199" />
        </svg>
      );
    case 'imdb':
      return (
        <svg className={className} viewBox="0 0 32 18" fill="none" aria-hidden="true">
          <rect x="0.5" y="0.5" width="31" height="17" rx="3.2" fill="#F5C518" />
          <text
            x="16"
            y="12.9"
            textAnchor="middle"
            fontSize="10"
            fontWeight="900"
            fontFamily="ui-sans-serif, system-ui, -apple-system, sans-serif"
            fill="#0B0C10"
            letterSpacing="-0.4"
          >
            IMDb
          </text>
        </svg>
      );
    case 'trakt':
      return (
        <svg className={className} viewBox="0 0 20 20" fill="none" aria-hidden="true">
          <circle cx="10" cy="10" r="9.5" fill="#ED1C24" />
          <path d="M5.8 10.3l2.7 2.8 5.7-6" stroke="#FFFFFF" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case 'rt-fresh':
      return (
        <svg className={className} viewBox="0 0 20 20" fill="none" aria-hidden="true">
          <circle cx="10" cy="11.4" r="6.8" fill="#FA320A" />
          <path
            d="M10 4.9c-1.5-1.8-3.4-2.1-4.3-1.4 1.2.4 2.2 1.2 2.9 2.2M10 4.9c1.5-1.8 3.4-2.1 4.3-1.4-1.2.4-2.2 1.2-2.9 2.2M10 4.9V2"
            stroke="#32C852"
            strokeWidth="1.9"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <ellipse cx="7.6" cy="9.4" rx="1.6" ry="0.9" transform="rotate(-25 7.6 9.4)" fill="#FFFFFF" fillOpacity="0.45" />
        </svg>
      );
    case 'rt-rotten':
      return (
        <svg className={className} viewBox="0 0 20 20" fill="none" aria-hidden="true">
          <path
            d="M10 2.8l1.9 3 3.5-.9-.9 3.4 2.8 2-2.9 1.7.9 3.4-3.4-.8L10 17.5l-1.9-2.9-3.4.8.9-3.4-2.9-1.7 2.8-2-.9-3.4 3.5.9z"
            fill="#69B52C"
          />
        </svg>
      );
    case 'rt-audience-up':
      return (
        <svg className={className} viewBox="0 0 20 20" fill="none" aria-hidden="true">
          <circle cx="7.4" cy="5.6" r="1.8" fill="#FFD166" />
          <circle cx="10" cy="4.4" r="2" fill="#FFE08A" />
          <circle cx="12.6" cy="5.6" r="1.8" fill="#FFD166" />
          <path d="M5 7.6h10l-1.3 10.2H6.3L5 7.6z" fill="#E63946" />
          <path d="M8.3 7.6l.5 10.2M11.7 7.6l-.5 10.2" stroke="#FFFFFF" strokeWidth="1.5" />
        </svg>
      );
    case 'rt-audience-spilled':
      return (
        <svg className={className} viewBox="0 0 20 20" fill="none" aria-hidden="true">
          <path d="M4.2 9.2l8-3 3.2 8.6-5.9 2.2-5.3-7.8z" fill="#8D99AE" />
          <circle cx="15.8" cy="15.6" r="1.3" fill="#CBD5E1" />
          <circle cx="17.6" cy="12.6" r="1" fill="#CBD5E1" />
        </svg>
      );
    case 'tmdb':
      return (
        <svg className={className} viewBox="0 0 38 18" fill="none" aria-hidden="true">
          <defs>
            <linearGradient id="tmdb-grad" x1="0" y1="0" x2="38" y2="18" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#90CEA1" />
              <stop offset="100%" stopColor="#01B4E4" />
            </linearGradient>
          </defs>
          <rect x="0.5" y="0.5" width="37" height="17" rx="8.5" fill="url(#tmdb-grad)" />
          <text
            x="19"
            y="12.6"
            textAnchor="middle"
            fontSize="8.8"
            fontWeight="800"
            fontFamily="ui-sans-serif, system-ui, -apple-system, sans-serif"
            fill="#0D253F"
            letterSpacing="0.2"
          >
            TMDB
          </text>
        </svg>
      );
    case 'metascore':
      return (
        <svg className={className} viewBox="0 0 20 20" fill="none" aria-hidden="true">
          <rect x="0.5" y="0.5" width="19" height="19" rx="3.5" fill="#FFCC34" />
          <text
            x="10"
            y="14.4"
            textAnchor="middle"
            fontSize="12.2"
            fontWeight="900"
            fontFamily="ui-sans-serif, system-ui, -apple-system, sans-serif"
            fill="#141414"
          >
            M
          </text>
        </svg>
      );
    case 'letterboxd':
      return (
        <svg className={className} viewBox="0 0 28 14" fill="none" aria-hidden="true">
          <circle cx="6.2" cy="7" r="5" fill="#FF8000" />
          <circle cx="14" cy="7" r="5" fill="#00E054" />
          <circle cx="21.8" cy="7" r="5" fill="#40BCF4" />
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
          b.site === 'imdb' || b.site === 'tmdb'
            ? compact
              ? 'h-3 w-auto'
              : 'h-4 w-auto'
            : b.site === 'letterboxd'
              ? compact
                ? 'h-2.5 w-auto'
                : 'h-3 w-auto'
              : compact
                ? 'h-3 w-3'
                : 'h-4 w-4';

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
