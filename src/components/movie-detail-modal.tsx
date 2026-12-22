'use client';

import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { SiliconProbeResult } from '@/app/api/silicon/probe/route';
import type { SiliconEpisodeMeta, SiliconSeasonPayload } from '@/app/api/silicon/season/route';
import type { SiliconSourceHit } from '@/app/api/silicon/search/route';
import { findEpisodeIndexInRoute, isAirDateUnaired, isSpecialEpisodeName } from '@/lib/episode-matcher';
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
const SEASON_CN_NUMS = ['', '一', '二', '三', '四', '五', '六', '七', '八', '九', '十', '十一', '十二'];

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
 * - 已移除右栏片源列表，切换源收进选集旁小胶囊弹窗（电影收进主操作栏）
 * - 自动拉取分季选集缩略图（still）与简介（overview），支持正序/倒序与待播禁点
 * - 保留 P0/P1/P2 多阶段片源匹配、切季重评补搜、0~100 打分与 Top 6 实时探活优选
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
  const [selectedSourceKey, setSelectedSourceKey] = useState<string | null>(null);
  const [sourcePickerOpen, setSourcePickerOpen] = useState(false);
  const [episodeSortOrder, setEpisodeSortOrder] = useState<'asc' | 'desc'>('asc');
  const [seasonEpisodes, setSeasonEpisodes] = useState<SiliconEpisodeMeta[]>([]);
  const [seasonLoading, setSeasonLoading] = useState(false);
  const seasonCacheRef = useRef<Map<string, SiliconEpisodeMeta[]>>(new Map());
  const sourcePickerRef = useRef<HTMLDivElement | null>(null);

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
    setSelectedSourceKey(null);
    setSourcePickerOpen(false);
    setEpisodeSortOrder('asc');
    setSeasonEpisodes([]);
    setSeasonLoading(false);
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
      episodes?: { name: string; url: string }[]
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
    const eps = activeHit?.episodes || [];
    if (eps.length <= 1) return [];
    const regular = eps
      .map((ep, idx) => ({ ...ep, originalIndex: idx }))
      .filter((ep) => !isSpecialEpisodeName(ep.name));
    const list =
      regular.length > 0
        ? regular.slice(0, 120)
        : eps.map((ep, idx) => ({ ...ep, originalIndex: idx })).slice(0, 120);
    return episodeSortOrder === 'desc' ? [...list].reverse() : list;
  }, [activeHit?.episodes, episodeSortOrder]);

  const orderedSeasonEpisodes = useMemo(() => {
    if (seasonEpisodes.length === 0) return [];
    return episodeSortOrder === 'desc' ? [...seasonEpisodes].reverse() : seasonEpisodes;
  }, [episodeSortOrder, seasonEpisodes]);

  const handleQuickEpisodeClick = (epIdx: number, epNumber?: number, airDate?: string) => {
    if (isAirDateUnaired(airDate)) return;
    if (!activeHit) return;
    const routeEps = activeHit.episodes || [];
    const alignedIdx =
      epNumber && routeEps.length > 0
        ? findEpisodeIndexInRoute(routeEps, epNumber, airDate || activeSeason?.airDate)
        : -1;
    const targetIdx = alignedIdx >= 0 ? alignedIdx : epIdx;
    const targetEp = routeEps[targetIdx];
    onPlay(activeHit.hit, { index: targetIdx, episodeUrl: targetEp?.url });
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
          <svg className="h-3.5 w-3.5 shrink-0 text-[#dba64a]" fill="none" stroke="currentColor" strokeWidth="1.8" viewBox="0 0 24 24" aria-hidden="true">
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
                      isSelected ? 'bg-[#dba64a]/16 text-[#f3efe6]' : 'hover:bg-white/[0.08] text-white/80'
                    } ${probeFailed ? 'opacity-50' : ''}`}
                  >
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1.5">
                        <span className="truncate font-medium">{hit.sourceName}</span>
                        <span className={`shrink-0 rounded border px-1 py-0.5 font-mono text-[9px] leading-none ${tierClass}`}>
                          {assessment.score}
                        </span>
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
                      <svg className="h-3.5 w-3.5 shrink-0 text-[#dba64a]" fill="none" stroke="currentColor" strokeWidth="2.2" viewBox="0 0 24 24" aria-hidden="true">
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

        {/* 桌面端双栏主体（左栏主内容与选集，右栏纯净作品信息卡） / 移动端单栏 */}
        <div className="grid grid-cols-1 gap-7 p-5 lg:grid-cols-[minmax(0,1fr)_280px] lg:gap-8 lg:p-8">
          <div className="min-w-0 space-y-6">
            {/* 主操作栏 */}
            <div className="flex flex-wrap items-center gap-2.5">
              {activeHit ? (
                <button
                  type="button"
                  onClick={() => onPlay(activeHit.hit)}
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

            {/* 分季与选集（缩略图 + 简介 + 源小胶囊 + 正序/倒序） */}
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
                  <div className="flex items-center gap-2">
                    {renderSourcePill(true)}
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
                              ? 'border-[#dba64a]/60 bg-[#dba64a]/15 font-medium text-[#f3efe6]'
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
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    {Array.from({ length: 4 }).map((_, i) => (
                      <div key={i} className="h-[84px] animate-pulse rounded-xl border border-white/8 bg-white/[0.03]" />
                    ))}
                  </div>
                ) : orderedSeasonEpisodes.length > 0 ? (
                  <div className="no-scrollbar max-h-[460px] overflow-y-auto pr-0.5">
                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                      {orderedSeasonEpisodes.map((ep) => {
                        const unaired = isAirDateUnaired(ep.airDate);
                        const disabled = unaired || !activeHit;
                        return (
                          <button
                            key={`${activeSeason?.seasonNumber || 1}-${ep.number}`}
                            type="button"
                            disabled={disabled}
                            onClick={() => handleQuickEpisodeClick(ep.number - 1, ep.number, ep.airDate)}
                            className={`group flex items-start gap-3 rounded-xl border border-white/10 bg-white/[0.03] p-2 text-left transition ${
                              unaired
                                ? 'cursor-not-allowed opacity-45'
                                : activeHit
                                  ? 'hover:border-[#dba64a]/50 hover:bg-white/[0.07]'
                                  : 'opacity-70'
                            }`}
                          >
                            <div className="relative aspect-[16/9] w-[112px] shrink-0 overflow-hidden rounded-lg bg-white/[0.06]">
                              {ep.stillProxy || ep.stillDirect ? (
                                <ProxyImg
                                  proxyUrl={ep.stillProxy}
                                  directUrl={ep.stillDirect}
                                  alt={ep.name || `第 ${ep.number} 集`}
                                  className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
                                />
                              ) : (
                                <div className="flex h-full w-full items-center justify-center font-mono text-xs text-white/35">
                                  E{ep.number}
                                </div>
                              )}
                              <span className="absolute bottom-1 left-1 rounded bg-black/72 px-1.5 py-0.5 font-mono text-[10px] leading-none text-white/90">
                                {ep.number}
                              </span>
                              {unaired && (
                                <span className="absolute right-1 top-1 rounded bg-black/78 px-1.5 py-0.5 text-[9px] leading-none text-[#ffd27a]">
                                  待播
                                </span>
                              )}
                            </div>
                            <div className="min-w-0 flex-1 py-0.5">
                              <div className="truncate text-xs font-medium text-[#f3efe6]">
                                {ep.name || `第 ${ep.number} 集`}
                              </div>
                              {(ep.runtime > 0 || ep.airDate) && (
                                <div className="mt-0.5 flex flex-wrap items-center gap-1.5 font-mono text-[10px] text-white/40">
                                  {ep.runtime > 0 && <span>{ep.runtime} 分钟</span>}
                                  {ep.runtime > 0 && ep.airDate && <span>·</span>}
                                  {ep.airDate && <span>{ep.airDate}</span>}
                                </div>
                              )}
                              {ep.overview && (
                                <p className="mt-1 line-clamp-2 text-[11px] leading-snug text-white/55">
                                  {ep.overview}
                                </p>
                              )}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ) : quickEpisodes.length > 0 ? (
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

          {/* 右栏：纯净作品信息卡（已移除片源列表） */}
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
