'use client';

import { useEffect, useMemo, useState } from 'react';
import type { CatalogItem } from '@/lib/catalog';
import type { SiliconCastMember, SiliconMovieDetails, SiliconRatings } from '@/lib/silicon';
import type { SearchResultItem } from '@/lib/types';
import { CinemaImg } from './cinema-img';
import { DecisionCard } from './decision-card';
import { fetchSiliconDetailsCached, TitleLogo } from './title-logo';

interface MovieDetailModalProps {
  movie: CatalogItem;
  hits: SearchResultItem[];
  hitsLoading: boolean;
  isAdmin: boolean;
  onClose: () => void;
  onPlay: (hit: SearchResultItem) => void;
}

interface RatingBadge {
  key: string;
  label: string;
  value: string;
  accent: string;
}

function toHeroMedia(url?: string): string {
  if (!url) return '';
  return url.replace('/api/img/original/', '/api/img/w780/');
}

function formatRuntime(minutes: number): string {
  if (!minutes || minutes <= 0) return '';
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h > 0 && m > 0) return `${h}h ${m}m`;
  if (h > 0) return `${h} 小时`;
  return `${m} 分钟`;
}

/**
 * 按 Yingxia-Data-API.md §3.1 顺序构建多站评分徽标：
 * 豆瓣 → Bangumi → IMDb → Trakt → 烂番茄(影评人) → 爆米花(观众) → TMDB(voteCount>=10) → Metacritic → Letterboxd
 */
function buildRatingBadges(
  ratings: SiliconRatings | undefined,
  tmdbRating: number,
  tmdbVotes: number
): RatingBadge[] {
  const list: RatingBadge[] = [];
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

function ProxyImg({
  proxyUrl,
  directUrl,
  alt,
  className,
}: {
  proxyUrl: string;
  directUrl: string;
  alt: string;
  className: string;
}) {
  const [stage, setStage] = useState<'proxy' | 'direct' | 'none'>(
    proxyUrl ? 'proxy' : directUrl ? 'direct' : 'none'
  );
  const src = stage === 'proxy' ? proxyUrl : stage === 'direct' ? directUrl : '';
  if (!src || stage === 'none') return null;

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt={alt}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      className={className}
      onError={() => {
        setStage((prev) => (prev === 'proxy' && directUrl && directUrl !== proxyUrl ? 'direct' : 'none'));
      }}
    />
  );
}

function PersonAvatar({ member }: { member: SiliconCastMember }) {
  const [stage, setStage] = useState<'proxy' | 'direct' | 'none'>(
    member.profileProxy ? 'proxy' : member.profileDirect ? 'direct' : 'none'
  );
  const src = stage === 'proxy' ? member.profileProxy : stage === 'direct' ? member.profileDirect : '';

  if (!src || stage === 'none') {
    return (
      <div className="flex aspect-[2/3] w-full items-center justify-center rounded-xl border border-white/10 bg-white/[0.05] text-white/30">
        <svg className="h-7 w-7" fill="none" stroke="currentColor" strokeWidth="1.5" viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="12" cy="8" r="3.5" />
          <path strokeLinecap="round" d="M5 19.5c1.5-3.2 4-4.8 7-4.8s5.5 1.6 7 4.8" />
        </svg>
      </div>
    );
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt={member.name}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      className="aspect-[2/3] w-full rounded-xl border border-white/10 bg-white/[0.04] object-cover object-top"
      onError={() => {
        setStage((prev) =>
          prev === 'proxy' && member.profileDirect && member.profileDirect !== member.profileProxy
            ? 'direct'
            : 'none'
        );
      }}
    />
  );
}

/**
 * 映匣风格影片详情弹窗（对齐 Yingxia-Data-API.md 全部字段）：
 * - 顶部 heroPoster / backdrop + 透明 PNG 艺术字 Logo
 * - 豆瓣/IMDb/Trakt/烂番茄/爆米花/TMDB/Metacritic/Letterboxd 单行多站评分徽标
 * - IMDb GraphQL 预告片解析与原生 <video> 代理播放
 * - 完整简介、主创、演职人员头像横滑、剧照图集与可用片源
 */
export function MovieDetailModal({
  movie,
  hits,
  hitsLoading,
  isAdmin,
  onClose,
  onPlay,
}: MovieDetailModalProps) {
  const [details, setDetails] = useState<SiliconMovieDetails | null>(null);
  const [detailsLoading, setDetailsLoading] = useState(true);
  const [backdropFailed, setBackdropFailed] = useState(false);

  const [trailerOpen, setTrailerOpen] = useState(false);
  const [trailerLoading, setTrailerLoading] = useState(false);
  const [trailerUrl, setTrailerUrl] = useState('');
  const [trailerTitle, setTrailerTitle] = useState('');
  const [trailerError, setTrailerError] = useState('');

  useEffect(() => {
    let cancelled = false;
    setDetails(null);
    setBackdropFailed(false);
    setDetailsLoading(true);
    setTrailerOpen(false);
    setTrailerUrl('');
    setTrailerTitle('');
    setTrailerError('');

    void fetchSiliconDetailsCached(movie.id, movie.ty, movie.t)
      .then((res) => {
        if (!cancelled) setDetails(res);
      })
      .finally(() => {
        if (!cancelled) setDetailsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [movie.id, movie.t, movie.ty]);

  const rawBanner =
    details?.backdropProxy ||
    details?.backdropDirect ||
    details?.heroPosterProxy ||
    details?.heroPosterDirect ||
    movie.backdrop ||
    details?.posterProxy ||
    movie.poster ||
    '';
  const bannerUrl = !backdropFailed ? toHeroMedia(rawBanner) : toHeroMedia(movie.poster || '');

  const rating = details?.rating || movie.r || 0;
  const voteCount = details?.voteCount || 0;
  const releaseDate = details?.releaseDate || movie.d || (movie.y ? String(movie.y) : '');
  const runtimeText = formatRuntime(details?.runtime || 0);
  const overview = details?.overview || movie.w || '';
  const cast = details?.cast || [];
  const crew = details?.crew || [];
  const stills = details?.stills || [];
  const trailerKey = details?.trailer?.key || details?.imdbID || '';

  const badges = useMemo(
    () => buildRatingBadges(details?.ratings, rating, voteCount),
    [details?.ratings, rating, voteCount]
  );

  const toggleTrailer = async () => {
    if (trailerOpen) {
      setTrailerOpen(false);
      return;
    }
    setTrailerOpen(true);
    if (trailerUrl || !trailerKey) return;

    setTrailerLoading(true);
    setTrailerError('');
    try {
      const res = await fetch(`/api/silicon/trailer?id=${encodeURIComponent(trailerKey)}`);
      const data = (await res.json()) as {
        found?: boolean;
        trailer?: { streamUrl?: string; title?: string };
      };
      if (data.found && data.trailer?.streamUrl) {
        setTrailerUrl(data.trailer.streamUrl);
        setTrailerTitle(data.trailer.title || '官方预告片');
      } else {
        setTrailerError('暂无可播放的预告片');
      }
    } catch {
      setTrailerError('预告片加载失败，请稍后重试');
    } finally {
      setTrailerLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 overflow-y-auto bg-black/80 backdrop-blur-md lg:flex lg:items-center lg:justify-center lg:p-6"
      onClick={onClose}
    >
      <div
        className="mx-auto min-h-screen w-full max-w-3xl overflow-hidden bg-[#0b0c10] pb-12 lg:min-h-0 lg:max-h-[90vh] lg:overflow-y-auto lg:rounded-3xl lg:border lg:border-white/12 lg:pb-8"
        onClick={(e) => e.stopPropagation()}
      >
        {/* 顶部剧照与艺术字 Logo */}
        <div className="relative flex aspect-[16/9] w-full items-end overflow-hidden bg-[#101217] p-5 lg:p-7">
          {bannerUrl ? (
            <CinemaImg
              src={bannerUrl}
              alt={movie.t}
              loading="eager"
              decoding="async"
              onAllFailed={() => setBackdropFailed(true)}
              className="pointer-events-none absolute inset-0 h-full w-full object-cover object-center opacity-78"
            />
          ) : null}
          <div
            className="pointer-events-none absolute inset-0"
            style={{
              background:
                'linear-gradient(to top, #0b0c10 8%, rgba(11,12,16,0.58) 52%, rgba(11,12,16,0.18) 100%)',
            }}
          />
          <button
            type="button"
            className="glass absolute left-4 top-4 z-10 inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-xs text-white/90 backdrop-blur-md transition hover:bg-white/20"
            onClick={onClose}
          >
            <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.8" viewBox="0 0 24 24" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 18l-6-6 6-6" />
            </svg>
            <span>返回</span>
          </button>

          <div className="relative z-10 max-w-xl">
            <TitleLogo
              id={movie.id}
              type={movie.ty}
              title={movie.t}
              initialLogo={details?.logo || movie.logo}
              size="detail"
            />
            {details?.tagline && (
              <p className="mt-1.5 text-xs italic text-white/70 lg:text-sm">{details.tagline}</p>
            )}
          </div>
        </div>

        <div className="space-y-6 p-5 lg:p-7">
          {/* 多站评分徽标（单行横排不换行，按 §3.1 顺序） */}
          {badges.length > 0 && (
            <div className="no-scrollbar flex items-center gap-2 overflow-x-auto pb-0.5">
              {badges.map((b) => (
                <span
                  key={b.key}
                  className={`inline-flex shrink-0 items-center gap-1.5 rounded-md border px-2 py-1 font-mono text-[11px] leading-none ${b.accent}`}
                >
                  <span className="opacity-80">{b.label}</span>
                  <span className="font-semibold text-[#f3efe6]">{b.value}</span>
                </span>
              ))}
            </div>
          )}

          {/* 元数据与预告片按钮栏 */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2 font-mono text-xs text-white/70">
              {badges.length === 0 && rating > 0 && (
                <span className="inline-flex items-center gap-1 rounded-md border border-white/15 bg-white/[0.06] px-2 py-0.5 text-[#ffd27a]">
                  <span className="font-semibold">{rating.toFixed(1)}</span>
                </span>
              )}
              {releaseDate && <span>{releaseDate}</span>}
              {runtimeText && <span>· {runtimeText}</span>}
              {movie.ty && <span>· {movie.ty}</span>}
              {details?.genres?.map((g) => (
                <span
                  key={g}
                  className="rounded-full border border-white/12 bg-white/[0.05] px-2 py-0.5 font-sans text-[11px] text-white/75"
                >
                  {g}
                </span>
              ))}
            </div>

            {trailerKey && /^tt\d+$/.test(trailerKey) && (
              <button
                type="button"
                onClick={() => void toggleTrailer()}
                className="inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-white/10 px-3.5 py-1.5 text-xs font-medium text-[#f3efe6] transition hover:bg-white/20"
              >
                <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.8" viewBox="0 0 24 24" aria-hidden="true">
                  <rect x="2" y="5" width="20" height="14" rx="2.5" />
                  <path fill="currentColor" stroke="none" d="M10 9l5 3-5 3V9z" />
                </svg>
                <span>{trailerOpen ? '收起预告片' : '观看预告片'}</span>
              </button>
            )}
          </div>

          {/* 预告片播放器（IMDb GraphQL -> /api/silicon/trailer/stream Range 代理） */}
          {trailerOpen && (
            <div className="overflow-hidden rounded-2xl border border-white/12 bg-black">
              {trailerLoading ? (
                <div className="flex aspect-video w-full items-center justify-center font-mono text-xs text-white/50">
                  正在解析 IMDb 预告片直链…
                </div>
              ) : trailerUrl ? (
                <div>
                  <video
                    src={trailerUrl}
                    controls
                    autoPlay
                    playsInline
                    className="aspect-video w-full bg-black"
                  />
                  {trailerTitle && (
                    <div className="border-t border-white/10 px-3.5 py-2 text-[11px] text-white/60">
                      {trailerTitle}
                    </div>
                  )}
                </div>
              ) : (
                <div className="flex aspect-video w-full items-center justify-center px-4 text-center text-xs text-white/55">
                  {trailerError || '暂无预告片'}
                </div>
              )}
            </div>
          )}

          {/* 影片简介 */}
          <section>
            <h3 className="mb-2 text-xs font-semibold tracking-wide text-white/55">影片简介</h3>
            <p className="text-sm leading-relaxed text-[#e8e4dc]/90">
              {overview || (detailsLoading ? '正在加载影片详情…' : '暂无详细简介。')}
            </p>
          </section>

          {/* 剧照图集（为空不显示） */}
          {stills.length > 0 && (
            <section>
              <div className="mb-2.5 flex items-center justify-between">
                <h3 className="text-xs font-semibold tracking-wide text-white/55">剧照图集</h3>
                <span className="font-mono text-[10px] text-white/35">{stills.length} 张</span>
              </div>
              <div className="no-scrollbar flex gap-2.5 overflow-x-auto pb-1">
                {stills.map((s, idx) => (
                  <div
                    key={`${s.directUrl}-${idx}`}
                    className="aspect-[16/9] w-[220px] flex-shrink-0 overflow-hidden rounded-xl border border-white/10 bg-white/[0.04]"
                  >
                    <ProxyImg
                      proxyUrl={s.proxyUrl}
                      directUrl={s.directUrl}
                      alt={`${movie.t} 剧照 ${idx + 1}`}
                      className="h-full w-full object-cover"
                    />
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* 演职人员（为空不显示） */}
          {cast.length > 0 && (
            <section>
              <div className="mb-2.5 flex items-center justify-between">
                <h3 className="text-xs font-semibold tracking-wide text-white/55">演员阵容</h3>
                <span className="font-mono text-[10px] text-white/35">{cast.length} 位</span>
              </div>
              <div className="no-scrollbar flex gap-3 overflow-x-auto pb-1">
                {cast.map((member) => (
                  <div key={member.id} className="w-[82px] flex-shrink-0 lg:w-[92px]">
                    <PersonAvatar member={member} />
                    <div className="mt-1.5 truncate text-[11px] font-medium text-[#f3efe6]">
                      {member.name}
                    </div>
                    {member.role && (
                      <div className="truncate text-[10px] text-white/45">{member.role}</div>
                    )}
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* 主创人员（为空不显示） */}
          {crew.length > 0 && (
            <section>
              <h3 className="mb-2 text-xs font-semibold tracking-wide text-white/55">主创团队</h3>
              <div className="flex flex-wrap gap-2">
                {crew.map((member) => (
                  <span
                    key={`${member.id}-${member.role}`}
                    className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.04] px-3 py-1 text-[11px] text-white/80"
                  >
                    <span>{member.name}</span>
                    {member.role && <span className="text-white/40">{member.role}</span>}
                  </span>
                ))}
              </div>
            </section>
          )}

          {/* AI 30 秒决策卡 */}
          <DecisionCard title={movie.t} year={movie.y || undefined} overview={overview} compact />

          {/* 可用片源 */}
          <section>
            <div className="mb-2.5 flex items-center justify-between">
              <h3 className="text-xs font-semibold text-white/80">可用片源</h3>
              <span className="font-mono text-[10px] text-white/40">
                {hitsLoading ? '正在校验片源…' : `${hits.length} 条`}
              </span>
            </div>
            {!hitsLoading && hits.length === 0 && (
              <p className="text-xs text-white/45">
                没有找到可播放的片源。{isAdmin ? '请在设置 → 管理员控制台中勾选点播源。' : '请联系管理员检查点播源配置。'}
              </p>
            )}
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {hits.slice(0, 8).map((hit) => (
                <button
                  key={`${hit.sourceKey}-${hit.vodId}`}
                  type="button"
                  className="glass flex w-full items-center justify-between rounded-xl px-3.5 py-2.5 text-left text-xs transition hover:bg-white/12"
                  onClick={() => onPlay(hit)}
                >
                  <span className="min-w-0 pr-2">
                    <span className="block truncate font-medium text-[#f3efe6]">{hit.name}</span>
                    <span className="text-white/45">
                      {hit.sourceName}
                      {hit.remarks ? ` · ${hit.remarks}` : ''}
                    </span>
                  </span>
                  <span className="shrink-0 font-medium text-[#f3efe6]">播放 ›</span>
                </button>
              ))}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
