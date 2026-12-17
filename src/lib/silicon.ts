import type { CatalogItem } from './catalog';

export interface SiliconMovieItem {
  id: string | number;
  title: string;
  year: number;
  date: string;
  rating: number;
  type: string;
  poster: string;
  backdrop?: string;
  overview: string;
  aiIntro: string;
  accentColor: string;
  accentRgb: string;
  logo?: string;
}

export const YINGXIA_TMDB_ENDPOINT = 'https://yingxia-tmdb.getmegaportal.com';

export function inferSiliconMediaType(type?: string): 'movie' | 'tv' {
  const t = (type || '').toLowerCase();
  if (t.includes('剧') || t.includes('tv') || t.includes('动画') || t.includes('番') || t.includes('综艺')) {
    return 'tv';
  }
  return 'movie';
}

export function buildYingxiaDetailsUrl(
  type: 'movie' | 'tv',
  id: string | number,
  language = 'zh-CN'
): string {
  const params = new URLSearchParams({
    type,
    id: String(id),
    language,
    v: '5',
  });
  return `${YINGXIA_TMDB_ENDPOINT}/v1/details?${params.toString()}`;
}

/**
 * MetadataProxy 图片中继映射：
 * - 默认走 Worker 中继 `${YINGXIA_TMDB_ENDPOINT}/v1/proxy/images.tmdb.org/t/p/w500/...`
 * - 同时返回 directUrl，方便中继不通时前端自动回退直连
 */
export interface SiliconCastMember {
  id: string;
  name: string;
  character: string;
  profileProxy: string;
  profileDirect: string;
}

export interface SiliconTrailerItem {
  id: string;
  name: string;
  site: string;
  key: string;
  url: string;
  type: string;
}

export interface SiliconMovieDetails {
  id: string;
  type: 'movie' | 'tv';
  title: string;
  tagline: string;
  overview: string;
  rating: number;
  voteCount: number;
  year: number;
  releaseDate: string;
  runtime: number;
  genres: string[];
  logo: string;
  logoProxy: string;
  logoDirect: string;
  backdrop: string;
  backdropProxy: string;
  backdropDirect: string;
  poster: string;
  posterProxy: string;
  posterDirect: string;
  cast: SiliconCastMember[];
  trailers: SiliconTrailerItem[];
  source: 'yingxia-tmdb' | 'none';
}

function toTmdbImageUrl(raw: unknown, size: 'w185' | 'w500' | 'w780' = 'w500'): string {
  if (typeof raw !== 'string') return '';
  const s = raw.trim();
  if (!s) return '';
  if (/^https?:\/\//i.test(s) || s.startsWith('/v1/proxy/')) return s;
  if (s.startsWith('/')) return `https://images.tmdb.org/t/p/${size}${s}`;
  return '';
}

function toYoutubeTrailerUrl(site: string, key: string, rawUrl: string): string {
  if (rawUrl && /^https?:\/\//i.test(rawUrl)) return rawUrl;
  const siteLower = site.toLowerCase();
  if (key && (siteLower.includes('youtube') || !siteLower)) {
    return `https://www.youtube.com/watch?v=${encodeURIComponent(key)}`;
  }
  return '';
}

/**
 * 归一化映匣 TMDBMatch.details() 返回的完整详情 JSON：
 * 兼容扁平字段与 TMDB 原生嵌套字段（credits.cast / videos.results 等）
 */
export function normalizeSiliconDetails(
  id: string | number,
  type: 'movie' | 'tv',
  raw: Record<string, unknown> | null | undefined
): SiliconMovieDetails {
  const obj = raw && typeof raw === 'object' ? raw : {};
  const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
  const num = (v: unknown) => {
    const n = Number(v);
    return Number.isFinite(n) ? n : 0;
  };

  const title = str(obj.title) || str(obj.name);
  const tagline = str(obj.tagline);
  const overview = str(obj.overview) || str(obj.summary) || str(obj.description);
  const ratingRaw = obj.vote_average ?? obj.rating ?? obj.score;
  const rating = Math.max(0, Math.min(10, Number(num(ratingRaw).toFixed(1))));
  const voteCount = Math.max(0, Math.round(num(obj.vote_count ?? obj.voteCount)));

  const releaseDate = str(obj.release_date) || str(obj.first_air_date) || str(obj.releaseDate);
  const year = num(obj.year) || Number(releaseDate.slice(0, 4)) || 0;

  let runtime = Math.round(num(obj.runtime ?? obj.duration));
  if (!runtime && Array.isArray(obj.episode_run_time) && obj.episode_run_time.length > 0) {
    runtime = Math.round(num(obj.episode_run_time[0]));
  }

  const genresRaw = Array.isArray(obj.genres) ? obj.genres : [];
  const genres = genresRaw
    .map((g) => (typeof g === 'string' ? g.trim() : str((g as Record<string, unknown>)?.name)))
    .filter(Boolean)
    .slice(0, 6);

  const rawLogo = toTmdbImageUrl(obj.logo, 'w500');
  const logoUrls = toMetadataProxyUrl(rawLogo);

  const rawBackdrop = toTmdbImageUrl(obj.backdrop ?? obj.backdrop_path, 'w780');
  const backdropUrls = toMetadataProxyUrl(rawBackdrop);

  const rawPoster = toTmdbImageUrl(obj.poster ?? obj.poster_path, 'w500');
  const posterUrls = toMetadataProxyUrl(rawPoster);

  const creditsObj = obj.credits && typeof obj.credits === 'object' ? (obj.credits as Record<string, unknown>) : null;
  const castRaw = Array.isArray(obj.cast)
    ? obj.cast
    : Array.isArray(obj.actors)
      ? obj.actors
      : Array.isArray(creditsObj?.cast)
        ? (creditsObj?.cast as unknown[])
        : [];

  const cast: SiliconCastMember[] = castRaw
    .map((entry, idx) => {
      if (!entry || typeof entry !== 'object') return null;
      const item = entry as Record<string, unknown>;
      const name = str(item.name) || str(item.original_name);
      if (!name) return null;
      const character = str(item.character) || str(item.role) || str(item.job);
      const profileRaw = toTmdbImageUrl(item.profile_path ?? item.profile ?? item.avatar ?? item.photo, 'w185');
      const profileUrls = toMetadataProxyUrl(profileRaw);
      return {
        id: String(item.id ?? `${idx}-${name}`),
        name,
        character,
        profileProxy: profileUrls.proxyUrl,
        profileDirect: profileUrls.directUrl,
      };
    })
    .filter((c): c is SiliconCastMember => c !== null)
    .slice(0, 16);

  const videosObj = obj.videos && typeof obj.videos === 'object' ? (obj.videos as Record<string, unknown>) : null;
  const trailerRawList: unknown[] = Array.isArray(obj.trailers)
    ? obj.trailers
    : Array.isArray(obj.videos)
      ? obj.videos
      : Array.isArray(videosObj?.results)
        ? (videosObj?.results as unknown[])
        : obj.trailer
          ? [obj.trailer]
          : [];

  const trailers: SiliconTrailerItem[] = trailerRawList
    .map((entry, idx) => {
      if (typeof entry === 'string') {
        const cleanUrl = entry.trim();
        if (!/^https?:\/\//i.test(cleanUrl)) return null;
        return {
          id: `trailer-${idx}`,
          name: '官方预告片',
          site: cleanUrl.includes('youtu') ? 'YouTube' : 'Video',
          key: '',
          url: cleanUrl,
          type: 'Trailer',
        };
      }
      if (!entry || typeof entry !== 'object') return null;
      const item = entry as Record<string, unknown>;
      const site = str(item.site);
      const key = str(item.key);
      const url = toYoutubeTrailerUrl(site, key, str(item.url));
      if (!url) return null;
      return {
        id: String(item.id ?? key ?? `trailer-${idx}`),
        name: str(item.name) || str(item.title) || '官方预告片',
        site: site || (url.includes('youtu') ? 'YouTube' : 'Video'),
        key,
        url,
        type: str(item.type) || 'Trailer',
      };
    })
    .filter((t): t is SiliconTrailerItem => t !== null)
    .sort((a, b) => {
      const score = (t: SiliconTrailerItem) =>
        (t.type.toLowerCase() === 'trailer' ? 2 : 0) + (t.site.toLowerCase().includes('youtube') ? 1 : 0);
      return score(b) - score(a);
    })
    .slice(0, 6);

  const hasData = Boolean(
    title || overview || rawLogo || rating > 0 || cast.length > 0 || trailers.length > 0
  );

  return {
    id: String(id),
    type,
    title,
    tagline,
    overview,
    rating,
    voteCount,
    year,
    releaseDate,
    runtime,
    genres,
    logo: rawLogo,
    logoProxy: logoUrls.proxyUrl,
    logoDirect: logoUrls.directUrl,
    backdrop: rawBackdrop,
    backdropProxy: backdropUrls.proxyUrl,
    backdropDirect: backdropUrls.directUrl,
    poster: rawPoster,
    posterProxy: posterUrls.proxyUrl,
    posterDirect: posterUrls.directUrl,
    cast,
    trailers,
    source: hasData ? 'yingxia-tmdb' : 'none',
  };
}

export function toMetadataProxyUrl(rawUrl?: string): { proxyUrl: string; directUrl: string } {
  const clean = (rawUrl || '').trim();
  if (!clean) return { proxyUrl: '', directUrl: '' };

  if (clean.startsWith('/v1/proxy/')) {
    const rest = clean.slice('/v1/proxy/'.length);
    return {
      proxyUrl: `${YINGXIA_TMDB_ENDPOINT}${clean}`,
      directUrl: `https://${rest}`,
    };
  }

  try {
    const parsed = new URL(clean);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      parsed.protocol = 'https:';
      const directUrl = parsed.toString();
      const proxyUrl = `${YINGXIA_TMDB_ENDPOINT}/v1/proxy/${parsed.host}${parsed.pathname}${parsed.search}`;
      return { proxyUrl, directUrl };
    }
  } catch {
    /* 非标准 URL 原样返回 */
  }

  return { proxyUrl: clean, directUrl: clean };
}

export interface SiliconBoard {
  id: string;
  name: string;
  sub: string;
  items: SiliconMovieItem[];
}

export interface SiliconHomePayload {
  updated_at: string;
  source: 'douban' | 'catalog';
  hero: SiliconMovieItem[];
  boards: SiliconBoard[];
}

export interface SiliconEpisode {
  name: string;
  url: string;
}

export interface SiliconPlayLine {
  name: string;
  isM3u8: boolean;
  episodes: SiliconEpisode[];
}

export interface SiliconSearchItem {
  title: string;
  year: string;
  area: string;
  typeName: string;
  poster: string;
  remarks: string;
  lines: SiliconPlayLine[];
  sources: {
    sourceKey: string;
    sourceName: string;
    vodId: string;
    remarks?: string;
  }[];
  accentColor: string;
  accentRgb: string;
}

function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const sn = s / 100;
  const ln = l / 100;
  const c = (1 - Math.abs(2 * ln - 1)) * sn;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = ln - c / 2;
  let r = 0;
  let g = 0;
  let b = 0;

  if (h < 60) {
    r = c; g = x; b = 0;
  } else if (h < 120) {
    r = x; g = c; b = 0;
  } else if (h < 180) {
    r = 0; g = c; b = x;
  } else if (h < 240) {
    r = 0; g = x; b = c;
  } else if (h < 300) {
    r = x; g = 0; b = c;
  } else {
    r = c; g = 0; b = x;
  }

  return [
    Math.round((r + m) * 255),
    Math.round((g + m) * 255),
    Math.round((b + m) * 255),
  ];
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const d = max - min;
  let h = 0;
  const l = (max + min) / 2;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));

  if (d !== 0) {
    if (max === rn) h = ((gn - bn) / d) % 6;
    else if (max === gn) h = (bn - rn) / d + 2;
    else h = (rn - gn) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }

  return [Math.round(h), Math.round(s * 100), Math.round(l * 100)];
}

function toHex(n: number): string {
  return clamp(Math.round(n), 0, 255).toString(16).padStart(2, '0');
}

export function hexToRgbString(hex: string): string {
  const clean = hex.replace('#', '').trim();
  if (/^[0-9a-f]{3}$/i.test(clean)) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    return `${r}, ${g}, ${b}`;
  }
  if (/^[0-9a-f]{6}$/i.test(clean)) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    return `${r}, ${g}, ${b}`;
  }
  return '232, 111, 81';
}

/**
 * 服务端/边缘安全色域映射：
 * - Saturation 固定校准在 60%~85%
 * - Lightness 固定校准在 55%~72%
 * 保证在 #08090b 纯黑背景下光晕通透，且深色按钮文字（#08090b）对比度达标。
 */
export function calibrateAccentColor(seedOrHex: string): { accentColor: string; accentRgb: string } {
  const input = (seedOrHex || '').trim();
  let h = 0;
  let s = 72;
  let l = 64;

  const hexMatch = /^#?([0-9a-f]{6})$/i.exec(input);
  if (hexMatch) {
    const hex = hexMatch[1];
    const r = parseInt(hex.slice(0, 2), 16);
    const g = parseInt(hex.slice(2, 4), 16);
    const b = parseInt(hex.slice(4, 6), 16);
    const [rawH, rawS, rawL] = rgbToHsl(r, g, b);
    h = rawH;
    s = clamp(rawS || 72, 60, 85);
    l = clamp(rawL || 64, 55, 72);
  } else {
    let hash = 2166136261;
    for (let i = 0; i < input.length; i += 1) {
      hash ^= input.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    const u = hash >>> 0;
    h = u % 360;
    s = 60 + ((u >>> 8) % 26); // 60% ~ 85%
    l = 55 + ((u >>> 16) % 18); // 55% ~ 72%
  }

  const [r, g, b] = hslToRgb(h, s, l);
  return {
    accentColor: `#${toHex(r)}${toHex(g)}${toHex(b)}`,
    accentRgb: `${r}, ${g}, ${b}`,
  };
}

export function toSiliconImageProxy(url?: string): string {
  if (!url) return '';
  if (url.startsWith('/api/')) return url;
  if (/^https?:\/\//i.test(url)) {
    const safe = url.replace(/^http:\/\//i, 'https://');
    return `/api/img?url=${encodeURIComponent(safe)}`;
  }
  return url;
}

export function toSiliconMovie(item: CatalogItem & { accentColor?: string; accentRgb?: string }): SiliconMovieItem {
  const calibrated = calibrateAccentColor(item.accentColor || item.a || item.t || String(item.id));
  return {
    id: item.id,
    title: item.t,
    year: item.y || 0,
    date: item.d || (item.y ? String(item.y) : ''),
    rating: item.r || 0,
    type: item.ty || '电影',
    poster: toSiliconImageProxy(item.poster),
    backdrop: toSiliconImageProxy(item.backdrop || ''),
    overview: item.w || '',
    aiIntro: item.ai || item.w || '',
    accentColor: calibrated.accentColor,
    accentRgb: item.accentRgb || calibrated.accentRgb,
    logo: item.logo || undefined,
  };
}

/**
 * 解析苹果 CMS vod_play_from 与 vod_play_url：
 * - $$$ 分隔不同播放线路
 * - # 分隔剧集，$ 分隔剧集名与播放地址
 * - 优先把包含 .m3u8 的线路排在前面
 */
export function parseSiliconPlayLines(playUrl: string, playFrom = ''): SiliconPlayLine[] {
  if (!playUrl) return [];
  const groupNames = playFrom ? playFrom.split('$$$').map((s) => s.trim()) : [];
  const rawGroups = playUrl.split('$$$');

  const lines: SiliconPlayLine[] = rawGroups
    .map((group, idx) => {
      const episodes: SiliconEpisode[] = group
        .split('#')
        .map((ep, epIdx) => {
          const trimmed = ep.trim();
          if (!trimmed) return null;
          const dollar = trimmed.indexOf('$');
          if (dollar > 0) {
            const name = trimmed.slice(0, dollar).trim() || `第${epIdx + 1}集`;
            const url = trimmed.slice(dollar + 1).trim();
            if (!/^https?:\/\//i.test(url)) return null;
            return { name, url };
          }
          if (/^https?:\/\//i.test(trimmed)) {
            return { name: `第${epIdx + 1}集`, url: trimmed };
          }
          return null;
        })
        .filter((e): e is SiliconEpisode => e !== null);

      const isM3u8 = episodes.some((ep) => /\.m3u8(\?|$)/i.test(ep.url) || ep.url.includes('.m3u8'));
      const rawName = groupNames[idx] || (isM3u8 ? `HLS 线路 ${idx + 1}` : `线路 ${idx + 1}`);
      return {
        name: rawName,
        isM3u8,
        episodes,
      };
    })
    .filter((line) => line.episodes.length > 0);

  return lines.sort((a, b) => Number(b.isM3u8) - Number(a.isM3u8));
}
