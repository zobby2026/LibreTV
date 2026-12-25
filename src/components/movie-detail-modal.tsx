'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { SiliconProbeResult } from '@/app/api/silicon/probe/route';
import type { SiliconEpisodeMeta, SiliconSeasonPayload } from '@/app/api/silicon/season/route';
import type { SiliconSourceHit } from '@/app/api/silicon/search/route';
import type { CleanedPlayRoute } from '@/lib/cms-routes';
import { db, type HistoryEntry } from '@/lib/db';
import { findEpisodeIndexInRoute, isAirDateUnaired, isSpecialEpisodeName } from '@/lib/episode-matcher';
import { formatFinishEtaCopy } from '@/lib/finish-eta';
import { extractPosterPaint, type PosterPaint } from '@/lib/palette';
import {
  inferSiliconMediaType,
  type SiliconCastMember,
  type SiliconMovieDetails,
  type SiliconStudio,
} from '@/lib/silicon';
import {
  assessSourceMatch,
  normalizeTitleForMatch,
  scoreCandidateForSort,
  type MatchAssessment,
  type MatchTarget,
} from '@/lib/source-matcher';
import type { SearchResultItem } from '@/lib/types';
import { CinemaImg } from './cinema-img';
import { RatingBadgeRow } from './rating-badges';
import { fetchSiliconDetailsCached, TitleLogo } from './title-logo';

export interface DetailMovieInput {
  id?: string | number;
  t: string;
  y?: number;
  d?: string;
  r?: number;
  ty?: string;
  poster?: string;
  backdrop?: string;
  logo?: string;
  w?: string;
}

interface MovieDetailModalProps {
  movie: DetailMovieInput;
  hits: SearchResultItem[];
  hitsLoading: boolean;
  isAdmin: boolean;
  variant?: 'modal' | 'page';
  onClose: () => void;
  onPlay: (hit: SearchResultItem, opts?: { index?: number; episodeUrl?: string }) => void;
}

interface ScoredHit {
  key: string;
  hit: SearchResultItem;
  assessment: MatchAssessment;
  hasDirectRoute: boolean;
  probeUrl?: string;
  episodes?: { name: string; url: string }[];
  routes?: CleanedPlayRoute[];
  probe?: SiliconProbeResult;
  sortScore: number;
}

const MATCH_CACHE_TTL_MS = 10 * 60 * 1000;
const matchCache = new Map<string, { ts: number; rawHits: SiliconSourceHit[] }>();
const inflightPrefetch = new Map<string, Promise<SiliconSourceHit[]>>();
const SEASON_CN_NUMS = ['', '一', '二', '三', '四', '五', '六', '七', '八', '九', '十', '十一', '十二'];
const TRAILER_EP_RE = /(预告|先导|trailer|teaser|\bpv\b)/i;

function getCachedRawHits(term: string): SiliconSourceHit[] | null {
  const key = term.trim().toLowerCase();
  if (!key) return null;
  const entry = matchCache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.ts > MATCH_CACHE_TTL_MS) {
    matchCache.delete(key);
    return null;
  }
  return entry.rawHits;
}

function setCachedRawHits(term: string, rawHits: SiliconSourceHit[]): void {
  const key = term.trim().toLowerCase();
  if (!key) return;
  matchCache.set(key, { ts: Date.now(), rawHits });
}

async function fetchSiliconRawHits(wd: string): Promise<SiliconSourceHit[]> {
  const clean = wd.trim();
  if (!clean) return [];
  const cached = getCachedRawHits(clean);
  if (cached) return cached;

  const key = clean.toLowerCase();
  const pending = inflightPrefetch.get(key);
  if (pending) return pending;

  const job = fetch(`/api/silicon/search?wd=${encodeURIComponent(clean)}`)
    .then(async (res) => {
      if (!res.ok) return [];
      const data = (await res.json()) as { rawHits?: SiliconSourceHit[] };
      const hits = Array.isArray(data.rawHits) ? data.rawHits : [];
      setCachedRawHits(clean, hits);
      return hits;
    })
    .catch(() => [])
    .finally(() => {
      inflightPrefetch.delete(key);
    });

  inflightPrefetch.set(key, job);
  return job;
}

/** 卡片点击/悬停预热 CMS 片源匹配，进入详情页可直接 0ms 命中 P0 缓存 */
export function prefetchSiliconRawHits(title: string): void {
  const clean = (title || '').trim();
  if (!clean) return;
  if (getCachedRawHits(clean)) return;
  void fetchSiliconRawHits(clean);
}

function toHeroMedia(url?: string): string {
  if (!url) return '';
  return url.replace('/api/img/original/', '/api/img/w780/');
}

function upgradeStillToHighRes(url: string): string {
  return url.replace('/t/p/w780/', '/t/p/w1280/').replace('/t/p/w500/', '/t/p/w1280/');
}

function formatRuntime(minutes: number): string {
  if (!minutes || minutes <= 0) return '';
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h > 0 && m > 0) return `${h}h ${m}m`;
  if (h > 0) return `${h} 小时`;
  return `${m} 分钟`;
}

function resolutionLabel(height?: number): string {
  if (!height || height <= 0) return '';
  if (height >= 2160) return '4K';
  if (height >= 1080) return '1080P';
  if (height >= 720) return '720P';
  return `${height}P`;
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
  useEffect(() => {
    setStage(proxyUrl ? 'proxy' : directUrl ? 'direct' : 'none');
  }, [proxyUrl, directUrl]);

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

function StudioBadge({ studio }: { studio: SiliconStudio }) {
  const [stage, setStage] = useState<'proxy' | 'direct' | 'text'>(
    studio.logoProxy ? 'proxy' : studio.logoDirect ? 'direct' : 'text'
  );
  const src = stage === 'proxy' ? studio.logoProxy : stage === 'direct' ? studio.logoDirect : '';

  if (!src || stage === 'text') {
    return (
      <span className="inline-flex items-center rounded-md border border-white/10 bg-white/[0.04] px-2 py-1 text-[11px] text-white/75">
        {studio.name}
      </span>
    );
  }

  return (
    <span
      title={studio.name}
      className="inline-flex h-7 items-center rounded-md border border-white/10 bg-white/[0.06] px-2 py-1"
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={src}
        alt={studio.name}
        loading="lazy"
        decoding="async"
        referrerPolicy="no-referrer"
        className="max-h-4 w-auto max-w-[84px] object-contain opacity-90 brightness-0 invert"
        onError={() => {
          setStage((prev) =>
            prev === 'proxy' && studio.logoDirect && studio.logoDirect !== studio.logoProxy
              ? 'direct'
              : 'text'
          );
        }}
      />
    </span>
  );
}

function collectAliasSearchTerms(details: SiliconMovieDetails | null, primaryTitle: string): string[] {
  if (!details) return [];
  const triedLower = new Set<string>([primaryTitle.trim().toLowerCase()]);
  const triedNorm = new Set<string>();
  const primaryNorm = normalizeTitleForMatch(primaryTitle);
  if (primaryNorm) triedNorm.add(primaryNorm);
  const out: string[] = [];

  const pushUnique = (raw?: string): boolean => {
    const s = (raw || '').trim();
    if (s.length < 2 || s.length > 40) return false;
    const lower = s.toLowerCase();
    const norm = normalizeTitleForMatch(s);
    if (triedLower.has(lower) || (norm.length > 0 && triedNorm.has(norm))) return false;
    triedLower.add(lower);
    if (norm.length > 0) triedNorm.add(norm);
    out.push(s);
    return true;
  };

  pushUnique(details.title);
  pushUnique(details.originalName);

  // 对齐 YingxiaHarmony DetailPage.ets：中文别名最多 3 个，拉丁别名仅取合规英文/数字标题且最多 1 个
  let cjkAdded = 0;
  let latinAdded = 0;
  for (const alias of details.otherNames || []) {
    const clean = alias.trim();
    if (clean.length < 2 || clean.length > 40) continue;
    if (/[\u4e00-\u9fa5]/.test(clean)) {
      if (cjkAdded < 3 && pushUnique(clean)) cjkAdded += 1;
    } else if (/^[a-zA-Z0-9\s:'\-.,!&]+$/.test(clean) && /[a-zA-Z]{3,}/.test(clean)) {
      if (latinAdded < 1 && pushUnique(clean)) latinAdded += 1;
    }
    if (cjkAdded >= 3 && latinAdded >= 1) break;
  }

  return out;
}

function findCmsTrailerUrl(hits: SiliconSourceHit[]): string {
  for (const h of hits) {
    for (const r of h.routes || []) {
      if (!r.isDirect) continue;
      for (const ep of r.episodes || []) {
        if (
          TRAILER_EP_RE.test(ep.name) &&
          ep.url &&
          !/\.(html?|php)(\?|#|$)/i.test(ep.url) &&
          /\.(mp4|m3u8)(\?|#|$)/i.test(ep.url)
        ) {
          return ep.url;
        }
      }
    }
  }
  return '';
}

function shouldDeferHeroTrailer(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return true;
  } catch {
    /* 忽略不支持 matchMedia 的环境 */
  }
  const conn = (navigator as Navigator & {
    connection?: { saveData?: boolean; effectiveType?: string };
  }).connection;
  if (conn?.saveData) return true;
  if (conn?.effectiveType === 'slow-2g' || conn?.effectiveType === '2g') return true;
  return false;
}

function isHlsUrl(url: string): boolean {
  return /\.m3u8(\?|#|$)/i.test(url) || /mpegurl/i.test(url);
}

function formatMonthDay(rawDate: string): string {
  const m = rawDate.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (!m) return rawDate;
  return `${Number(m[2])}月${Number(m[3])}日`;
}

/**
 * 映匣风格影片详情页 / 弹窗（桌面端双栏 + 移动端单栏）：
 * - Hero 背景静音自动播放预告片（IMDb GraphQL + CMS MP4 兜底，视口离开自动暂停，进正片立即释放）
 * - 海报主色调自适应取色融合 Hero 渐变
 * - TMDB 16:9 选集预览横滑卡 + 紧凑网格切换 + 独立「先导 / 花絮」栏 + 跨源三级回退
 * - 剧照图集 16:9 横滑轨道 + 高清全屏灯箱（支持键盘与左右翻页）
 */
export function MovieDetailModal({
  movie,
  hits,
  hitsLoading,
  isAdmin,
  variant = 'modal',
  onClose,
  onPlay,
}: MovieDetailModalProps) {
  const movieId = movie.id ?? movie.t;
  const movieType = movie.ty ?? '';
  const isPage = variant === 'page';
  const shareType = inferSiliconMediaType(movieType);
  const shareHref = `/title/${encodeURIComponent(shareType)}/${encodeURIComponent(String(movieId))}?t=${encodeURIComponent(movie.t)}${movie.y ? `&y=${encodeURIComponent(String(movie.y))}` : ''}`;

  const [copiedLink, setCopiedLink] = useState(false);
  const [details, setDetails] = useState<SiliconMovieDetails | null>(null);
  const [detailsLoading, setDetailsLoading] = useState(true);
  const [backdropFailed, setBackdropFailed] = useState(false);
  const [heroPaint, setHeroPaint] = useState<PosterPaint>({
    color: '#0b0c10',
    rgb: '11, 12, 16',
    isDark: true,
  });

  const [overviewExpanded, setOverviewExpanded] = useState(false);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [showLowMatchSources, setShowLowMatchSources] = useState(false);
  const [selectedSeasonIdx, setSelectedSeasonIdx] = useState(0);
  const [selectedSourceKey, setSelectedSourceKey] = useState<string | null>(null);
  const [sourcePickerOpen, setSourcePickerOpen] = useState(false);
  const [episodeSortOrder, setEpisodeSortOrder] = useState<'asc' | 'desc'>('asc');
  const [episodeViewMode, setEpisodeViewMode] = useState<'cards' | 'grid'>('cards');
  const [seasonEpisodes, setSeasonEpisodes] = useState<SiliconEpisodeMeta[]>([]);
  const [seasonLoading, setSeasonLoading] = useState(false);
  const seasonCacheRef = useRef<Map<string, SiliconEpisodeMeta[]>>(new Map());
  const sourcePickerRef = useRef<HTMLDivElement | null>(null);
  const episodeRailRef = useRef<HTMLDivElement | null>(null);

  const [siliconHits, setSiliconHits] = useState<SiliconSourceHit[]>([]);
  const [matchingPhase, setMatchingPhase] = useState<'idle' | 'p1' | 'p2' | 'done'>('idle');
  const [probeMap, setProbeMap] = useState<Record<string, SiliconProbeResult>>({});
  const matchSeqRef = useRef(0);

  // Hero 背景静音循环预告片状态（省流 / 减少动态效果下默认停在海报等手动点播）
  const heroBoxRef = useRef<HTMLDivElement | null>(null);
  const heroVideoRef = useRef<HTMLVideoElement | null>(null);
  const heroHlsRef = useRef<{ destroy: () => void } | null>(null);
  const [heroTrailerUrl, setHeroTrailerUrl] = useState('');
  const [trailerDeferred, setTrailerDeferred] = useState(false);
  const [trailerPlaying, setTrailerPlaying] = useState(false);
  const [trailerLoading, setTrailerLoading] = useState(false);
  const [trailerMuted, setTrailerMuted] = useState(true);
  const [trailerPaused, setTrailerPaused] = useState(false);
  const [trailerFailed, setTrailerFailed] = useState(false);
  const [etaNowMs, setEtaNowMs] = useState(() => Date.now());
  const [savedHistory, setSavedHistory] = useState<HistoryEntry | null>(null);

  const destroyHeroHls = useCallback(() => {
    if (heroHlsRef.current) {
      try {
        heroHlsRef.current.destroy();
      } catch {
        /* 忽略销毁异常 */
      }
      heroHlsRef.current = null;
    }
  }, []);

  const stopHeroTrailer = useCallback(() => {
    destroyHeroHls();
    const vid = heroVideoRef.current;
    if (vid) {
      try {
        vid.pause();
        vid.removeAttribute('src');
        vid.load();
      } catch {
        /* 忽略卸载异常 */
      }
    }
    setTrailerPlaying(false);
    setTrailerLoading(false);
    setTrailerPaused(true);
  }, [destroyHeroHls]);

  const triggerPlay = useCallback(
    (hit: SearchResultItem, opts?: { index?: number; episodeUrl?: string }) => {
      stopHeroTrailer();
      onPlay(hit, opts);
    },
    [onPlay, stopHeroTrailer]
  );

  useEffect(() => {
    const seq = ++matchSeqRef.current;
    let cancelled = false;

    setDetails(null);
    setBackdropFailed(false);
    setDetailsLoading(true);
    setOverviewExpanded(false);
    setLightboxIndex(null);
    setShowLowMatchSources(false);
    setSelectedSeasonIdx(0);
    setSelectedSourceKey(null);
    setSourcePickerOpen(false);
    setEpisodeSortOrder('asc');
    setEpisodeViewMode('cards');
    setSeasonEpisodes([]);
    setSeasonLoading(false);
    setSiliconHits([]);
    setProbeMap({});
    setMatchingPhase('p1');
    setHeroTrailerUrl('');
    setTrailerDeferred(shouldDeferHeroTrailer());
    setTrailerPlaying(false);
    setTrailerLoading(false);
    setTrailerMuted(true);
    setTrailerPaused(shouldDeferHeroTrailer());
    setTrailerFailed(false);

    const detailsPromise = fetchSiliconDetailsCached(movieId, movieType, movie.t).then((res) => {
      if (!cancelled && seq === matchSeqRef.current) setDetails(res);
      return res;
    });

    detailsPromise.finally(() => {
      if (!cancelled && seq === matchSeqRef.current) setDetailsLoading(false);
    });

    const mergeHits = (prev: SiliconSourceHit[], incoming: SiliconSourceHit[]) => {
      const byKey = new Map<string, SiliconSourceHit>();
      for (const h of prev) byKey.set(`${h.sourceKey}::${h.vodId}`, h);
      for (const h of incoming) byKey.set(`${h.sourceKey}::${h.vodId}`, h);
      return Array.from(byKey.values());
    };

    const runPipeline = async () => {
      const primary = movie.t.trim();
      const targetBase: MatchTarget = {
        title: primary,
        mediaType: movieType && /剧|综艺|番|动漫/i.test(movieType) ? 'tv' : 'movie',
        year: movie.y || undefined,
      };

      const scoreMax = (list: SiliconSourceHit[], target: MatchTarget) =>
        list.reduce((max, h) => {
          const a = assessSourceMatch(target, {
            sourceKey: h.sourceKey,
            sourceName: h.sourceName,
            vodId: h.vodId,
            title: h.title,
            subTitle: h.subTitle,
            typeName: h.typeName,
            year: h.year,
            remarks: h.remarks,
            actor: h.actor,
            director: h.director,
            durationMinutes: h.durationMinutes,
            episodeCount: h.episodeCount,
            hasDirectRoute: h.hasDirectRoute,
          });
          return Math.max(max, h.hasDirectRoute ? a.score : 0);
        }, 0);

      // P0: 命中 10 分钟关键词缓存直接秒开
      const cached = getCachedRawHits(primary);
      let pool: SiliconSourceHit[] = cached ? [...cached] : [];
      if (pool.length > 0 && !cancelled && seq === matchSeqRef.current) {
        setSiliconHits(pool);
      }

      // P1: 主标题并发搜源，900ms 未拿到 >= 70 直链则触发别名补搜
      let gotHighDirect = scoreMax(pool, targetBase) >= 70;
      const p1Task = cached
        ? Promise.resolve(cached)
        : fetchSiliconRawHits(primary).then((res) => {
            if (cancelled || seq !== matchSeqRef.current) return res;
            pool = mergeHits(pool, res);
            setSiliconHits(pool);
            if (scoreMax(pool, targetBase) >= 70) gotHighDirect = true;
            return res;
          });

      await Promise.race([p1Task, new Promise((r) => setTimeout(r, 900))]);
      const meta = await detailsPromise;
      if (cancelled || seq !== matchSeqRef.current) return;

      const enrichedTarget: MatchTarget = {
        title: meta?.title || primary,
        originalName: meta?.originalName,
        otherNames: meta?.otherNames,
        mediaType: meta?.type || targetBase.mediaType,
        isVariety: meta?.isVariety,
        genres: meta?.genres,
        year: meta?.year || targetBase.year,
        runtimeMinutes: meta?.runtime,
        castNames: meta?.cast?.map((c) => c.name),
        crewNames: meta?.crew?.map((c) => c.name),
        totalEpisodeCount: meta?.totalEpisodeCount,
      };

      if (!gotHighDirect) {
        const aliases = collectAliasSearchTerms(meta, primary);
        if (aliases.length > 0) {
          const aliasResults = await Promise.allSettled(aliases.map((a) => fetchSiliconRawHits(a)));
          if (cancelled || seq !== matchSeqRef.current) return;
          for (const r of aliasResults) {
            if (r.status === 'fulfilled' && r.value.length > 0) {
              pool = mergeHits(pool, r.value);
            }
          }
          setSiliconHits(pool);
        }
      }

      await p1Task;
      if (cancelled || seq !== matchSeqRef.current) return;

      // P2: 对齐 YingxiaHarmony DetailPage.ets：兜底中文前缀收紧至 5 字以上取前 3 字，降低短词泛搜误拉老剧
      const normPrimary = normalizeTitleForMatch(primary);
      if (
        scoreMax(pool, enrichedTarget) < 50 &&
        /^[\u4e00-\u9fa5]{5,}$/u.test(normPrimary)
      ) {
        setMatchingPhase('p2');
        const prefixHits = await fetchSiliconRawHits(normPrimary.slice(0, 3));
        if (cancelled || seq !== matchSeqRef.current) return;
        pool = mergeHits(pool, prefixHits);
        setSiliconHits(pool);
      }

      if (!cancelled && seq === matchSeqRef.current) setMatchingPhase('done');
    };

    void runPipeline();

    return () => {
      cancelled = true;
      stopHeroTrailer();
    };
  }, [movieId, movie.t, movieType, movie.y, stopHeroTrailer]);

  // 自动解析 Hero 预告片（IMDb GraphQL 优先，失败再尝试 CMS MP4/HLS 预告兜底）
  const trailerKey = details?.trailer?.key || details?.imdbID || '';
  useEffect(() => {
    let cancelled = false;

    const loadTrailer = async () => {
      if (trailerKey && /^tt\d+$/.test(trailerKey)) {
        try {
          const res = await fetch(`/api/silicon/trailer?id=${encodeURIComponent(trailerKey)}`);
          if (res.ok) {
            const data = (await res.json()) as {
              found?: boolean;
              trailer?: { streamUrl?: string; mimeType?: string };
            };
            if (!cancelled && data.found && data.trailer?.streamUrl) {
              setHeroTrailerUrl(data.trailer.streamUrl);
              setTrailerFailed(false);
              return;
            }
          }
        } catch {
          /* 继续尝试 CMS 预告兜底 */
        }
      }

      if (!cancelled && siliconHits.length > 0) {
        const cmsTrailer = findCmsTrailerUrl(siliconHits);
        if (cmsTrailer) {
          setHeroTrailerUrl(cmsTrailer);
          setTrailerFailed(false);
        }
      }
    };

    void loadTrailer();
    return () => {
      cancelled = true;
    };
  }, [trailerKey, siliconHits]);

  // 挂载并自动循环播放预告片（支持原生 MP4/HLS + 非 Safari 动态引入 hls.js；省流/减少动态效果下等待手动点播）
  const startHeroTrailerPlayback = useCallback(async () => {
    const vid = heroVideoRef.current;
    if (!vid || !heroTrailerUrl) return;
    setTrailerLoading(true);
    setTrailerFailed(false);

    destroyHeroHls();
    const needsHlsJs =
      isHlsUrl(heroTrailerUrl) &&
      !vid.canPlayType('application/vnd.apple.mpegurl');

    try {
      if (needsHlsJs) {
        const { default: Hls } = await import('hls.js');
        if (Hls.isSupported()) {
          const hls = new Hls({ enableWorker: true, lowLatencyMode: false });
          heroHlsRef.current = hls;
          hls.loadSource(heroTrailerUrl);
          hls.attachMedia(vid);
          hls.on(Hls.Events.ERROR, (_evt, errData) => {
            if (errData.fatal) {
              setTrailerLoading(false);
              setTrailerFailed(true);
              setTrailerPlaying(false);
              setTrailerPaused(true);
              destroyHeroHls();
            }
          });
        } else {
          vid.src = heroTrailerUrl;
        }
      } else if (vid.getAttribute('src') !== heroTrailerUrl) {
        vid.src = heroTrailerUrl;
      }

      vid.loop = true;
      vid.muted = trailerMuted;
      await vid.play();
      setTrailerPaused(false);
    } catch {
      // 自动播放被拦截或加载失败时保留静态海报与手动播放按钮
      setTrailerLoading(false);
      setTrailerPlaying(false);
      setTrailerPaused(true);
    }
  }, [heroTrailerUrl, trailerMuted, destroyHeroHls]);

  useEffect(() => {
    if (!heroTrailerUrl || trailerDeferred) return;
    void startHeroTrailerPlayback();
    return () => {
      destroyHeroHls();
    };
  }, [heroTrailerUrl, trailerDeferred, startHeroTrailerPlayback, destroyHeroHls]);

  // Hero 预告片 18 秒起播超时保护（仅停止加载并保留按钮允许手动重试，不永久隐藏）
  useEffect(() => {
    if (!heroTrailerUrl || trailerDeferred || trailerPlaying || trailerPaused || trailerFailed) return;
    const timer = window.setTimeout(() => {
      if (!trailerPlaying) {
        setTrailerLoading(false);
        setTrailerFailed(true);
        setTrailerPaused(true);
        destroyHeroHls();
        heroVideoRef.current?.pause();
      }
    }, 18_000);
    return () => window.clearTimeout(timer);
  }, [heroTrailerUrl, trailerDeferred, trailerPlaying, trailerPaused, trailerFailed, destroyHeroHls]);

  // 可见期间每 30 秒刷新「预计几点看完」，切后台/退出页面时清理定时器
  useEffect(() => {
    let timer: number | null = null;
    const stop = () => {
      if (timer !== null) {
        window.clearInterval(timer);
        timer = null;
      }
    };
    const start = () => {
      stop();
      setEtaNowMs(Date.now());
      timer = window.setInterval(() => setEtaNowMs(Date.now()), 30_000);
    };
    const onVisibility = () => {
      if (document.hidden) stop();
      else start();
    };
    if (!document.hidden) start();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      stop();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  // 读取 IndexedDB 中当前影片的观看进度（供续播判断与「剩余 <= 15 分钟」文案使用）
  useEffect(() => {
    let cancelled = false;
    const normTitle = normalizeTitleForMatch(movie.t);
    void db.history
      .orderBy('timestamp')
      .reverse()
      .toArray()
      .then((list) => {
        if (cancelled) return;
        const matched = list.find((h) => normalizeTitleForMatch(h.title) === normTitle) ?? null;
        setSavedHistory(matched);
      })
      .catch(() => {
        if (!cancelled) setSavedHistory(null);
      });
    return () => {
      cancelled = true;
    };
  }, [movie.t, movieId]);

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

  // 海报主色调自适应取色
  useEffect(() => {
    const sampleSource = details?.heroPosterProxy || details?.posterProxy || bannerUrl;
    if (!sampleSource) return;
    let cancelled = false;
    void extractPosterPaint(sampleSource).then((paint) => {
      if (!cancelled) setHeroPaint(paint);
    });
    return () => {
      cancelled = true;
    };
  }, [details?.heroPosterProxy, details?.posterProxy, bannerUrl]);

  const matchTarget = useMemo<MatchTarget>(
    () => ({
      title: details?.title || movie.t,
      originalName: details?.originalName,
      otherNames: details?.otherNames,
      mediaType: details?.type || (movieType && /剧|综艺|番|动漫/i.test(movieType) ? 'tv' : 'movie'),
      isVariety: details?.isVariety,
      genres: details?.genres,
      year: details?.year || movie.y || undefined,
      runtimeMinutes: details?.runtime,
      castNames: details?.cast?.map((c) => c.name),
      crewNames: details?.crew?.map((c) => c.name),
      totalEpisodeCount: details?.totalEpisodeCount,
    }),
    [details, movie.t, movieType, movie.y]
  );

  const activeSeasonForScoring = details?.seasons?.[selectedSeasonIdx] ?? details?.seasons?.[0] ?? null;
  const activeSeasonNumber = activeSeasonForScoring?.seasonNumber ?? 1;
  const activeSeasonAirYear = activeSeasonForScoring?.airDate ? Number(activeSeasonForScoring.airDate.slice(0, 4)) || 0 : 0;
  const airedEpisodeCount = useMemo(() => {
    if (seasonEpisodes.length === 0) return 0;
    return seasonEpisodes.filter((ep) => !isAirDateUnaired(ep.airDate)).length;
  }, [seasonEpisodes]);

  // 合并 Silicon 深度源与现有搜索结果并统一打分排序（切季时自动按季号重评）
  const scoredHits = useMemo<ScoredHit[]>(() => {
    const merged = new Map<string, ScoredHit>();

    const upsert = (
      key: string,
      hit: SearchResultItem,
      candidateExtra: Partial<{
        subTitle: string;
        actor: string;
        director: string;
        durationMinutes: number;
        episodeCount: number;
        hasDirectRoute: boolean;
        emaLatencyMs: number;
      }>,
      probeUrl?: string,
      episodes?: { name: string; url: string }[],
      routes?: CleanedPlayRoute[]
    ) => {
      const probe = probeMap[key];
      const hasDirectRoute = candidateExtra.hasDirectRoute !== false;
      const assessment = assessSourceMatch(
        matchTarget,
        {
          sourceKey: hit.sourceKey,
          sourceName: hit.sourceName,
          vodId: hit.vodId,
          title: hit.name,
          subTitle: candidateExtra.subTitle,
          typeName: hit.typeName,
          year: hit.year,
          remarks: hit.remarks,
          actor: candidateExtra.actor,
          director: candidateExtra.director,
          durationMinutes: candidateExtra.durationMinutes,
          episodeCount: candidateExtra.episodeCount,
          hasDirectRoute,
          emaLatencyMs: candidateExtra.emaLatencyMs,
          failed: probe ? !probe.ok : false,
        },
        activeSeasonNumber,
        activeSeasonForScoring?.episodeCount ?? 0,
        0,
        activeSeasonAirYear,
        activeSeasonForScoring?.name ?? '',
        airedEpisodeCount
      );

      if (assessment.tier === 'reject') return;

      const sortScore = scoreCandidateForSort(assessment, {
        sourceKey: hit.sourceKey,
        sourceName: hit.sourceName,
        vodId: hit.vodId,
        title: hit.name,
        remarks: hit.remarks,
        hasDirectRoute,
        emaLatencyMs: candidateExtra.emaLatencyMs,
        failed: probe ? !probe.ok : false,
      });

      const prev = merged.get(key);
      if (!prev || sortScore > prev.sortScore) {
        merged.set(key, {
          key,
          hit,
          assessment,
          hasDirectRoute,
          probeUrl,
          episodes,
          routes,
          probe,
          sortScore,
        });
      }
    };

    for (const s of siliconHits) {
      const key = `${s.sourceKey}::${s.vodId}`;
      const episodes = s.routes[0]?.episodes;
      const probeUrl = episodes?.[0]?.url;
      upsert(
        key,
        {
          sourceKey: s.sourceKey,
          sourceName: s.sourceName,
          vodId: s.vodId,
          name: s.title,
          pic: s.poster || undefined,
          typeName: s.typeName || undefined,
          year: s.year || undefined,
          area: s.area || undefined,
          remarks: s.remarks || undefined,
          sourceUrl: s.sourceUrl,
        },
        {
          subTitle: s.subTitle,
          actor: s.actor,
          director: s.director,
          durationMinutes: s.durationMinutes,
          episodeCount: s.episodeCount,
          hasDirectRoute: s.hasDirectRoute,
          emaLatencyMs: s.emaLatencyMs,
        },
        probeUrl,
        episodes,
        s.routes
      );
    }

    for (const h of hits) {
      const key = `${h.sourceKey}::${h.vodId}`;
      if (merged.has(key)) continue;
      upsert(key, h, { hasDirectRoute: true });
    }

    const list = Array.from(merged.values());
    const validProbed = list.filter((x) => x.probe?.ok && x.assessment.score >= 50);
    const maxValidMatch = validProbed.reduce((m, x) => Math.max(m, x.assessment.score), 0);

    return list.sort((a, b) => {
      const aInTopTier = a.probe?.ok && a.assessment.score >= 50 && a.assessment.score >= maxValidMatch - 10;
      const bInTopTier = b.probe?.ok && b.assessment.score >= 50 && b.assessment.score >= maxValidMatch - 10;
      if (aInTopTier && bInTopTier) {
        return (b.probe?.qualitySpeedScore || 0) - (a.probe?.qualitySpeedScore || 0);
      }
      if (aInTopTier !== bInTopTier) return aInTopTier ? -1 : 1;
      return b.sortScore - a.sortScore;
    });
  }, [
    activeSeasonAirYear,
    activeSeasonForScoring?.episodeCount,
    activeSeasonForScoring?.name,
    activeSeasonNumber,
    airedEpisodeCount,
    hits,
    matchTarget,
    probeMap,
    siliconHits,
  ]);

  // 对 Top 6 带直链的候选并行实时探活
  const probedKeysRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    probedKeysRef.current.clear();
  }, [movieId]);

  useEffect(() => {
    const expectedMinutes = matchTarget.runtimeMinutes || 0;
    const targets = scoredHits
      .filter((item) => item.probeUrl && item.assessment.score >= 50 && !probedKeysRef.current.has(item.key))
      .slice(0, 6);

    if (targets.length === 0) return;

    let cancelled = false;
    for (const item of targets) {
      probedKeysRef.current.add(item.key);
      const url = `/api/silicon/probe?url=${encodeURIComponent(item.probeUrl as string)}&expectedMinutes=${expectedMinutes}`;
      void fetch(url)
        .then((res) => (res.ok ? (res.json() as Promise<SiliconProbeResult>) : null))
        .then((result) => {
          if (cancelled || !result) return;
          setProbeMap((prev) => ({ ...prev, [item.key]: result }));
        })
        .catch(() => {
          if (cancelled) return;
          setProbeMap((prev) => ({
            ...prev,
            [item.key]: {
              ok: false,
              latencyMs: 0,
              resolutionHeight: 0,
              durationSeconds: 0,
              suspiciousShort: false,
              isM3u8: true,
              qualitySpeedScore: 0,
              error: '探活失败',
            },
          }));
        });
    }

    return () => {
      cancelled = true;
    };
  }, [matchTarget.runtimeMinutes, scoredHits]);

  const rating = details?.rating || movie.r || 0;
  const voteCount = details?.voteCount || 0;
  const releaseDate = details?.releaseDate || movie.d || (movie.y ? String(movie.y) : '');
  const runtimeText = formatRuntime(details?.runtime || 0);
  const overview = details?.overview || movie.w || '';
  const cast = details?.cast || [];
  const crew = details?.crew || [];
  const stills = details?.stills || [];
  const studios = details?.studios || [];
  const seasons = details?.seasons || [];
  const activeSeason = seasons[selectedSeasonIdx] ?? seasons[0];

  // 灯箱键盘支持（← / → / Esc）
  useEffect(() => {
    if (lightboxIndex === null || stills.length === 0) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setLightboxIndex(null);
      } else if (e.key === 'ArrowLeft') {
        setLightboxIndex((prev) => (prev === null ? null : (prev - 1 + stills.length) % stills.length));
      } else if (e.key === 'ArrowRight') {
        setLightboxIndex((prev) => (prev === null ? null : (prev + 1) % stills.length));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [lightboxIndex, stills.length]);

  const highMatchHits = scoredHits.filter((s) => s.assessment.score >= 50);
  const lowMatchHits = scoredHits.filter((s) => s.assessment.score < 50);
  const displayedHits =
    highMatchHits.length > 0 && !showLowMatchSources ? highMatchHits : scoredHits;
  const bestHit = scoredHits.find((s) => s.probe?.ok && s.assessment.score >= 50) ?? highMatchHits[0] ?? scoredHits[0] ?? null;
  const activeHit = (selectedSourceKey && scoredHits.find((s) => s.key === selectedSourceKey)) || bestHit;

  // 拉取当前季的 TMDB 选集缩略图与简介
  useEffect(() => {
    if (!details || details.type !== 'tv' || !/^\d+$/.test(String(details.id))) {
      setSeasonEpisodes([]);
      return;
    }
    const seasonNum = activeSeason?.seasonNumber ?? 1;
    const cacheKey = `${details.id}::${seasonNum}`;
    const cached = seasonCacheRef.current.get(cacheKey);
    if (cached) {
      setSeasonEpisodes(cached);
      setSeasonLoading(false);
      return;
    }

    let cancelled = false;
    setSeasonLoading(true);
    setSeasonEpisodes([]);
    fetch(`/api/silicon/season?id=${encodeURIComponent(String(details.id))}&season=${seasonNum}`)
      .then((res) => (res.ok ? (res.json() as Promise<SiliconSeasonPayload>) : null))
      .then((payload) => {
        if (cancelled) return;
        const eps = Array.isArray(payload?.episodes) ? payload.episodes : [];
        seasonCacheRef.current.set(cacheKey, eps);
        setSeasonEpisodes(eps);
      })
      .catch(() => {
        if (!cancelled) setSeasonEpisodes([]);
      })
      .finally(() => {
        if (!cancelled) setSeasonLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [activeSeason?.seasonNumber, details]);

  // 切换片源小胶囊弹窗外部点击关闭
  useEffect(() => {
    if (!sourcePickerOpen) return;
    const onDown = (e: MouseEvent) => {
      if (sourcePickerRef.current && !sourcePickerRef.current.contains(e.target as Node)) {
        setSourcePickerOpen(false);
      }
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [sourcePickerOpen]);

  // 切季时重评现有片源池；若最高分 < 65 则补搜目标季关键词
  const handleSwitchSeason = (idx: number) => {
    if (idx === selectedSeasonIdx) return;
    setSelectedSeasonIdx(idx);
    setSelectedSourceKey(null);
    setSourcePickerOpen(false);

    const nextSeason = seasons[idx];
    if (!nextSeason) return;

    const seasonNum = nextSeason.seasonNumber;
    const seasonYear = nextSeason.airDate ? Number(nextSeason.airDate.slice(0, 4)) || 0 : 0;
    const topInPool = siliconHits.reduce((max, h) => {
      const a = assessSourceMatch(
        matchTarget,
        {
          sourceKey: h.sourceKey,
          sourceName: h.sourceName,
          vodId: h.vodId,
          title: h.title,
          subTitle: h.subTitle,
          typeName: h.typeName,
          year: h.year,
          remarks: h.remarks,
          actor: h.actor,
          director: h.director,
          durationMinutes: h.durationMinutes,
          episodeCount: h.episodeCount,
          hasDirectRoute: h.hasDirectRoute,
        },
        seasonNum,
        nextSeason.episodeCount,
        0,
        seasonYear,
        nextSeason.name,
        0
      );
      return Math.max(max, h.hasDirectRoute ? a.score : 0);
    }, 0);

    if (topInPool < 65) {
      const seq = matchSeqRef.current;
      const baseTitle = (details?.title || movie.t).trim();
      const queries = new Set<string>();
      if (seasonNum >= 2) {
        queries.add(`${baseTitle} 第${seasonNum}季`);
        if (SEASON_CN_NUMS[seasonNum]) queries.add(`${baseTitle} 第${SEASON_CN_NUMS[seasonNum]}季`);
      }
      if (seasonYear > 0) queries.add(`${baseTitle}${seasonYear}`);
      if (queries.size === 0) queries.add(baseTitle);

      void Promise.allSettled(Array.from(queries).map((q) => fetchSiliconRawHits(q))).then((results) => {
        if (seq !== matchSeqRef.current) return;
        const incoming: SiliconSourceHit[] = [];
        for (const r of results) {
          if (r.status === 'fulfilled' && r.value.length > 0) incoming.push(...r.value);
        }
        if (incoming.length === 0) return;
        setSiliconHits((prev) => {
          const byKey = new Map<string, SiliconSourceHit>();
          for (const h of prev) byKey.set(`${h.sourceKey}::${h.vodId}`, h);
          for (const h of incoming) byKey.set(`${h.sourceKey}::${h.vodId}`, h);
          return Array.from(byKey.values());
        });
      });
    }
  };

  const toggleTrailerMute = () => {
    const vid = heroVideoRef.current;
    if (!vid) return;
    const next = !trailerMuted;
    vid.muted = next;
    setTrailerMuted(next);
  };

  const toggleTrailerPlayPause = () => {
    const vid = heroVideoRef.current;
    if (!vid || !heroTrailerUrl) return;
    if (trailerDeferred || trailerFailed || (!vid.getAttribute('src') && !heroHlsRef.current)) {
      setTrailerDeferred(false);
      setTrailerFailed(false);
      void startHeroTrailerPlayback();
      return;
    }
    if (vid.paused) {
      void vid.play().then(() => {
        setTrailerPaused(false);
      }).catch(() => {
        setTrailerPaused(true);
      });
    } else {
      vid.pause();
      setTrailerPaused(true);
    }
  };

  const isSearching = hitsLoading || matchingPhase === 'p1' || matchingPhase === 'p2';
  const overviewIsLong = overview.length > 140;

  const copyShareUrl = () => {
    if (typeof window === 'undefined') return;
    const fullUrl = `${window.location.origin}${shareHref}`;
    void navigator.clipboard?.writeText(fullUrl).then(() => {
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 1800);
    });
  };

  // 分离正片与特辑（先导/花絮/加更/纯享）
  const { quickEpisodes, specialEpisodes } = useMemo(() => {
    const eps = activeHit?.episodes || [];
    const regular: Array<{ name: string; url: string; originalIndex: number }> = [];
    const specials: Array<{ name: string; url: string; originalIndex: number }> = [];

    eps.forEach((ep, idx) => {
      if (isSpecialEpisodeName(ep.name)) {
        specials.push({ ...ep, originalIndex: idx });
      } else {
        regular.push({ ...ep, originalIndex: idx });
      }
    });

    const baseList =
      regular.length > 0
        ? regular.slice(0, 120)
        : eps.map((ep, idx) => ({ ...ep, originalIndex: idx })).slice(0, 120);

    return {
      quickEpisodes: episodeSortOrder === 'desc' ? [...baseList].reverse() : baseList,
      specialEpisodes: specials.slice(0, 30),
    };
  }, [activeHit?.episodes, episodeSortOrder]);

  const orderedSeasonEpisodes = useMemo(() => {
    if (seasonEpisodes.length === 0) return [];
    return episodeSortOrder === 'desc' ? [...seasonEpisodes].reverse() : seasonEpisodes;
  }, [episodeSortOrder, seasonEpisodes]);

  // 点击选集三级自动回退：当前源当前线路 → 当前源其他线路 → 其他 >=50 分未失效源
  const handleQuickEpisodeClick = (epIdx: number, epNumber?: number, airDate?: string) => {
    if (isAirDateUnaired(airDate)) return;
    if (!activeHit) return;

    const targetAir = airDate || activeSeason?.airDate;

    // 1. 当前源当前线路
    const primaryEps = activeHit.episodes || [];
    if (epNumber && primaryEps.length > 0) {
      const idx = findEpisodeIndexInRoute(primaryEps, epNumber, targetAir);
      if (idx >= 0) {
        triggerPlay(activeHit.hit, { index: idx, episodeUrl: primaryEps[idx]?.url });
        return;
      }
    }

    // 2. 当前源的其他线路
    if (epNumber && activeHit.routes && activeHit.routes.length > 1) {
      for (let i = 1; i < activeHit.routes.length; i += 1) {
        const routeEps = activeHit.routes[i]?.episodes || [];
        const idx = findEpisodeIndexInRoute(routeEps, epNumber, targetAir);
        if (idx >= 0) {
          triggerPlay(activeHit.hit, { index: idx, episodeUrl: routeEps[idx]?.url });
          return;
        }
      }
    }

    // 3. 其他 >= 50 分未失效片源自动跨源回退
    if (epNumber) {
      for (const candidate of scoredHits) {
        if (candidate.key === activeHit.key) continue;
        if (candidate.assessment.score < 50) continue;
        if (candidate.probe && !candidate.probe.ok) continue;
        const routes = candidate.routes && candidate.routes.length > 0
          ? candidate.routes
          : candidate.episodes
            ? [{ episodes: candidate.episodes }]
            : [];
        for (const r of routes) {
          const idx = findEpisodeIndexInRoute(r.episodes, epNumber, targetAir);
          if (idx >= 0) {
            setSelectedSourceKey(candidate.key);
            triggerPlay(candidate.hit, { index: idx, episodeUrl: r.episodes[idx]?.url });
            return;
          }
        }
      }
    }

    // 兜底直接按序号播放当前源
    const fallbackEp = primaryEps[epIdx];
    triggerPlay(activeHit.hit, { index: epIdx, episodeUrl: fallbackEp?.url });
  };

  const scrollEpisodeRail = (dir: -1 | 1) => {
    const el = episodeRailRef.current;
    if (!el) return;
    el.scrollBy({ left: dir * Math.max(320, el.clientWidth * 0.78), behavior: 'smooth' });
  };

  const renderSourcePill = (compact = true) => {
    if (scoredHits.length === 0 && !isSearching) return null;
    const activeRes = resolutionLabel(activeHit?.probe?.resolutionHeight);
    return (
      <div ref={sourcePickerRef} className="relative">
        <button
          type="button"
          onClick={() => setSourcePickerOpen((v) => !v)}
          className={`inline-flex items-center gap-1.5 rounded-full border border-white/14 bg-white/[0.06] text-white/85 transition hover:border-white/28 hover:bg-white/[0.11] ${
            compact ? 'px-2.5 py-1 text-[11px]' : 'px-3.5 py-2 text-xs'
          }`}
        >
          <svg className="h-3.5 w-3.5 shrink-0 text-[#E8A856]" fill="none" stroke="currentColor" strokeWidth="1.8" viewBox="0 0 24 24" aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" d="M4 7h16M4 12h16M4 17h10" />
          </svg>
          <span className="max-w-[104px] truncate font-medium">
            {activeHit ? activeHit.hit.sourceName : '搜索中…'}
          </span>
          {activeRes && <span className="font-mono text-[10px] text-[#6fcf97]">{activeRes}</span>}
          <span className="font-mono text-[10px] text-white/40">{scoredHits.length}</span>
          <svg
            className={`h-3 w-3 shrink-0 text-white/45 transition ${sourcePickerOpen ? 'rotate-180' : ''}`}
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            viewBox="0 0 24 24"
            aria-hidden="true"
          >
            <path strokeLinecap="round" strokeLinejoin="round" d="M6 9l6 6 6-6" />
          </svg>
        </button>

        {sourcePickerOpen && (
          <div className="absolute right-0 top-full z-40 mt-2 w-[300px] max-w-[82vw] overflow-hidden rounded-2xl border border-white/14 bg-[#12141a]/96 p-2 shadow-2xl backdrop-blur-xl">
            <div className="flex items-center justify-between px-2.5 pb-1.5 pt-1">
              <span className="text-[11px] font-medium text-white/70">切换播放源</span>
              <span className="font-mono text-[10px] text-white/40">
                {isSearching
                  ? matchingPhase === 'p2'
                    ? '补搜中…'
                    : '探活中…'
                  : `${displayedHits.length} 条可用`}
              </span>
            </div>
            <div className="max-h-[280px] space-y-1 overflow-y-auto pr-0.5">
              {displayedHits.map((item) => {
                const { hit, assessment, probe } = item;
                const resTag = resolutionLabel(probe?.resolutionHeight);
                const isSelected = activeHit?.key === item.key;
                const probeFailed = probe && !probe.ok;
                const tierClass =
                  assessment.tier === 'high'
                    ? 'border-[#6fcf97]/25 bg-[#6fcf97]/10 text-[#6fcf97]'
                    : assessment.tier === 'medium'
                      ? 'border-[#ffd27a]/25 bg-[#ffd27a]/10 text-[#ffd27a]'
                      : 'border-white/15 bg-white/[0.05] text-white/55';
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => {
                      setSelectedSourceKey(item.key);
                      setSourcePickerOpen(false);
                    }}
                    className={`flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left text-xs transition ${
                      isSelected ? 'bg-[#E8A856]/16 text-[#f3efe6]' : 'text-white/80 hover:bg-white/[0.08]'
                    } ${probeFailed ? 'opacity-50' : ''}`}
                  >
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1.5">
                        <span className="truncate font-medium">{hit.sourceName}</span>
                        <span className={`shrink-0 rounded border px-1 py-0.5 font-mono text-[9px] leading-none ${tierClass}`}>
                          {assessment.score}
                        </span>
                        {assessment.seasonMismatch && (
                          <span className="shrink-0 rounded border border-[#fa5252]/30 bg-[#fa5252]/10 px-1 py-0.5 text-[9px] leading-none text-[#fa8a8a]">
                            季号不符
                          </span>
                        )}
                        {!assessment.seasonMismatch && assessment.yearMismatch && (
                          <span className="shrink-0 rounded border border-[#ffd27a]/30 bg-[#ffd27a]/10 px-1 py-0.5 text-[9px] leading-none text-[#ffd27a]">
                            年份不符
                          </span>
                        )}
                      </span>
                      <span className="mt-0.5 flex flex-wrap items-center gap-1 text-[10px] text-white/45">
                        <span className="max-w-[140px] truncate">{hit.name}</span>
                        {probe?.ok && (
                          <span className="font-mono text-[#6fcf97]">
                            · {resTag ? `${resTag} ` : ''}{probe.latencyMs}ms
                          </span>
                        )}
                        {probeFailed && (
                          <span className="font-mono text-[#fa5252]">· {probe.error || '不可用'}</span>
                        )}
                      </span>
                    </span>
                    {isSelected && (
                      <svg className="h-3.5 w-3.5 shrink-0 text-[#E8A856]" fill="none" stroke="currentColor" strokeWidth="2.2" viewBox="0 0 24 24" aria-hidden="true">
                        <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                      </svg>
                    )}
                  </button>
                );
              })}
            </div>
            {highMatchHits.length > 0 && lowMatchHits.length > 0 && (
              <button
                type="button"
                onClick={() => setShowLowMatchSources((v) => !v)}
                className="mt-1.5 w-full rounded-xl border border-white/10 bg-white/[0.03] py-1.5 text-[11px] text-white/55 transition hover:bg-white/[0.07] hover:text-white/80"
              >
                {showLowMatchSources ? '收起低匹配候选' : `展开另外 ${lowMatchHits.length} 条低匹配候选`}
              </button>
            )}
          </div>
        )}
      </div>
    );
  };

  const showHeroVideo = Boolean(heroTrailerUrl);
  const posterFaded = showHeroVideo && trailerPlaying && !trailerFailed;
  const activeLightbox = lightboxIndex !== null ? stills[lightboxIndex] ?? null : null;

  const isSeriesLike =
    seasons.length > 0 || details?.type === 'tv' || /剧|综艺|番|动漫/i.test(movieType);

  const episodeProgressText = useMemo(() => {
    if (!isSeriesLike) return '';
    const isEnded = Boolean(details?.status && /ended|canceled|完结|已完/i.test(details.status));
    if (seasonEpisodes.length > 0) {
      const aired = seasonEpisodes.filter((ep) => !isAirDateUnaired(ep.airDate));
      const nextUnaired = seasonEpisodes.find((ep) => isAirDateUnaired(ep.airDate));
      const latestNum = aired.length > 0 ? aired[aired.length - 1].number : 0;
      const parts: string[] = [];
      if (aired.length > 0) {
        parts.push(`已出 ${aired.length} 集`);
        parts.push(`更新到第 ${latestNum} 集`);
      }
      if (nextUnaired?.airDate) {
        parts.push(`下一集 ${formatMonthDay(nextUnaired.airDate)} 更新`);
      } else if (isEnded && aired.length > 0) {
        parts.push('已完结');
      }
      return parts.join(' · ');
    }
    if (quickEpisodes.length > 0) {
      return isEnded
        ? `已出 ${quickEpisodes.length} 集 · 更新到第 ${quickEpisodes.length} 集 · 已完结`
        : `已出 ${quickEpisodes.length} 集 · 更新到第 ${quickEpisodes.length} 集`;
    }
    return '';
  }, [isSeriesLike, details?.status, seasonEpisodes, quickEpisodes.length]);

  const primaryPlayTarget = useMemo(() => {
    const eps = activeHit?.episodes || [];
    const savedPosSec =
      savedHistory && savedHistory.playbackPosition > 5 ? savedHistory.playbackPosition : 0;
    const isContinue = Boolean(savedPosSec > 0 && (!isSeriesLike || eps.length === 0 || savedHistory!.episodeIndex < eps.length));
    const targetEpisodeIndex = isContinue ? Math.max(0, Math.min(savedHistory!.episodeIndex || 0, Math.max(0, eps.length - 1))) : 0;
    const targetEpisode = eps[targetEpisodeIndex];

    const airedSeasonEps = seasonEpisodes.filter((ep) => !isAirDateUnaired(ep.airDate));
    const hasUnairedNext = seasonEpisodes.some((ep) => isAirDateUnaired(ep.airDate));
    const isLastEpisode = !isSeriesLike
      ? true
      : airedSeasonEps.length > 0
        ? !hasUnairedNext && targetEpisodeIndex >= airedSeasonEps.length - 1
        : eps.length > 0
          ? !hasUnairedNext && targetEpisodeIndex >= eps.length - 1
          : true;

    // 优先取记录中的真实片源 duration（秒），否则回退到 TMDB 单集/影片时长（分钟）
    const metaMinutes = isSeriesLike
      ? (seasonEpisodes[targetEpisodeIndex]?.runtime ||
          airedSeasonEps[0]?.runtime ||
          seasonEpisodes[0]?.runtime ||
          details?.runtime ||
          0)
      : (details?.runtime || 0);
    const totalMs =
      savedHistory && savedHistory.duration > 60
        ? Math.round(savedHistory.duration * 1000)
        : metaMinutes > 0
          ? Math.round(metaMinutes * 60_000)
          : 0;
    const positionMs = isContinue ? Math.round(savedPosSec * 1000) : 0;

    return {
      isContinue,
      isTv: isSeriesLike,
      isLastEpisode,
      totalMs,
      positionMs,
      episodeIndex: targetEpisodeIndex,
      episodeUrl: targetEpisode?.url,
    };
  }, [activeHit?.episodes, details?.runtime, isSeriesLike, savedHistory, seasonEpisodes]);

  const finishEtaCopy = useMemo(
    () =>
      formatFinishEtaCopy(
        {
          isContinue: primaryPlayTarget.isContinue,
          isTv: primaryPlayTarget.isTv,
          isLastEpisode: primaryPlayTarget.isLastEpisode,
          totalMs: primaryPlayTarget.totalMs,
          positionMs: primaryPlayTarget.positionMs,
        },
        etaNowMs
      ),
    [primaryPlayTarget, etaNowMs]
  );

  const playNow = useCallback(() => {
    if (!activeHit) return;
    if (primaryPlayTarget.isContinue && primaryPlayTarget.episodeUrl) {
      triggerPlay(activeHit.hit, {
        index: primaryPlayTarget.episodeIndex,
        episodeUrl: primaryPlayTarget.episodeUrl,
      });
      return;
    }
    triggerPlay(activeHit.hit);
  }, [activeHit, primaryPlayTarget, triggerPlay]);

  return (
    <div
      className={
        isPage
          ? 'min-h-screen w-full pb-16'
          : 'fixed inset-0 z-50 overflow-y-auto bg-black/80 backdrop-blur-md lg:flex lg:items-center lg:justify-center lg:p-6'
      }
      style={isPage ? { backgroundColor: heroPaint.color } : undefined}
      onClick={isPage ? undefined : onClose}
    >
      <div
        className={
          isPage
            ? 'mx-auto min-h-screen w-full max-w-6xl overflow-hidden'
            : 'mx-auto min-h-screen w-full max-w-5xl overflow-hidden pb-12 lg:min-h-0 lg:max-h-[90vh] lg:overflow-y-auto lg:rounded-3xl lg:border lg:border-white/12 lg:pb-8'
        }
        style={{ backgroundColor: heroPaint.color }}
        onClick={isPage ? undefined : (e) => e.stopPropagation()}
      >
        {/* 顶部 16:9 沉浸式头图 + Hero 静音自动播放预告片 + 自适应主色渐变 */}
        <div
          ref={heroBoxRef}
          className={`relative flex w-full items-end overflow-hidden bg-[#101217] p-5 lg:p-8 ${
            isPage ? 'aspect-[16/9] max-h-[480px]' : 'aspect-[16/9] max-h-[400px]'
          }`}
        >
          {/* 后台自动静音循环播放的 Hero 预告片 */}
          {showHeroVideo && (
            <video
              ref={heroVideoRef}
              loop
              muted={trailerMuted}
              playsInline
              preload={trailerDeferred ? 'none' : 'auto'}
              onCanPlay={() => setTrailerLoading(false)}
              onWaiting={() => setTrailerLoading(true)}
              onPlaying={() => {
                setTrailerLoading(false);
                setTrailerFailed(false);
                setTrailerPlaying(true);
                setTrailerPaused(false);
              }}
              onPause={() => {
                setTrailerLoading(false);
                setTrailerPaused(true);
              }}
              onError={() => {
                setTrailerLoading(false);
                setTrailerPlaying(false);
                setTrailerPaused(true);
                setTrailerFailed(true);
              }}
              className="pointer-events-none absolute inset-0 h-full w-full scale-[1.08] object-cover object-center"
            />
          )}

          {/* 静态 Hero 海报（预告片出画后 280ms 平滑淡出） */}
          {bannerUrl ? (
            <CinemaImg
              src={bannerUrl}
              alt={movie.t}
              loading="eager"
              decoding="async"
              onAllFailed={() => setBackdropFailed(true)}
              className={`pointer-events-none absolute inset-0 h-full w-full object-cover object-center transition-opacity duration-300 ease-out ${
                posterFaded ? 'opacity-0' : 'opacity-85'
              }`}
            />
          ) : null}

          {/* 自适应海报主色四段渐变遮罩 */}
          <div
            className="pointer-events-none absolute inset-0"
            style={{
              background: `linear-gradient(to bottom, rgba(0,0,0,0.34) 0%, rgba(0,0,0,0) 28%, rgba(${heroPaint.rgb}, 0.56) 66%, ${heroPaint.color} 100%)`,
            }}
          />

          <button
            type="button"
            className={`glass absolute left-4 top-4 z-10 inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-xs text-white/90 backdrop-blur-md transition hover:bg-white/20 ${
              isPage ? '' : 'lg:hidden'
            }`}
            onClick={onClose}
          >
            <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.8" viewBox="0 0 24 24" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 18l-6-6 6-6" />
            </svg>
            <span>返回</span>
          </button>

          {/* 右上角控制组：预告片播放/暂停 + 静音（解析到预告片即显示） + 分享/独立页/关闭 */}
          <div className="absolute right-4 top-4 z-10 flex items-center gap-2">
            {showHeroVideo && (
              <>
                <button
                  type="button"
                  onClick={toggleTrailerPlayPause}
                  aria-label={
                    trailerLoading
                      ? '预告片加载中'
                      : trailerFailed
                        ? '重试播放预告片'
                        : trailerPaused
                          ? '播放预告片'
                          : '暂停预告片'
                  }
                  title={
                    trailerLoading
                      ? '预告片加载中…'
                      : trailerFailed
                        ? '重试预告片'
                        : trailerPaused
                          ? '播放预告片'
                          : '暂停预告片'
                  }
                  className="glass inline-flex h-9 w-9 items-center justify-center rounded-full text-white/90 backdrop-blur-md transition hover:bg-white/20"
                >
                  {trailerLoading ? (
                    <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white/30 border-t-white" />
                  ) : trailerPaused || trailerFailed ? (
                    <svg className="h-4 w-4 fill-current" viewBox="0 0 24 24" aria-hidden="true">
                      <path d="M8 5v14l11-7z" />
                    </svg>
                  ) : (
                    <svg className="h-4 w-4 fill-current" viewBox="0 0 24 24" aria-hidden="true">
                      <rect x="6" y="5" width="4" height="14" rx="1" />
                      <rect x="14" y="5" width="4" height="14" rx="1" />
                    </svg>
                  )}
                </button>
                <button
                  type="button"
                  onClick={toggleTrailerMute}
                  aria-label={trailerMuted ? '取消静音' : '静音'}
                  title={trailerMuted ? '取消静音' : '静音'}
                  className="glass inline-flex h-9 w-9 items-center justify-center rounded-full text-white/90 backdrop-blur-md transition hover:bg-white/20"
                >
                  {trailerMuted ? (
                    <svg className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8" viewBox="0 0 24 24" aria-hidden="true">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M11 5L6 9H2v6h4l5 4V5zM22 9l-6 6M16 9l6 6" />
                    </svg>
                  ) : (
                    <svg className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8" viewBox="0 0 24 24" aria-hidden="true">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M11 5L6 9H2v6h4l5 4V5zM15.5 8.5a5 5 0 010 7M18.8 5.2a9 9 0 010 13.6" />
                    </svg>
                  )}
                </button>
              </>
            )}

            {isPage ? (
              <button
                type="button"
                onClick={copyShareUrl}
                className="glass inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-xs text-white/90 backdrop-blur-md transition hover:bg-white/20"
              >
                <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.8" viewBox="0 0 24 24" aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M10 14a5 5 0 007.07 0l2.83-2.83a5 5 0 00-7.07-7.07L11 5" />
                  <path strokeLinecap="round" strokeLinejoin="round" d="M14 10a5 5 0 00-7.07 0L4.1 12.83a5 5 0 007.07 7.07L13 19" />
                </svg>
                <span>{copiedLink ? '已复制链接' : '分享'}</span>
              </button>
            ) : (
              <>
                <Link
                  href={shareHref}
                  aria-label="在新页面打开"
                  title="打开独立详情页"
                  className="glass inline-flex h-9 w-9 items-center justify-center rounded-full text-white/85 backdrop-blur-md transition hover:bg-white/20"
                >
                  <svg className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8" viewBox="0 0 24 24" aria-hidden="true">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M14 4h6v6M20 4l-9 9M18 14v4a2 2 0 01-2 2H6a2 2 0 01-2-2V8a2 2 0 012-2h4" />
                  </svg>
                </Link>
                <button
                  type="button"
                  aria-label="关闭详情"
                  className="glass inline-flex h-9 w-9 items-center justify-center rounded-full text-white/90 backdrop-blur-md transition hover:bg-white/20"
                  onClick={onClose}
                >
                  <svg className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8" viewBox="0 0 24 24" aria-hidden="true">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M6 6l12 12M18 6L6 18" />
                  </svg>
                </button>
              </>
            )}
          </div>

          <div className="relative z-10 max-w-2xl">
            <TitleLogo
              id={movieId}
              type={movieType}
              title={movie.t}
              initialLogo={details?.logo || movie.logo}
              size="detail"
            />
            {episodeProgressText && (
              <p className="mt-1.5 inline-flex items-center gap-1.5 rounded-full border border-white/14 bg-black/40 px-2.5 py-0.5 font-mono text-[11px] text-[#f3efe6]/88 backdrop-blur-sm">
                <span className="h-1.5 w-1.5 rounded-full bg-[#E8A856]" aria-hidden="true" />
                <span>{episodeProgressText}</span>
              </p>
            )}
            {details?.tagline && (
              <p className="mt-1.5 text-xs italic text-white/75 lg:text-sm">{details.tagline}</p>
            )}
          </div>
        </div>

        {/* 桌面端双栏主体（左栏主内容与选集，右栏纯净作品信息卡） / 移动端单栏 */}
        <div className="grid grid-cols-1 gap-7 p-5 lg:grid-cols-[minmax(0,1fr)_280px] lg:gap-8 lg:p-8">
          <div className="min-w-0 space-y-6">
            {/* 主操作栏 */}
            <div className="flex flex-wrap items-center gap-2.5">
              {activeHit && activeHit.assessment.score >= 50 ? (
                <button
                  type="button"
                  onClick={playNow}
                  className={`inline-flex flex-col items-center justify-center rounded-full bg-[#f3efe6] px-6 text-[#0c0c0e] transition hover:bg-white active:scale-95 ${
                    finishEtaCopy ? 'py-1.5' : 'py-2.5'
                  }`}
                >
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold leading-tight lg:text-sm">
                    <svg className="h-3.5 w-3.5 fill-current" viewBox="0 0 24 24" aria-hidden="true">
                      <path d="M8 5v14l11-7z" />
                    </svg>
                    <span>{primaryPlayTarget.isContinue ? '继续播放' : '立即播放'}</span>
                  </span>
                  {finishEtaCopy && (
                    <span className="mt-0.5 text-[10px] font-normal leading-tight text-[#0c0c0e]/70">
                      {finishEtaCopy}
                    </span>
                  )}
                </button>
              ) : activeHit ? (
                <button
                  type="button"
                  onClick={() => setSourcePickerOpen(true)}
                  className="inline-flex items-center gap-2 rounded-full border border-[#E8A856]/45 bg-[#E8A856]/15 px-5 py-2.5 text-xs font-medium text-[#F5C47A] transition hover:bg-[#E8A856]/25 lg:text-sm"
                >
                  <span>核对片源（{scoredHits.length} 个候选）</span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled
                  className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/[0.06] px-6 py-2.5 text-xs font-medium text-white/45 lg:text-sm"
                >
                  <span>{isSearching ? '正在匹配可用片源…' : '暂无可用片源'}</span>
                </button>
              )}

              {seasons.length === 0 && quickEpisodes.length === 0 && renderSourcePill(false)}

              {activeHit?.probe?.ok && (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-[#6fcf97]/25 bg-[#6fcf97]/10 px-3 py-1.5 font-mono text-[11px] text-[#6fcf97]">
                  <span>{resolutionLabel(activeHit.probe.resolutionHeight) || '直链可用'}</span>
                  <span className="opacity-75">· {activeHit.probe.latencyMs}ms</span>
                </span>
              )}
            </div>

            {/* 多站评分徽标 */}
            <RatingBadgeRow
              ratings={details?.ratings}
              fallbackRating={rating}
              tmdbVotes={voteCount}
            />

            {/* 剧情简介 */}
            <section>
              <h3 className="mb-2 text-xs font-semibold tracking-wide text-white/55">剧情简介</h3>
              <p
                className={`text-sm leading-relaxed text-[#e8e4dc]/90 ${
                  overviewIsLong && !overviewExpanded ? 'line-clamp-4' : ''
                }`}
              >
                {overview || (detailsLoading ? '正在加载影片详情…' : '暂无详细简介。')}
              </p>
              {overviewIsLong && (
                <button
                  type="button"
                  onClick={() => setOverviewExpanded((v) => !v)}
                  className="mt-1.5 text-xs font-medium text-[#E8A856] transition hover:opacity-85"
                >
                  {overviewExpanded ? '收起' : '展开全文'}
                </button>
              )}
            </section>

            {/* 分季与选集（默认 16:9 横滑预览卡，支持切换紧凑网格 + 正序/倒序 + 独立先导/花絮栏） */}
            {(seasons.length > 0 || quickEpisodes.length > 0) && (
              <section>
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <h3 className="text-xs font-semibold tracking-wide text-white/65">剧集选集</h3>
                    {details?.totalEpisodeCount ? (
                      <span className="font-mono text-[10px] text-white/40">
                        共 {details.totalEpisodeCount} 集
                      </span>
                    ) : null}
                  </div>
                  <div className="flex items-center gap-1.5">
                    {renderSourcePill(true)}
                    {orderedSeasonEpisodes.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setEpisodeViewMode((m) => (m === 'cards' ? 'grid' : 'cards'))}
                        className="inline-flex items-center gap-1 rounded-full border border-white/14 bg-white/[0.05] px-2.5 py-1 text-[11px] text-white/75 transition hover:border-white/28 hover:bg-white/[0.1] hover:text-white"
                      >
                        <span>{episodeViewMode === 'cards' ? '全部' : '预览'}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setEpisodeSortOrder((prev) => (prev === 'asc' ? 'desc' : 'asc'))}
                      className="inline-flex items-center gap-1 rounded-full border border-white/14 bg-white/[0.05] px-2.5 py-1 text-[11px] text-white/75 transition hover:border-white/28 hover:bg-white/[0.1] hover:text-white"
                      title={episodeSortOrder === 'asc' ? '切换为倒序' : '切换为正序'}
                    >
                      <svg className="h-3 w-3 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.9" viewBox="0 0 24 24" aria-hidden="true">
                        {episodeSortOrder === 'asc' ? (
                          <path strokeLinecap="round" strokeLinejoin="round" d="M12 5v14m0 0l-4-4m4 4l4-4" />
                        ) : (
                          <path strokeLinecap="round" strokeLinejoin="round" d="M12 19V5m0 0l-4 4m4-4l4 4" />
                        )}
                      </svg>
                      <span>{episodeSortOrder === 'asc' ? '正序' : '倒序'}</span>
                    </button>
                    {orderedSeasonEpisodes.length > 0 && episodeViewMode === 'cards' && (
                      <div className="hidden items-center gap-1 lg:flex">
                        <button
                          type="button"
                          aria-label="向左滚动选集"
                          onClick={() => scrollEpisodeRail(-1)}
                          className="glass flex h-6 w-6 items-center justify-center rounded-full text-white/70 hover:bg-white/15 hover:text-white"
                        >
                          <svg className="h-3 w-3" fill="none" stroke="currentColor" strokeWidth="1.8" viewBox="0 0 24 24" aria-hidden="true">
                            <path strokeLinecap="round" strokeLinejoin="round" d="M15 18l-6-6 6-6" />
                          </svg>
                        </button>
                        <button
                          type="button"
                          aria-label="向右滚动选集"
                          onClick={() => scrollEpisodeRail(1)}
                          className="glass flex h-6 w-6 items-center justify-center rounded-full text-white/70 hover:bg-white/15 hover:text-white"
                        >
                          <svg className="h-3 w-3" fill="none" stroke="currentColor" strokeWidth="1.8" viewBox="0 0 24 24" aria-hidden="true">
                            <path strokeLinecap="round" strokeLinejoin="round" d="M9 18l6-6-6-6" />
                          </svg>
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                {seasons.length > 0 && (
                  <div className="no-scrollbar mb-3 flex gap-2 overflow-x-auto pb-1">
                    {seasons.map((s, idx) => {
                      const active = idx === selectedSeasonIdx;
                      return (
                        <button
                          key={s.seasonNumber}
                          type="button"
                          onClick={() => handleSwitchSeason(idx)}
                          className={`shrink-0 rounded-full border px-3 py-1 text-xs transition ${
                            active
                              ? 'border-[#E8A856]/60 bg-[#E8A856]/15 font-medium text-[#f3efe6]'
                              : 'border-white/12 bg-white/[0.04] text-white/65 hover:bg-white/10'
                          }`}
                        >
                          {s.name || `第 ${s.seasonNumber} 季`}
                        </button>
                      );
                    })}
                  </div>
                )}

                {seasonLoading ? (
                  <div className="no-scrollbar flex gap-3 overflow-x-auto pb-1">
                    {Array.from({ length: 4 }).map((_, i) => (
                      <div key={i} className="w-[224px] flex-shrink-0 space-y-2 sm:w-[248px]">
                        <div className="aspect-[16/9] animate-pulse rounded-xl bg-white/[0.06]" />
                        <div className="h-3 w-2/3 animate-pulse rounded bg-white/[0.05]" />
                        <div className="h-3 w-full animate-pulse rounded bg-white/[0.04]" />
                      </div>
                    ))}
                  </div>
                ) : orderedSeasonEpisodes.length > 0 ? (
                  episodeViewMode === 'cards' ? (
                    <div
                      ref={episodeRailRef}
                      className="no-scrollbar flex gap-3 overflow-x-auto pb-1.5"
                    >
                      {orderedSeasonEpisodes.map((ep) => {
                        const unaired = isAirDateUnaired(ep.airDate);
                        const disabled = unaired || !activeHit;
                        return (
                          <button
                            key={`${activeSeason?.seasonNumber || 1}-${ep.number}`}
                            type="button"
                            disabled={disabled}
                            onClick={() => handleQuickEpisodeClick(ep.number - 1, ep.number, ep.airDate)}
                            className={`group w-[224px] flex-shrink-0 text-left transition sm:w-[248px] ${
                              unaired
                                ? 'cursor-not-allowed opacity-55'
                                : activeHit
                                  ? 'hover:-translate-y-0.5'
                                  : 'opacity-70'
                            }`}
                          >
                            <div className="relative aspect-[16/9] w-full overflow-hidden rounded-xl border border-white/10 bg-white/[0.06] group-hover:border-[#E8A856]/45">
                              {ep.stillProxy || ep.stillDirect ? (
                                <ProxyImg
                                  proxyUrl={ep.stillProxy}
                                  directUrl={ep.stillDirect}
                                  alt={ep.name || `第 ${ep.number} 集`}
                                  className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
                                />
                              ) : bannerUrl ? (
                                <CinemaImg
                                  src={bannerUrl}
                                  alt={`第 ${ep.number} 集`}
                                  loading="lazy"
                                  decoding="async"
                                  className="h-full w-full object-cover opacity-65"
                                />
                              ) : (
                                <div className="flex h-full w-full items-center justify-center font-mono text-xs text-white/35">
                                  E{ep.number}
                                </div>
                              )}
                              <span className="absolute bottom-1.5 left-1.5 rounded-md bg-black/75 px-1.5 py-0.5 font-mono text-[10px] font-medium leading-none text-white/95">
                                第 {ep.number} 集
                              </span>
                              {unaired ? (
                                <span className="absolute bottom-1.5 right-1.5 rounded-md bg-black/80 px-1.5 py-0.5 text-[10px] font-medium leading-none text-[#FFB74D]">
                                  未开播
                                </span>
                              ) : ep.runtime > 0 ? (
                                <span className="absolute bottom-1.5 right-1.5 rounded-md bg-black/75 px-1.5 py-0.5 font-mono text-[10px] leading-none text-white/85">
                                  {ep.runtime}m
                                </span>
                              ) : null}
                            </div>
                            <div className="mt-2 truncate text-xs font-medium text-[#f3efe6]">
                              {ep.name ? `第 ${ep.number} 集 · ${ep.name}` : `第 ${ep.number} 集`}
                            </div>
                            <p className="mt-1 line-clamp-2 text-[11px] leading-snug text-white/55">
                              {ep.overview
                                ? ep.overview
                                : unaired && ep.airDate
                                  ? `预计 ${ep.airDate} 播出`
                                  : ep.airDate || '点击播放本集'}
                            </p>
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="grid grid-cols-4 gap-2 sm:grid-cols-6 lg:grid-cols-8">
                      {orderedSeasonEpisodes.map((ep) => {
                        const unaired = isAirDateUnaired(ep.airDate);
                        const disabled = unaired || !activeHit;
                        return (
                          <button
                            key={`grid-${activeSeason?.seasonNumber || 1}-${ep.number}`}
                            type="button"
                            disabled={disabled}
                            title={ep.name || `第 ${ep.number} 集`}
                            onClick={() => handleQuickEpisodeClick(ep.number - 1, ep.number, ep.airDate)}
                            className={`truncate rounded-lg border px-2 py-2 text-center font-mono text-xs transition ${
                              unaired
                                ? 'cursor-not-allowed border-white/8 bg-white/[0.02] text-white/30'
                                : 'border-white/10 bg-white/[0.05] text-white/85 hover:border-[#E8A856]/60 hover:bg-[#E8A856]/15 hover:text-[#f3efe6]'
                            }`}
                          >
                            {ep.number}
                          </button>
                        );
                      })}
                    </div>
                  )
                ) : quickEpisodes.length > 0 ? (
                  <div className="grid grid-cols-5 gap-1.5 sm:grid-cols-8 lg:grid-cols-10">
                    {quickEpisodes.map((ep, idx) => (
                      <button
                        key={`${ep.originalIndex}-${ep.name}`}
                        type="button"
                        title={ep.name}
                        onClick={() => handleQuickEpisodeClick(ep.originalIndex, idx + 1)}
                        className="truncate rounded-lg border border-white/10 bg-white/[0.04] px-2 py-1.5 text-center font-mono text-[11px] text-white/80 transition hover:border-[#E8A856]/60 hover:bg-[#E8A856]/15 hover:text-[#f3efe6]"
                      >
                        {ep.name.replace(/^第\s*0*(\d+)\s*[集话期].*$/, '$1') || idx + 1}
                      </button>
                    ))}
                  </div>
                ) : (
                  activeSeason && (
                    <div className="flex flex-wrap items-center gap-3 rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-2.5 font-mono text-[11px] text-white/65">
                      <span>{activeSeason.name || `第 ${activeSeason.seasonNumber} 季`}</span>
                      <span>· {activeSeason.episodeCount} 集</span>
                      {activeSeason.airDate && <span>· 首播 {activeSeason.airDate}</span>}
                      {!isSearching && scoredHits.length === 0 && (
                        <span className="text-white/40">
                          · 暂无可用片源{isAdmin ? '（请在设置中检查点播源）' : ''}
                        </span>
                      )}
                    </div>
                  )
                )}

                {/* 独立「先导 / 花絮」栏 */}
                {specialEpisodes.length > 0 && activeHit && (
                  <div className="mt-4">
                    <div className="mb-2 text-[11px] font-medium text-white/50">先导 / 花絮</div>
                    <div className="no-scrollbar flex gap-2 overflow-x-auto pb-1">
                      {specialEpisodes.map((sp) => (
                        <button
                          key={`sp-${sp.originalIndex}-${sp.name}`}
                          type="button"
                          onClick={() =>
                            triggerPlay(activeHit.hit, {
                              index: sp.originalIndex,
                              episodeUrl: sp.url,
                            })
                          }
                          className="shrink-0 rounded-full border border-white/12 bg-white/[0.04] px-3 py-1 text-[11px] text-white/80 transition hover:border-[#E8A856]/50 hover:bg-[#E8A856]/15 hover:text-[#f3efe6]"
                        >
                          {sp.name}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </section>
            )}

            {/* 剧照图集（16:9 横滑 + 高清灯箱） */}
            {stills.length > 0 && (
              <section>
                <div className="mb-2.5 flex items-center justify-between">
                  <h3 className="text-xs font-semibold tracking-wide text-white/55">剧照图集</h3>
                  <span className="font-mono text-[10px] text-white/35">{stills.length} 张</span>
                </div>
                <div className="no-scrollbar flex gap-2.5 overflow-x-auto pb-1">
                  {stills.map((s, idx) => (
                    <button
                      key={`${s.directUrl}-${idx}`}
                      type="button"
                      onClick={() => setLightboxIndex(idx)}
                      className="group aspect-[16/9] w-[220px] flex-shrink-0 overflow-hidden rounded-xl border border-white/10 bg-white/[0.04] transition hover:border-white/30 sm:w-[250px]"
                    >
                      <ProxyImg
                        proxyUrl={s.proxyUrl}
                        directUrl={s.directUrl}
                        alt={`${movie.t} 剧照 ${idx + 1}`}
                        className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
                      />
                    </button>
                  ))}
                </div>
              </section>
            )}

            {/* 演员阵容 */}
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

            {/* 主创团队 */}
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
          </div>

          {/* 右栏：纯净作品信息卡 */}
          <aside className="space-y-6">
            <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4">
              <h3 className="mb-3 text-xs font-semibold tracking-wide text-white/60">作品信息</h3>
              <dl className="space-y-2.5 text-xs">
                {details?.originalName && details.originalName !== movie.t && (
                  <div className="flex justify-between gap-3">
                    <dt className="shrink-0 text-white/40">原名</dt>
                    <dd className="truncate text-right text-white/85">{details.originalName}</dd>
                  </div>
                )}
                {releaseDate && (
                  <div className="flex justify-between gap-3">
                    <dt className="shrink-0 text-white/40">上映</dt>
                    <dd className="font-mono text-right text-white/85">{releaseDate}</dd>
                  </div>
                )}
                {runtimeText && (
                  <div className="flex justify-between gap-3">
                    <dt className="shrink-0 text-white/40">片长</dt>
                    <dd className="font-mono text-right text-white/85">{runtimeText}</dd>
                  </div>
                )}
                {movieType && (
                  <div className="flex justify-between gap-3">
                    <dt className="shrink-0 text-white/40">类别</dt>
                    <dd className="text-right text-white/85">{movieType}</dd>
                  </div>
                )}
                {details?.countries && details.countries.length > 0 && (
                  <div className="flex justify-between gap-3">
                    <dt className="shrink-0 text-white/40">地区</dt>
                    <dd className="text-right text-white/85">{details.countries.join(' / ')}</dd>
                  </div>
                )}
                {details?.status && (
                  <div className="flex justify-between gap-3">
                    <dt className="shrink-0 text-white/40">状态</dt>
                    <dd className="text-right text-white/85">{details.status}</dd>
                  </div>
                )}
              </dl>

              {details?.genres && details.genres.length > 0 && (
                <div className="mt-3.5 flex flex-wrap gap-1.5 border-t border-white/10 pt-3">
                  {details.genres.map((g) => (
                    <span
                      key={g}
                      className="rounded-md border border-white/10 bg-white/[0.04] px-2 py-0.5 text-[11px] text-white/75"
                    >
                      {g}
                    </span>
                  ))}
                </div>
              )}

              {studios.length > 0 && (
                <div className="mt-3.5 border-t border-white/10 pt-3">
                  <div className="mb-2 text-[11px] text-white/40">出品 / 发行</div>
                  <div className="flex flex-wrap gap-1.5">
                    {studios.map((s) => (
                      <StudioBadge key={s.id} studio={s} />
                    ))}
                  </div>
                </div>
              )}
            </div>
          </aside>
        </div>
      </div>

      {/* 高清剧照全屏灯箱（支持左右切换与键盘 Esc/方向键） */}
      {activeLightbox && lightboxIndex !== null && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/94 p-4 backdrop-blur-md"
          onClick={(e) => {
            e.stopPropagation();
            setLightboxIndex(null);
          }}
        >
          <button
            type="button"
            aria-label="关闭剧照"
            className="glass absolute right-5 top-5 z-10 flex h-10 w-10 items-center justify-center rounded-full text-white/90 hover:bg-white/20"
            onClick={() => setLightboxIndex(null)}
          >
            <svg className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8" viewBox="0 0 24 24" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>

          {stills.length > 1 && (
            <>
              <button
                type="button"
                aria-label="上一张剧照"
                className="glass absolute left-4 top-1/2 z-10 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full text-white/90 hover:bg-white/20"
                onClick={(e) => {
                  e.stopPropagation();
                  setLightboxIndex((lightboxIndex - 1 + stills.length) % stills.length);
                }}
              >
                <svg className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8" viewBox="0 0 24 24" aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M15 18l-6-6 6-6" />
                </svg>
              </button>
              <button
                type="button"
                aria-label="下一张剧照"
                className="glass absolute right-4 top-1/2 z-10 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full text-white/90 hover:bg-white/20"
                onClick={(e) => {
                  e.stopPropagation();
                  setLightboxIndex((lightboxIndex + 1) % stills.length);
                }}
              >
                <svg className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8" viewBox="0 0 24 24" aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M9 18l6-6-6-6" />
                </svg>
              </button>
            </>
          )}

          <div
            className="flex flex-col items-center gap-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="max-h-[84vh] max-w-[90vw] overflow-hidden rounded-2xl border border-white/10 bg-black">
              <ProxyImg
                proxyUrl={upgradeStillToHighRes(activeLightbox.proxyUrl)}
                directUrl={upgradeStillToHighRes(activeLightbox.directUrl)}
                alt={`${movie.t} 剧照 ${lightboxIndex + 1}`}
                className="max-h-[84vh] max-w-[90vw] object-contain"
              />
            </div>
            <span className="rounded-full bg-white/10 px-3 py-1 font-mono text-xs text-white/75">
              {lightboxIndex + 1} / {stills.length}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
