'use client';

import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { SiliconProbeResult } from '@/app/api/silicon/probe/route';
import type { SiliconSourceHit } from '@/app/api/silicon/search/route';
import { findEpisodeIndexInRoute, isSpecialEpisodeName } from '@/lib/episode-matcher';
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
  probe?: SiliconProbeResult;
  sortScore: number;
}

const MATCH_CACHE_TTL_MS = 10 * 60 * 1000;
const matchCache = new Map<string, { ts: number; rawHits: SiliconSourceHit[] }>();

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

async function fetchSiliconRawHits(wd: string): Promise<SiliconSourceHit[]> {
  const cached = getCachedRawHits(wd);
  if (cached) return cached;
  try {
    const res = await fetch(`/api/silicon/search?wd=${encodeURIComponent(wd)}`);
    if (!res.ok) return [];
    const data = (await res.json()) as { rawHits?: SiliconSourceHit[] };
    const hits = Array.isArray(data.rawHits) ? data.rawHits : [];
    setCachedRawHits(wd, hits);
    return hits;
  } catch {
    return [];
  }
}

function collectAliasSearchTerms(details: SiliconMovieDetails | null, primaryTitle: string): string[] {
  if (!details) return [];
  const seen = new Set<string>([normalizeTitleForMatch(primaryTitle)]);
  const out: string[] = [];

  const pushUnique = (raw?: string) => {
    const s = (raw || '').trim();
    if (!s || s.length < 2 || s.length > 40) return;
    const norm = normalizeTitleForMatch(s);
    if (!norm || seen.has(norm)) return;
    seen.add(norm);
    out.push(s);
  };

  pushUnique(details.title);
  pushUnique(details.originalName);

  const zhAliases: string[] = [];
  const enAliases: string[] = [];
  for (const alias of details.otherNames || []) {
    const clean = alias.trim();
    if (!clean || clean.length < 2 || clean.length > 40) continue;
    if (/[\u4e00-\u9fa5]/.test(clean)) zhAliases.push(clean);
    else if (/[a-z]/i.test(clean)) enAliases.push(clean);
  }
  for (const zh of zhAliases.slice(0, 3)) pushUnique(zh);
  for (const en of enAliases.slice(0, 1)) pushUnique(en);

  return out;
}

/**
 * 映匣风格影片详情弹窗（适配桌面端双栏 + 移动端单栏）：
 * - 已完全移除 AI 决策卡，保持纯粹的影视元数据与播放体验
 * - 保留 P0/P1/P2 多阶段片源匹配、0~100 打分与 Top 6 实时探活优选
 * - 桌面双栏：左栏主操作、评分、可展开简介、分季概览、剧照灯箱、演员/主创；右栏作品信息/出品方 + 精简片源列表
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

  const [overviewExpanded, setOverviewExpanded] = useState(false);
  const [lightboxStill, setLightboxStill] = useState<{ proxyUrl: string; directUrl: string } | null>(null);
  const [showLowMatchSources, setShowLowMatchSources] = useState(false);
  const [selectedSeasonIdx, setSelectedSeasonIdx] = useState(0);

  const [siliconHits, setSiliconHits] = useState<SiliconSourceHit[]>([]);
  const [matchingPhase, setMatchingPhase] = useState<'idle' | 'p1' | 'p2' | 'done'>('idle');
  const [probeMap, setProbeMap] = useState<Record<string, SiliconProbeResult>>({});
  const matchSeqRef = useRef(0);

  const [trailerOpen, setTrailerOpen] = useState(false);
  const [trailerLoading, setTrailerLoading] = useState(false);
  const [trailerUrl, setTrailerUrl] = useState('');
  const [trailerTitle, setTrailerTitle] = useState('');
  const [trailerError, setTrailerError] = useState('');

  useEffect(() => {
    const seq = ++matchSeqRef.current;
    let cancelled = false;

    setDetails(null);
    setBackdropFailed(false);
    setDetailsLoading(true);
    setOverviewExpanded(false);
    setLightboxStill(null);
    setShowLowMatchSources(false);
    setSelectedSeasonIdx(0);
    setSiliconHits([]);
    setProbeMap({});
    setMatchingPhase('p1');
    setTrailerOpen(false);
    setTrailerUrl('');
    setTrailerTitle('');
    setTrailerError('');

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

      // P2: 仍无 >=50 匹配且主标题为 >=4 字纯中文，2 字前缀兜底补搜
      const normPrimary = normalizeTitleForMatch(primary);
      if (
        scoreMax(pool, enrichedTarget) < 50 &&
        /^[\u4e00-\u9fa5]{4,}$/u.test(normPrimary)
      ) {
        setMatchingPhase('p2');
        const prefixHits = await fetchSiliconRawHits(normPrimary.slice(0, 2));
        if (cancelled || seq !== matchSeqRef.current) return;
        pool = mergeHits(pool, prefixHits);
        setSiliconHits(pool);
      }

      if (!cancelled && seq === matchSeqRef.current) setMatchingPhase('done');
    };

    void runPipeline();

    return () => {
      cancelled = true;
    };
  }, [movieId, movie.t, movieType, movie.y]);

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

  // 合并 Silicon 深度源与现有搜索结果并统一打分排序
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
      episodes?: { name: string; url: string }[]
    ) => {
      const probe = probeMap[key];
      const hasDirectRoute = candidateExtra.hasDirectRoute !== false;
      const assessment = assessSourceMatch(matchTarget, {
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
      });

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
        episodes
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
  }, [hits, matchTarget, probeMap, siliconHits]);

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
  const studios = details?.studios || [];
  const seasons = details?.seasons || [];
  const activeSeason = seasons[selectedSeasonIdx] ?? seasons[0];
  const trailerKey = details?.trailer?.key || details?.imdbID || '';
  const hasTrailer = Boolean(trailerKey && /^tt\d+$/.test(trailerKey));

  const highMatchHits = scoredHits.filter((s) => s.assessment.score >= 50);
  const lowMatchHits = scoredHits.filter((s) => s.assessment.score < 50);
  const displayedHits =
    highMatchHits.length > 0 && !showLowMatchSources ? highMatchHits : scoredHits;
  const bestHit = scoredHits.find((s) => s.probe?.ok) ?? scoredHits[0] ?? null;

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

  const quickEpisodes = useMemo(() => {
    const eps = bestHit?.episodes || [];
    if (eps.length <= 1) return [];
    const regular = eps
      .map((ep, idx) => ({ ...ep, originalIndex: idx }))
      .filter((ep) => !isSpecialEpisodeName(ep.name));
    return regular.length > 0 ? regular.slice(0, 60) : eps.map((ep, idx) => ({ ...ep, originalIndex: idx })).slice(0, 60);
  }, [bestHit?.episodes]);

  const handleQuickEpisodeClick = (epIdx: number, epNumber?: number) => {
    if (!bestHit) return;
    const routeEps = bestHit.episodes || [];
    const alignedIdx =
      epNumber && routeEps.length > 0
        ? findEpisodeIndexInRoute(routeEps, epNumber, activeSeason?.airDate)
        : -1;
    const targetIdx = alignedIdx >= 0 ? alignedIdx : epIdx;
    const targetEp = routeEps[targetIdx];
    onPlay(bestHit.hit, { index: targetIdx, episodeUrl: targetEp?.url });
  };

  return (
    <div
      className={
        isPage
          ? 'min-h-screen w-full bg-[#0b0c10] pb-16'
          : 'fixed inset-0 z-50 overflow-y-auto bg-black/80 backdrop-blur-md lg:flex lg:items-center lg:justify-center lg:p-6'
      }
      onClick={isPage ? undefined : onClose}
    >
      <div
        className={
          isPage
            ? 'mx-auto min-h-screen w-full max-w-6xl overflow-hidden bg-[#0b0c10]'
            : 'mx-auto min-h-screen w-full max-w-5xl overflow-hidden bg-[#0b0c10] pb-12 lg:min-h-0 lg:max-h-[90vh] lg:overflow-y-auto lg:rounded-3xl lg:border lg:border-white/12 lg:pb-8'
        }
        onClick={isPage ? undefined : (e) => e.stopPropagation()}
      >
        {/* 顶部 16:9 沉浸式头图与艺术字 Logo */}
        <div
          className={`relative flex w-full items-end overflow-hidden bg-[#101217] p-5 lg:p-8 ${
            isPage ? 'aspect-[16/9] max-h-[460px]' : 'aspect-[16/9] max-h-[380px]'
          }`}
        >
          {bannerUrl ? (
            <CinemaImg
              src={bannerUrl}
              alt={movie.t}
              loading="eager"
              decoding="async"
              onAllFailed={() => setBackdropFailed(true)}
              className="pointer-events-none absolute inset-0 h-full w-full object-cover object-center opacity-82"
            />
          ) : null}
          <div
            className="pointer-events-none absolute inset-0"
            style={{
              background:
                'linear-gradient(to top, #0b0c10 6%, rgba(11,12,16,0.52) 48%, rgba(11,12,16,0.16) 100%)',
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

          <div className="absolute right-4 top-4 z-10 flex items-center gap-2">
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
            {details?.tagline && (
              <p className="mt-1.5 text-xs italic text-white/75 lg:text-sm">{details.tagline}</p>
            )}
          </div>
        </div>

        {/* 桌面端双栏主体 / 移动端单栏 */}
        <div className="grid grid-cols-1 gap-7 p-5 lg:grid-cols-[minmax(0,1fr)_320px] lg:gap-8 lg:p-8">
          {/* 左栏：主操作、多站评分、简介、分季、剧照、演员、主创 */}
          <div className="min-w-0 space-y-6">
            {/* 主操作栏 */}
            <div className="flex flex-wrap items-center gap-2.5">
              {bestHit ? (
                <button
                  type="button"
                  onClick={() => onPlay(bestHit.hit)}
                  className="inline-flex items-center gap-2 rounded-full bg-[#f3efe6] px-6 py-2.5 text-xs font-semibold text-[#08090b] transition hover:bg-white active:scale-95 lg:text-sm"
                >
                  <svg className="h-3.5 w-3.5 fill-current" viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M8 5v14l11-7z" />
                  </svg>
                  <span>立即播放</span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled
                  className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/[0.06] px-6 py-2.5 text-xs font-medium text-white/45 lg:text-sm"
                >
                  <span>{isSearching ? '正在搜索可用片源…' : '暂无可用片源'}</span>
                </button>
              )}

              {hasTrailer && (
                <button
                  type="button"
                  onClick={() => void toggleTrailer()}
                  className="inline-flex items-center gap-1.5 rounded-full border border-white/18 bg-white/[0.08] px-4 py-2.5 text-xs font-medium text-[#f3efe6] transition hover:bg-white/15 active:scale-95 lg:text-sm"
                >
                  <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.8" viewBox="0 0 24 24" aria-hidden="true">
                    <rect x="2" y="5" width="20" height="14" rx="2.5" />
                    <path fill="currentColor" stroke="none" d="M10 9l5 3-5 3V9z" />
                  </svg>
                  <span>{trailerOpen ? '收起预告片' : '预告片'}</span>
                </button>
              )}

              {bestHit?.probe?.ok && (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-[#6fcf97]/25 bg-[#6fcf97]/10 px-3 py-1.5 font-mono text-[11px] text-[#6fcf97]">
                  <span>{resolutionLabel(bestHit.probe.resolutionHeight) || '直链可用'}</span>
                  <span className="opacity-75">· {bestHit.probe.latencyMs}ms</span>
                </span>
              )}
            </div>

            {/* 多站评分徽标 */}
            <RatingBadgeRow
              ratings={details?.ratings}
              fallbackRating={rating}
              tmdbVotes={voteCount}
            />

            {/* 预告片内嵌播放器 */}
            {trailerOpen && (
              <div className="overflow-hidden rounded-2xl border border-white/12 bg-black">
                {trailerLoading ? (
                  <div className="flex aspect-video w-full items-center justify-center font-mono text-xs text-white/50">
                    正在解析预告片直链…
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
                  className="mt-1.5 text-xs font-medium text-[#dba64a] transition hover:opacity-85"
                >
                  {overviewExpanded ? '收起' : '展开全文'}
                </button>
              )}
            </section>

            {/* 分季概览（剧集 / 动画 / 综艺） */}
            {seasons.length > 0 && (
              <section>
                <div className="mb-2.5 flex items-center justify-between">
                  <h3 className="text-xs font-semibold tracking-wide text-white/55">季与集数</h3>
                  {details?.totalEpisodeCount ? (
                    <span className="font-mono text-[10px] text-white/40">
                      共 {details.totalEpisodeCount} 集
                    </span>
                  ) : null}
                </div>
                <div className="no-scrollbar flex gap-2 overflow-x-auto pb-1">
                  {seasons.map((s, idx) => {
                    const active = idx === selectedSeasonIdx;
                    return (
                      <button
                        key={s.seasonNumber}
                        type="button"
                        onClick={() => setSelectedSeasonIdx(idx)}
                        className={`shrink-0 rounded-full border px-3 py-1 text-xs transition ${
                          active
                            ? 'border-[#dba64a]/60 bg-[#dba64a]/15 font-medium text-[#f3efe6]'
                            : 'border-white/12 bg-white/[0.04] text-white/65 hover:bg-white/10'
                        }`}
                      >
                        {s.name || `第 ${s.seasonNumber} 季`}
                      </button>
                    );
                  })}
                </div>
                {activeSeason && (
                  <div className="mt-2.5 flex flex-wrap items-center gap-3 rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-2.5 font-mono text-[11px] text-white/65">
                    <span>{activeSeason.name || `第 ${activeSeason.seasonNumber} 季`}</span>
                    <span>· {activeSeason.episodeCount} 集</span>
                    {activeSeason.airDate && <span>· 首播 {activeSeason.airDate}</span>}
                  </div>
                )}
                {quickEpisodes.length > 0 && (
                  <div className="mt-3">
                    <div className="mb-2 text-[11px] text-white/40">快速选集（自动对齐最优源）</div>
                    <div className="grid grid-cols-5 gap-1.5 sm:grid-cols-8 lg:grid-cols-10">
                      {quickEpisodes.map((ep, idx) => (
                        <button
                          key={`${ep.originalIndex}-${ep.name}`}
                          type="button"
                          title={ep.name}
                          onClick={() => handleQuickEpisodeClick(ep.originalIndex, idx + 1)}
                          className="truncate rounded-lg border border-white/10 bg-white/[0.04] px-2 py-1.5 text-center font-mono text-[11px] text-white/80 transition hover:border-[#dba64a]/60 hover:bg-[#dba64a]/15 hover:text-[#f3efe6]"
                        >
                          {ep.name.replace(/^第\s*0*(\d+)\s*[集话期].*$/, '$1') || idx + 1}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </section>
            )}

            {/* 剧照图集（点击放大灯箱） */}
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
                      onClick={() => setLightboxStill(s)}
                      className="aspect-[16/9] w-[210px] flex-shrink-0 overflow-hidden rounded-xl border border-white/10 bg-white/[0.04] transition hover:border-white/30"
                    >
                      <ProxyImg
                        proxyUrl={s.proxyUrl}
                        directUrl={s.directUrl}
                        alt={`${movie.t} 剧照 ${idx + 1}`}
                        className="h-full w-full object-cover"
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

          {/* 右栏：作品信息卡 + 精简片源列表 */}
          <aside className="space-y-6">
            {/* 作品信息 */}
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

            {/* 可用片源面板 */}
            <section>
              <div className="mb-2.5 flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold text-white/80">可用片源</h3>
                <span className="font-mono text-[10px] text-white/45">
                  {isSearching
                    ? matchingPhase === 'p2'
                      ? '前缀补搜中…'
                      : '匹配与探活中…'
                    : `${displayedHits.length} 条`}
                </span>
              </div>

              {!isSearching && scoredHits.length === 0 && (
                <p className="rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-4 text-xs leading-relaxed text-white/45">
                  没有找到匹配的可用片源。{isAdmin ? '请在设置 → 管理员控制台中勾选点播源。' : '请联系管理员检查点播源配置。'}
                </p>
              )}

              <div className="space-y-2">
                {displayedHits.slice(0, 10).map((item) => {
                  const { hit, assessment, probe } = item;
                  const resTag = resolutionLabel(probe?.resolutionHeight);
                  const tierClass =
                    assessment.tier === 'high'
                      ? 'text-[#6fcf97] border-[#6fcf97]/25 bg-[#6fcf97]/10'
                      : assessment.tier === 'medium'
                        ? 'text-[#ffd27a] border-[#ffd27a]/25 bg-[#ffd27a]/10'
                        : 'text-white/55 border-white/15 bg-white/[0.05]';
                  const probeFailed = probe && !probe.ok;

                  return (
                    <button
                      key={item.key}
                      type="button"
                      className={`glass flex w-full items-center justify-between rounded-xl px-3.5 py-2.5 text-left text-xs transition hover:bg-white/12 ${
                        probeFailed ? 'opacity-50' : ''
                      }`}
                      onClick={() => onPlay(hit)}
                    >
                      <span className="min-w-0 pr-2">
                        <span className="flex items-center gap-1.5">
                          <span className="truncate font-medium text-[#f3efe6]">{hit.sourceName}</span>
                          <span className={`shrink-0 rounded border px-1 py-0.5 font-mono text-[9px] leading-none ${tierClass}`}>
                            {assessment.score}
                          </span>
                        </span>
                        <span className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10px] text-white/45">
                          <span className="truncate max-w-[140px]">{hit.name}</span>
                          {hit.remarks ? <span>· {hit.remarks}</span> : null}
                          {probe?.ok && (
                            <span className="font-mono text-[#6fcf97]">
                              · {resTag ? `${resTag} ` : ''}{probe.latencyMs}ms
                            </span>
                          )}
                          {probeFailed && (
                            <span className="font-mono text-[#fa5252]">
                              · {probe.error || '不可用'}
                            </span>
                          )}
                        </span>
                      </span>
                      <svg
                        className="h-4 w-4 shrink-0 text-white/55"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.8"
                        viewBox="0 0 24 24"
                        aria-hidden="true"
                      >
                        <path strokeLinecap="round" strokeLinejoin="round" d="M9 18l6-6-6-6" />
                      </svg>
                    </button>
                  );
                })}
              </div>

              {highMatchHits.length > 0 && lowMatchHits.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowLowMatchSources((v) => !v)}
                  className="mt-2.5 w-full rounded-xl border border-white/10 bg-white/[0.03] py-2 text-[11px] text-white/55 transition hover:bg-white/[0.07] hover:text-white/80"
                >
                  {showLowMatchSources
                    ? '收起低匹配候选'
                    : `展开另外 ${lowMatchHits.length} 条低匹配候选`}
                </button>
              )}
            </section>
          </aside>
        </div>
      </div>

      {/* 剧照放大灯箱 */}
      {lightboxStill && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/92 p-4"
          onClick={(e) => {
            e.stopPropagation();
            setLightboxStill(null);
          }}
        >
          <button
            type="button"
            aria-label="关闭剧照"
            className="glass absolute right-5 top-5 flex h-9 w-9 items-center justify-center rounded-full text-white/90 hover:bg-white/20"
            onClick={() => setLightboxStill(null)}
          >
            <svg className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8" viewBox="0 0 24 24" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
          <div className="max-h-[88vh] max-w-[92vw] overflow-hidden rounded-2xl border border-white/10 bg-black">
            <ProxyImg
              proxyUrl={lightboxStill.proxyUrl}
              directUrl={lightboxStill.directUrl}
              alt={`${movie.t} 剧照`}
              className="max-h-[88vh] max-w-[92vw] object-contain"
            />
          </div>
        </div>
      )}
    </div>
  );
}
