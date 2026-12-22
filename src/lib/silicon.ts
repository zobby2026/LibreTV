import type { CatalogItem } from './catalog';

export interface SiliconMovieItem {
  id: string | number;
  title: string;
  originalName?: string;
  year: number;
  date: string;
  rating: number;
  type: string;
  poster: string;
  backdrop?: string;
  heroPoster?: string;
  logo?: string;
  overview: string;
  aiIntro: string;
  accentColor: string;
  accentRgb: string;
  ratings?: SiliconRatings;
}

export interface SiliconBoard {
  id: string;
  name: string;
  sub: string;
  items: SiliconMovieItem[];
}

export interface SiliconHomePayload {
  updated_at: string;
  source: 'yingxia' | 'douban' | 'catalog';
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

export interface SiliconRatings {
  douban?: { rating: number; votes?: number };
  bangumi?: { rating: number; votes?: number };
  imdb?: { rating: number; votes?: number };
  trakt?: { rating: number; votes?: number };
  letterboxd?: { rating: number; votes?: number };
  metascore?: number;
  rottenTomatoes?: {
    critics?: number;
    criticsState?: string;
    audience?: number;
    audienceState?: string;
  };
}

export interface SiliconCastMember {
  id: string;
  name: string;
  role: string;
  profileProxy: string;
  profileDirect: string;
}

export interface SiliconStudio {
  id: string;
  kind: string;
  name: string;
  logoProxy: string;
  logoDirect: string;
}

export interface SiliconTrailerRef {
  site: string;
  key: string;
}

export interface SiliconSeasonInfo {
  seasonNumber: number;
  name: string;
  episodeCount: number;
  airDate: string;
}

export interface SiliconMovieDetails {
  id: string;
  type: 'movie' | 'tv';
  imdbID: string;
  title: string;
  originalName: string;
  otherNames: string[];
  isVariety: boolean;
  seasons: SiliconSeasonInfo[];
  episodeCount: number;
  totalEpisodeCount: number;
  tagline: string;
  overview: string;
  rating: number;
  voteCount: number;
  year: number;
  releaseDate: string;
  runtime: number;
  genres: string[];
  countries: string[];
  status: string;
  logo: string;
  logoProxy: string;
  logoDirect: string;
  heroPoster: string;
  heroPosterProxy: string;
  heroPosterDirect: string;
  backdrop: string;
  backdropProxy: string;
  backdropDirect: string;
  poster: string;
  posterProxy: string;
  posterDirect: string;
  stills: { proxyUrl: string; directUrl: string }[];
  trailer: SiliconTrailerRef | null;
  cast: SiliconCastMember[];
  crew: SiliconCastMember[];
  studios: SiliconStudio[];
  ratings: SiliconRatings;
  link: string;
  source: 'yingxia-tmdb' | 'none';
}

function normalizeMetaWorkerOrigin(raw?: string): string {
  const clean = (raw || '').trim().replace(/\/+$/, '');
  if (!clean) return 'https://tmdb.zobby.dpdns.org';
  return clean.replace(/\/v1$/i, '');
}

export const YINGXIA_TMDB_ENDPOINT = normalizeMetaWorkerOrigin(
  process.env.NEXT_PUBLIC_META_WORKER_URL
);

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

export function buildYingxiaCatalogUrl(feed: string, page = 1, language = 'zh-CN'): string {
  const params = new URLSearchParams({
    feed,
    page: String(page),
    language,
  });
  return `${YINGXIA_TMDB_ENDPOINT}/v1/catalog?${params.toString()}`;
}

export function buildYingxiaMetaSearchUrl(query: string, language = 'zh-CN'): string {
  const params = new URLSearchParams({
    q: query,
    language,
  });
  return `${YINGXIA_TMDB_ENDPOINT}/v1/search?${params.toString()}`;
}

export function buildYingxiaNetworkCatalogUrl(
  networkId: number,
  page = 1,
  language = 'zh-CN'
): string {
  const params = new URLSearchParams({
    mode: 'discover',
    kind: 'tv',
    networks: String(networkId),
    page: String(page),
    language,
  });
  return `${YINGXIA_TMDB_ENDPOINT}/v1/catalog/search?${params.toString()}`;
}

/**
 * MetadataProxy 图片中继映射：
 * - 默认走 Worker 中继 `${YINGXIA_TMDB_ENDPOINT}/v1/proxy/images.tmdb.org/t/p/...`
 * - 同时返回 directUrl，方便中继不通时前端自动回退直连
 */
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

function toTmdbImageUrl(raw: unknown, size: 'w185' | 'w300' | 'w500' | 'w780' | 'w1280' = 'w500'): string {
  if (typeof raw !== 'string') return '';
  const s = raw.trim();
  if (!s) return '';
  if (/^https?:\/\//i.test(s) || s.startsWith('/v1/proxy/')) return s;
  if (s.startsWith('/')) return `https://images.tmdb.org/t/p/${size}${s}`;
  return '';
}

function parseRatings(raw: unknown): SiliconRatings {
  if (!raw || typeof raw !== 'object') return {};
  const r = raw as Record<string, unknown>;
  const num = (v: unknown) => {
    const n = Number(v);
    return Number.isFinite(n) ? n : undefined;
  };
  const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined);
  const parseSite = (entry: unknown) => {
    if (!entry || typeof entry !== 'object') return undefined;
    const o = entry as Record<string, unknown>;
    const rating = num(o.rating ?? o.score);
    if (rating === undefined || rating <= 0) return undefined;
    return { rating, votes: num(o.votes ?? o.count) };
  };

  const out: SiliconRatings = {};
  const douban = parseSite(r.douban);
  const bangumi = parseSite(r.bangumi);
  const imdb = parseSite(r.imdb);
  const trakt = parseSite(r.trakt);
  const letterboxd = parseSite(r.letterboxd);
  if (douban) out.douban = douban;
  if (bangumi) out.bangumi = bangumi;
  if (imdb) out.imdb = imdb;
  if (trakt) out.trakt = trakt;
  if (letterboxd) out.letterboxd = letterboxd;

  const meta = num(r.metascore);
  if (meta !== undefined && meta > 0) out.metascore = Math.round(meta);

  if (r.rottenTomatoes && typeof r.rottenTomatoes === 'object') {
    const rt = r.rottenTomatoes as Record<string, unknown>;
    const critics = num(rt.critics);
    const audience = num(rt.audience);
    if (critics !== undefined || audience !== undefined) {
      out.rottenTomatoes = {
        critics,
        criticsState: str(rt.criticsState),
        audience,
        audienceState: str(rt.audienceState),
      };
    }
  }
  return out;
}

function parsePeople(raw: unknown, limit: number): SiliconCastMember[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((entry, idx) => {
      if (!entry || typeof entry !== 'object') return null;
      const item = entry as Record<string, unknown>;
      const name = typeof item.name === 'string' ? item.name.trim() : '';
      if (!name) return null;
      const role =
        (typeof item.role === 'string' && item.role.trim()) ||
        (typeof item.character === 'string' && item.character.trim()) ||
        (typeof item.job === 'string' && item.job.trim()) ||
        '';
      const profileRaw = toTmdbImageUrl(item.profile ?? item.profile_path ?? item.avatar, 'w185');
      const profileUrls = toMetadataProxyUrl(profileRaw);
      return {
        id: String(item.id ?? `${idx}-${name}`),
        name,
        role,
        profileProxy: profileUrls.proxyUrl,
        profileDirect: profileUrls.directUrl,
      };
    })
    .filter((p): p is SiliconCastMember => p !== null)
    .slice(0, limit);
}

/**
 * 归一化映匣 Worker GET /v1/details?type=...&id=...&language=zh-CN&v=5 完整返回结构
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

  const title = str(obj.name) || str(obj.title);
  const originalName = str(obj.originalName) || str(obj.original_name);
  const otherNames = Array.isArray(obj.otherNames)
    ? obj.otherNames.map((n) => str(n)).filter(Boolean).slice(0, 20)
    : [];
  const tagline = str(obj.tagline);
  const overview = str(obj.overview);
  const ratingRaw = obj.rating ?? obj.vote_average;
  const rating = Math.max(0, Math.min(10, Number(num(ratingRaw).toFixed(1))));
  const voteCount = Math.max(0, Math.round(num(obj.voteCount ?? obj.vote_count)));
  const releaseDate = str(obj.date) || str(obj.release_date) || str(obj.first_air_date);
  const year = num(obj.year) || Number(releaseDate.slice(0, 4)) || 0;
  const runtime = Math.round(num(obj.runtime));
  const imdbID = str(obj.imdbID) || str(obj.imdb_id);
  const status = str(obj.status);
  const link = str(obj.link);

  const genres = Array.isArray(obj.genres)
    ? obj.genres
        .map((g) => (typeof g === 'string' ? g.trim() : str((g as Record<string, unknown>)?.name)))
        .filter(Boolean)
        .slice(0, 6)
    : [];

  const countries = Array.isArray(obj.countries)
    ? obj.countries.map((c) => str(c)).filter(Boolean).slice(0, 4)
    : [];

  const logo = toTmdbImageUrl(obj.logo, 'w500');
  const logoUrls = toMetadataProxyUrl(logo);

  const heroPoster = toTmdbImageUrl(obj.heroPoster, 'w780');
  const heroPosterUrls = toMetadataProxyUrl(heroPoster);

  const backdrop = toTmdbImageUrl(obj.backdrop ?? obj.backdrop_path, 'w1280');
  const backdropUrls = toMetadataProxyUrl(backdrop);

  const poster = toTmdbImageUrl(obj.poster ?? obj.poster_path, 'w500');
  const posterUrls = toMetadataProxyUrl(poster);

  const stills = Array.isArray(obj.stills)
    ? obj.stills
        .map((s) => toTmdbImageUrl(s, 'w780'))
        .filter(Boolean)
        .slice(0, 8)
        .map((u) => toMetadataProxyUrl(u))
    : [];

  let trailer: SiliconTrailerRef | null = null;
  if (obj.trailer && typeof obj.trailer === 'object') {
    const t = obj.trailer as Record<string, unknown>;
    const key = str(t.key);
    const site = str(t.site);
    if (key) trailer = { site: site || 'IMDb', key };
  } else if (imdbID && /^tt\d+$/.test(imdbID)) {
    trailer = { site: 'IMDb', key: imdbID };
  }

  const cast = parsePeople(obj.cast, 16);
  const crew = parsePeople(obj.crew, 6);

  const studios: SiliconStudio[] = Array.isArray(obj.studios)
    ? obj.studios
        .map((entry, idx) => {
          if (!entry || typeof entry !== 'object') return null;
          const s = entry as Record<string, unknown>;
          const name = str(s.name);
          if (!name) return null;
          const logoRaw = toTmdbImageUrl(s.logo, 'w300');
          const logoMap = toMetadataProxyUrl(logoRaw);
          return {
            id: String(s.id ?? `${idx}-${name}`),
            kind: str(s.kind) || 'company',
            name,
            logoProxy: logoMap.proxyUrl,
            logoDirect: logoMap.directUrl,
          };
        })
        .filter((s): s is SiliconStudio => s !== null)
        .slice(0, 6)
    : [];

  const ratings = parseRatings(obj.ratings);
  const genreIds = Array.isArray(obj.genreIDs)
    ? obj.genreIDs.map((g) => Number(g)).filter((n) => Number.isFinite(n))
    : Array.isArray(obj.genreItems)
      ? obj.genreItems
          .map((g) => Number((g as Record<string, unknown>)?.id))
          .filter((n) => Number.isFinite(n))
      : [];
  const isVariety =
    genreIds.includes(10764) ||
    genreIds.includes(10767) ||
    genres.some((g) => /综艺|真人秀|脱口秀|Reality|Talk/i.test(g));

  const seasonsRaw = Array.isArray(obj.seasons) ? obj.seasons : [];
  const seasons: SiliconSeasonInfo[] = seasonsRaw
    .map((entry) => {
      if (!entry || typeof entry !== 'object') return null;
      const s = entry as Record<string, unknown>;
      const seasonNumber = Math.round(num(s.seasonNumber ?? s.season_number));
      const episodeCount = Math.round(num(s.episodeCount ?? s.episode_count));
      if (seasonNumber <= 0 || episodeCount <= 0) return null;
      return {
        seasonNumber,
        name: str(s.name),
        episodeCount,
        airDate: str(s.airDate ?? s.air_date),
      };
    })
    .filter((s): s is SiliconSeasonInfo => s !== null);

  const totalEpisodeCount = seasons.reduce((sum, s) => sum + s.episodeCount, 0);
  const episodeCount = Math.round(num(obj.episodeCount ?? obj.number_of_episodes)) || seasons[0]?.episodeCount || 0;

  const hasData = Boolean(
    title || overview || logo || heroPoster || rating > 0 || cast.length > 0 || Object.keys(ratings).length > 0
  );

  return {
    id: String(id),
    type,
    imdbID,
    title,
    originalName,
    otherNames,
    isVariety,
    seasons,
    episodeCount,
    totalEpisodeCount,
    tagline,
    overview,
    rating,
    voteCount,
    year,
    releaseDate,
    runtime,
    genres,
    countries,
    status,
    logo,
    logoProxy: logoUrls.proxyUrl,
    logoDirect: logoUrls.directUrl,
    heroPoster,
    heroPosterProxy: heroPosterUrls.proxyUrl,
    heroPosterDirect: heroPosterUrls.directUrl,
    backdrop,
    backdropProxy: backdropUrls.proxyUrl,
    backdropDirect: backdropUrls.directUrl,
    poster,
    posterProxy: posterUrls.proxyUrl,
    posterDirect: posterUrls.directUrl,
    stills,
    trailer,
    cast,
    crew,
    studios,
    ratings,
    link,
    source: hasData ? 'yingxia-tmdb' : 'none',
  };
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
  return '219, 166, 74';
}

export function calibrateAccentColor(seedOrHex: string): { accentColor: string; accentRgb: string } {
  const input = (seedOrHex || '').trim();
  let h = 0;
  let s = 68;
  let l = 58;

  const hexMatch = /^#?([0-9a-f]{6})$/i.exec(input);
  if (hexMatch) {
    const hex = hexMatch[1];
    const r = parseInt(hex.slice(0, 2), 16);
    const g = parseInt(hex.slice(2, 4), 16);
    const b = parseInt(hex.slice(4, 6), 16);
    const [rawH, rawS, rawL] = rgbToHsl(r, g, b);
    h = rawH;
    s = clamp(rawS || 68, 55, 82);
    l = clamp(rawL || 58, 50, 68);
  } else {
    let hash = 2166136261;
    for (let i = 0; i < input.length; i += 1) {
      hash ^= input.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    const u = hash >>> 0;
    h = u % 360;
    s = 55 + ((u >>> 8) % 28);
    l = 50 + ((u >>> 16) % 19);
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
