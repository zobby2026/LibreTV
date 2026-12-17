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
