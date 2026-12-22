'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import type { SiliconProbeResult } from '@/app/api/silicon/probe/route';
import type { SiliconSourceHit } from '@/app/api/silicon/search/route';
import type { SiliconCastMember, SiliconMovieDetails, SiliconRatings } from '@/lib/silicon';
import {
  assessSourceMatch,
  normalizeTitleForMatch,
  scoreCandidateForSort,
  type MatchAssessment,
  type MatchTarget,
} from '@/lib/source-matcher';
import type { SearchResultItem } from '@/lib/types';
import { CinemaImg } from './cinema-img';
import { DecisionCard } from './decision-card';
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
  onClose: () => void;
  onPlay: (hit: SearchResultItem) => void;
}

interface RatingBadge {
  key: string;
  label: string;
  value: string;
  accent: string;
}

interface ScoredHit {
  key: string;
  hit: SearchResultItem;
  assessment: MatchAssessment;
  hasDirectRoute: boolean;
  probeUrl?: string;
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
 * 映匣风格影片详情弹窗（对齐 Yingxia-Data-API.md 与 SOURCE_MATCHING_AND_PLAYBACK_SPEC.md）：
 * - P0/P1/P2 多阶段片源匹配（10分钟缓存 + 900ms 别名竞速 + 2字中文前缀兜底）
 * - 0~100 分片源打分（季号对齐/综艺保护/演职员/时长/单字插入容错）
 * - Top 6 实时 M3U8 探活（首分片校验 + 真时长反作弊 + 分档择优）
 */
export function MovieDetailModal({
  movie,
  hits,
  hitsLoading,
  isAdmin,
  onClose,
  onPlay,
}: MovieDetailModalProps) {
  const movieId = movie.id ?? movie.t;
  const movieType = movie.ty ?? '';
  const [details, setDetails] = useState<SiliconMovieDetails | null>(null);
  const [detailsLoading, setDetailsLoading] = useState(true);
  const [backdropFailed, setBackdropFailed] = useState(false);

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
        mediaType: movie.ty && /剧|综艺|番|动漫/i.test(movie.ty) ? 'tv' : 'movie',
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

      // P0: 命中 10 分钟关键词缓存且 Top1 >= 50 直接秒开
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
      mediaType: details?.type || (movie.ty && /剧|综艺|番|动漫/i.test(movie.ty) ? 'tv' : 'movie'),
      isVariety: details?.isVariety,
      genres: details?.genres,
      year: details?.year || movie.y || undefined,
      runtimeMinutes: details?.runtime,
      castNames: details?.cast?.map((c) => c.name),
      crewNames: details?.crew?.map((c) => c.name),
      totalEpisodeCount: details?.totalEpisodeCount,
    }),
    [details, movie.t, movie.ty, movie.y]
  );

  // 合并 Silicon 深度源与 LibreTV 现有搜索结果并统一打分排序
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
      probeUrl?: string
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
        }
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
          probe,
          sortScore,
        });
      }
    };

    for (const s of siliconHits) {
      const key = `${s.sourceKey}::${s.vodId}`;
      const probeUrl = s.routes[0]?.episodes[0]?.url;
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
        probeUrl
      );
    }

    for (const h of hits) {
      const key = `${h.sourceKey}::${h.vodId}`;
      if (merged.has(key)) continue;
      upsert(key, h, { hasDirectRoute: true });
    }

    const list = Array.from(merged.values());
    // 分档优选：先锁定最高匹配档（>=50 且距最高分 <=10），再在同档内按画质+延迟择优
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
  const trailerKey = details?.trailer?.key || details?.imdbID || '';
  const topScore = scoredHits[0]?.assessment.score ?? 0;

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

  const isSearching = hitsLoading || matchingPhase === 'p1' || matchingPhase === 'p2';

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
              id={movieId}
              type={movieType}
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
          {/* 多站评分徽标（单行横排不换行） */}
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

          {/* 预告片播放器 */}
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

          {/* 剧照图集 */}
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

          {/* 演职人员 */}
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

          {/* AI 30 秒决策卡 */}
          <DecisionCard title={movie.t} year={movie.y || undefined} overview={overview} compact />

          {/* 智能匹配可用片源（0~100 打分 + 实时探活与分档优选） */}
          <section>
            <div className="mb-2.5 flex items-center justify-between gap-2">
              <h3 className="text-xs font-semibold text-white/80">可用片源</h3>
              <span className="font-mono text-[10px] text-white/45">
                {isSearching
                  ? matchingPhase === 'p2'
                    ? '正在前缀补搜候选…'
                    : '正在匹配与探活…'
                  : scoredHits.length > 0 && topScore < 50
                    ? `未达高匹配，保留 ${scoredHits.length} 条供核对`
                    : `${scoredHits.length} 条`}
              </span>
            </div>
            {!isSearching && scoredHits.length === 0 && (
              <p className="text-xs text-white/45">
                没有找到匹配的可用片源。{isAdmin ? '请在设置 → 管理员控制台中勾选点播源。' : '请联系管理员检查点播源配置。'}
              </p>
            )}
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {scoredHits.slice(0, 12).map((item) => {
                const { hit, assessment, probe } = item;
                const resTag = resolutionLabel(probe?.resolutionHeight);
                const tierClass =
                  assessment.tier === 'high'
                    ? 'text-[#6fcf97] border-[#6fcf97]/25 bg-[#6fcf97]/10'
                    : assessment.tier === 'medium'
                      ? 'text-[#ffd27a] border-[#ffd27a]/25 bg-[#ffd27a]/10'
                      : 'text-white/60 border-white/15 bg-white/[0.05]';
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
                        <span className="truncate font-medium text-[#f3efe6]">{hit.name}</span>
                        <span className={`shrink-0 rounded border px-1 py-0.5 font-mono text-[9px] leading-none ${tierClass}`}>
                          {assessment.label} {assessment.score}
                        </span>
                      </span>
                      <span className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-white/45">
                        <span>{hit.sourceName}</span>
                        {hit.remarks ? <span>· {hit.remarks}</span> : null}
                        {probe?.ok && (
                          <span className="font-mono text-[10px] text-[#6fcf97]">
                            · {resTag ? `${resTag} ` : ''}{probe.latencyMs}ms
                          </span>
                        )}
                        {probeFailed && (
                          <span className="font-mono text-[10px] text-[#fa5252]">
                            · {probe.error || '不可用'}
                          </span>
                        )}
                      </span>
                    </span>
                    <span className="shrink-0 font-medium text-[#f3efe6]">播放 ›</span>
                  </button>
                );
              })}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
