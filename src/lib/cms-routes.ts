/**
 * 苹果 CMS 播放线路清洗、直链评分与源站健康度 EMA 调度模块。
 * 移植自 SOURCE_MATCHING_AND_PLAYBACK_SPEC.md §3。
 */

import type { SiliconEpisode, SiliconPlayLine } from './silicon';

export interface SourceHealth {
  emaLatencyMs: number;
  failCount: number;
  cooldownUntil: number;
}

const SOURCE_COOLDOWN_FAIL_THRESHOLD = 5;
const SOURCE_COOLDOWN_MS = 2 * 60 * 1000;

const sourceHealthMap = new Map<string, SourceHealth>();

export function recordSourceSuccess(sourceKey: string, latencyMs: number): void {
  const prev = sourceHealthMap.get(sourceKey);
  const clamped = Math.max(0, Math.round(latencyMs));
  const emaLatencyMs = prev?.emaLatencyMs
    ? Math.round(prev.emaLatencyMs * 0.6 + clamped * 0.4)
    : clamped;
  sourceHealthMap.set(sourceKey, {
    emaLatencyMs,
    failCount: 0,
    cooldownUntil: 0,
  });
}

export function recordSourceFailure(
  sourceKey: string,
  elapsedMs: number,
  timeoutMs: number
): void {
  // 慢节点豁免：请求超时不计入冷却，避免网络波动误杀优质慢源
  if (timeoutMs > 0 && elapsedMs >= timeoutMs - 300) return;

  const prev = sourceHealthMap.get(sourceKey) || {
    emaLatencyMs: 0,
    failCount: 0,
    cooldownUntil: 0,
  };
  const failCount = prev.failCount + 1;
  const cooldownUntil =
    failCount >= SOURCE_COOLDOWN_FAIL_THRESHOLD ? Date.now() + SOURCE_COOLDOWN_MS : 0;
  sourceHealthMap.set(sourceKey, {
    emaLatencyMs: prev.emaLatencyMs,
    failCount,
    cooldownUntil,
  });
}

export function getSourceHealth(sourceKey: string): SourceHealth | undefined {
  return sourceHealthMap.get(sourceKey);
}

export function orderSourcesByHealth<T extends { key: string }>(sources: T[]): T[] {
  const now = Date.now();
  const active: T[] = [];
  const cooling: T[] = [];

  for (const s of sources) {
    const h = sourceHealthMap.get(s.key);
    if (h && h.cooldownUntil > now) cooling.push(s);
    else active.push(s);
  }

  const byLatency = (a: T, b: T) => {
    const la = sourceHealthMap.get(a.key)?.emaLatencyMs ?? 99999;
    const lb = sourceHealthMap.get(b.key)?.emaLatencyMs ?? 99999;
    return la - lb;
  };

  active.sort(byLatency);
  cooling.sort(byLatency);

  // 若全部源都在冷却中，降级为全量按延迟重试
  return active.length > 0 ? [...active, ...cooling] : cooling;
}

export function isDirectMediaUrl(url: string): boolean {
  return /\.(?:m3u8|mp4|flv|mpd|mov|ts)(?:\?|#|$)/i.test((url || '').trim());
}

export function isSuspectedWebUrl(url: string): boolean {
  const clean = (url || '').trim();
  if (!clean || isDirectMediaUrl(clean)) return false;
  return (
    /\.(?:html|htm)(?:\?|#|$)/i.test(clean) ||
    /\/share\/|\/jiexi|jx=|parse\?url=|player\/\?url=/i.test(clean)
  );
}

const SHORT_DRAMA_RE =
  /短剧|微短剧|竖屏短剧|爽剧|爽文|反转爽|女频|男频|恋爱短剧|都市短剧|古装短剧|脑洞短剧|有声动漫/;

export function isShortDramaRaw(typeName?: string, vodName?: string): boolean {
  return SHORT_DRAMA_RE.test(`${typeName || ''} ${vodName || ''}`);
}

export function scorePlayRoute(name: string, episodes: SiliconEpisode[]): number {
  if (episodes.length === 0) return -999;
  const sample = episodes[0].url;
  const lowerName = (name || '').toLowerCase();
  const lowerUrl = sample.toLowerCase();

  let score = 0;
  if (isSuspectedWebUrl(sample)) score -= 100;
  else if (/\.m3u8(?:\?|#|$)/i.test(sample)) score += 100;
  else if (/\.mp4(?:\?|#|$)/i.test(sample)) score += 90;
  else if (isDirectMediaUrl(sample)) score += 60;
  else if (lowerUrl.includes('m3u8')) score += 50;

  if (lowerName.includes('m3u8')) score += 20;
  else if (lowerName.includes('mp4') || lowerName.includes('直连')) score += 15;
  return score;
}

export interface CleanedPlayRoute extends SiliconPlayLine {
  isDirect: boolean;
  isWeb: boolean;
  routeScore: number;
}

export function parsePlayRoutes(playUrl: string, playFrom = ''): CleanedPlayRoute[] {
  if (!playUrl) return [];
  const groupNames = playFrom ? playFrom.split('$$$').map((s) => s.trim()) : [];
  const rawGroups = playUrl.split('$$$');

  const routes: CleanedPlayRoute[] = rawGroups
    .map((group, idx) => {
      const episodes: SiliconEpisode[] = group
        .split('#')
        .map((ep, epIdx) => {
          const trimmed = ep.trim();
          if (!trimmed) return null;
          const dollar = trimmed.indexOf('$');
          const rawName = dollar > 0 ? trimmed.slice(0, dollar).trim() : `第${epIdx + 1}集`;
          const rawUrl = (dollar > 0 ? trimmed.slice(dollar + 1) : trimmed).split('|')[0].trim();
          if (!/^https?:\/\//i.test(rawUrl)) return null;
          return { name: rawName || `第${epIdx + 1}集`, url: rawUrl };
        })
        .filter((e): e is SiliconEpisode => e !== null);

      const sampleUrl = episodes[0]?.url || '';
      const isWeb = isSuspectedWebUrl(sampleUrl);
      const isM3u8 = episodes.some((ep) => /\.m3u8(?:\?|#|$)/i.test(ep.url) || ep.url.includes('.m3u8'));
      const isDirect = !isWeb && episodes.some((ep) => isDirectMediaUrl(ep.url) || ep.url.includes('.m3u8'));
      const name = groupNames[idx] || (isM3u8 ? `HLS 线路 ${idx + 1}` : `线路 ${idx + 1}`);
      const routeScore = scorePlayRoute(name, episodes);

      return { name, isM3u8, isDirect, isWeb, routeScore, episodes };
    })
    .filter((r) => r.episodes.length > 0);

  // 若同源内已存在至少一条非网页直链线路，自动剔除网页播放页线路
  const hasDirect = routes.some((r) => !r.isWeb);
  const filtered = hasDirect ? routes.filter((r) => !r.isWeb) : routes;
  return filtered.sort((a, b) => b.routeScore - a.routeScore);
}
