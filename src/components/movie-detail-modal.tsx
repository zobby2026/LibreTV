'use client';

import { useEffect, useState } from 'react';
import type { CatalogItem } from '@/lib/catalog';
import type { SiliconCastMember, SiliconMovieDetails } from '@/lib/silicon';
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

function CastAvatar({ member }: { member: SiliconCastMember }) {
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
      className="aspect-[2/3] w-full rounded-xl border border-white/10 bg-white/[0.04] object-cover object-top"
      onError={() => {
        setStage((prev) => {
          if (prev === 'proxy' && member.profileDirect && member.profileDirect !== member.profileProxy) {
            return 'direct';
          }
          return 'none';
        });
      }}
    />
  );
}

/**
 * 映匣风格影片详情弹窗：
 * - 顶部剧照 + 透明 PNG 艺术字 logo（MetadataProxy 三级回退）
 * - 完整元数据（评分、投票人数、上映日期、时长、类型）
 * - 预告片内嵌播放 / 外链切换
 * - 完整影片简介
 * - 演员阵容横向列表（头像走 MetadataProxy 回退）
 * - 可用片源播放列表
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
  const [activeTrailerIdx, setActiveTrailerIdx] = useState<number | null>(null);
  const [backdropFailed, setBackdropFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setDetails(null);
    setActiveTrailerIdx(null);
    setBackdropFailed(false);
    setDetailsLoading(true);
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
    movie.backdrop ||
    details?.posterProxy ||
    movie.poster ||
    '';
  const bannerUrl = !backdropFailed ? toHeroMedia(rawBanner) : toHeroMedia(movie.poster || '');

  const rating = details?.rating || movie.r || 0;
  const releaseDate = details?.releaseDate || movie.d || (movie.y ? String(movie.y) : '');
  const runtimeText = formatRuntime(details?.runtime || 0);
  const overview = details?.overview || movie.w || '';
  const trailers = details?.trailers || [];
  const cast = details?.cast || [];
  const activeTrailer = activeTrailerIdx !== null ? trailers[activeTrailerIdx] : null;
  const canEmbedYoutube = Boolean(
    activeTrailer?.key && activeTrailer.site.toLowerCase().includes('youtube')
  );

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
              className="pointer-events-none absolute inset-0 h-full w-full object-cover object-center opacity-75"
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
          {/* 元数据与预告片按钮栏 */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2 font-mono text-xs text-white/70">
              {rating > 0 && (
                <span className="inline-flex items-center gap-1 rounded-md border border-white/15 bg-white/[0.06] px-2 py-0.5 text-[#ffd27a]">
                  <svg className="h-3 w-3 fill-current" viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M12 2l2.9 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l7.1-1.01L12 2z" />
                  </svg>
                  <span className="font-semibold">{rating.toFixed(1)}</span>
                  {details?.voteCount ? (
                    <span className="text-[10px] text-white/50">({details.voteCount})</span>
                  ) : null}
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

            {trailers.length > 0 && (
              <button
                type="button"
                onClick={() => setActiveTrailerIdx(activeTrailerIdx === null ? 0 : null)}
                className="inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-white/10 px-3.5 py-1.5 text-xs font-medium text-[#f3efe6] transition hover:bg-white/20"
              >
                <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.8" viewBox="0 0 24 24" aria-hidden="true">
                  <rect x="2" y="5" width="20" height="14" rx="2.5" />
                  <path fill="currentColor" stroke="none" d="M10 9l5 3-5 3V9z" />
                </svg>
                <span>{activeTrailerIdx === null ? '观看预告片' : '收起预告片'}</span>
              </button>
            )}
          </div>

          {/* 预告片内嵌播放区 */}
          {activeTrailer && (
            <div className="overflow-hidden rounded-2xl border border-white/12 bg-black">
              {canEmbedYoutube ? (
                <div className="aspect-video w-full">
                  <iframe
                    src={`https://www.youtube-nocookie.com/embed/${encodeURIComponent(activeTrailer.key)}?autoplay=1`}
                    title={activeTrailer.name}
                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                    allowFullScreen
                    className="h-full w-full border-0"
                  />
                </div>
              ) : (
                <div className="flex items-center justify-between px-4 py-3 text-xs text-white/80">
                  <span className="truncate">{activeTrailer.name}</span>
                  <a
                    href={activeTrailer.url}
                    target="_blank"
                    rel="noreferrer"
                    className="shrink-0 rounded-full bg-[#f3efe6] px-3 py-1 text-[11px] font-medium text-[#08090b]"
                  >
                    新窗口播放
                  </a>
                </div>
              )}
              {trailers.length > 1 && (
                <div className="flex gap-2 overflow-x-auto border-t border-white/10 p-2.5 no-scrollbar">
                  {trailers.map((t, idx) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setActiveTrailerIdx(idx)}
                      className={`shrink-0 rounded-full px-3 py-1 text-[11px] transition ${
                        idx === activeTrailerIdx
                          ? 'bg-[#f3efe6] font-medium text-[#08090b]'
                          : 'bg-white/[0.08] text-white/75 hover:bg-white/15'
                      }`}
                    >
                      {t.name}
                    </button>
                  ))}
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

          {/* 演员阵容 */}
          {cast.length > 0 && (
            <section>
              <div className="mb-2.5 flex items-center justify-between">
                <h3 className="text-xs font-semibold tracking-wide text-white/55">演职人员</h3>
                <span className="font-mono text-[10px] text-white/35">{cast.length} 位</span>
              </div>
              <div className="no-scrollbar flex gap-3 overflow-x-auto pb-1">
                {cast.map((member) => (
                  <div key={member.id} className="w-[82px] flex-shrink-0 lg:w-[92px]">
                    <CastAvatar member={member} />
                    <div className="mt-1.5 truncate text-[11px] font-medium text-[#f3efe6]">
                      {member.name}
                    </div>
                    {member.character && (
                      <div className="truncate text-[10px] text-white/45">{member.character}</div>
                    )}
                  </div>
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
