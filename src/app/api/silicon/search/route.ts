import { NextResponse } from 'next/server';
import {
  cmsRequestHeaders,
  filterAdultResults,
  normalizeTitle,
} from '@/lib/cms-parser';
import {
  getSourceHealth,
  isShortDramaRaw,
  orderSourcesByHealth,
  parsePlayRoutes,
  recordSourceFailure,
  recordSourceSuccess,
  type CleanedPlayRoute,
} from '@/lib/cms-routes';
import { getEnvSources } from '@/lib/env-sources';
import { fetchUpstream } from '@/lib/fetch-utils';
import {
  calibrateAccentColor,
  toSiliconImageProxy,
  type SiliconSearchItem,
} from '@/lib/silicon';
import { checkUpstreamAllowed } from '@/lib/ssrf';
import type { SourceConfig } from '@/lib/types';

export const runtime = 'nodejs';

const SOURCE_TIMEOUT_MS = 5500;
const CLOUDFLARE_CONTEXT = Symbol.for('__cloudflare-context__');

type KvNamespace = {
  get(key: string, options: { type: 'text' }): Promise<string | null>;
};

interface RawVodItem {
  vod_id?: string | number;
  vod_name?: string;
  vod_sub?: string;
  vod_pic?: string;
  type_name?: string;
  vod_year?: string;
  vod_area?: string;
  vod_remarks?: string;
  vod_actor?: string;
  vod_director?: string;
  vod_duration?: string | number;
  vod_play_from?: string;
  vod_play_url?: string;
}

export interface SiliconSourceHit {
  sourceKey: string;
  sourceName: string;
  sourceUrl: string;
  vodId: string;
  title: string;
  subTitle?: string;
  year: string;
  area: string;
  typeName: string;
  poster: string;
  remarks: string;
  actor?: string;
  director?: string;
  durationMinutes?: number;
  episodeCount: number;
  hasDirectRoute: boolean;
  emaLatencyMs?: number;
  routes: CleanedPlayRoute[];
}

function parseDurationMinutes(raw?: string | number): number | undefined {
  if (raw === undefined || raw === null) return undefined;
  const s = String(raw).trim();
  const m = /(\d+)/.exec(s);
  if (!m) return undefined;
  const n = Number(m[1]);
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

function parseSourceArray(raw: string): SourceConfig[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const out: SourceConfig[] = [];
    parsed.forEach((item, idx) => {
      if (typeof item !== 'object' || item === null) return;
      const rec = item as Record<string, unknown>;
      const name = typeof rec.name === 'string' ? rec.name.trim() : '';
      const url = typeof rec.url === 'string' ? rec.url.trim().replace(/\/+$/, '') : '';
      if (!name || !/^https?:\/\//i.test(url)) return;
      out.push({
        key: typeof rec.key === 'string' && rec.key.trim() ? rec.key.trim() : `silicon_${idx}`,
        name,
        url,
        detail: typeof rec.detail === 'string' ? rec.detail.trim() : undefined,
        isAdult: rec.isAdult === true,
      });
    });
    return out;
  } catch {
    return [];
  }
}

async function resolveSiliconSources(): Promise<SourceConfig[]> {
  const byUrl = new Map<string, SourceConfig>();
  const addAll = (list: SourceConfig[]) => {
    for (const s of list) {
      if (!byUrl.has(s.url)) byUrl.set(s.url, s);
    }
  };

  if (process.env.SILICON_SOURCES) {
    addAll(parseSourceArray(process.env.SILICON_SOURCES));
  }
  addAll(getEnvSources());

  try {
    const ctx = (globalThis as Record<symbol, { env?: Record<string, unknown> } | undefined>)[CLOUDFLARE_CONTEXT];
    const kv = ctx?.env?.LIBRETV_DATA as KvNamespace | undefined;
    if (kv && typeof kv.get === 'function') {
      for (const key of ['silicon_sources.json', 'shared-sources.json']) {
        const raw = await kv.get(key, { type: 'text' }).catch(() => null);
        if (raw) {
          addAll(parseSourceArray(raw));
        }
      }
    }
  } catch {
    /* 非 Workers 环境忽略 KV */
  }

  return Array.from(byUrl.values()).slice(0, 30);
}

async function searchSingleSource(source: SourceConfig, wd: string): Promise<SiliconSourceHit[]> {
  const verdict = await checkUpstreamAllowed(source.url);
  if (!verdict.ok) return [];

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SOURCE_TIMEOUT_MS);
  const start = Date.now();

  try {
    const base = source.url.replace(/\/+$/, '');
    const sep = base.includes('?') ? '&' : '?';
    const api = `${base}${sep}ac=videolist&wd=${encodeURIComponent(wd)}&pg=1`;
    const res = await fetchUpstream(api, {
      timeoutMs: SOURCE_TIMEOUT_MS,
      headers: cmsRequestHeaders(),
      signal: controller.signal,
    });
    const elapsed = Date.now() - start;
    if (!res.ok) {
      recordSourceFailure(source.key, elapsed, SOURCE_TIMEOUT_MS);
      return [];
    }

    const data = (await res.json()) as { list?: RawVodItem[] | null };
    if (!data || !Array.isArray(data.list)) {
      recordSourceFailure(source.key, elapsed, SOURCE_TIMEOUT_MS);
      return [];
    }

    recordSourceSuccess(source.key, elapsed);
    const emaLatencyMs = getSourceHealth(source.key)?.emaLatencyMs ?? elapsed;
    const filterShortDrama = process.env.SILICON_FILTER_SHORT_DRAMA !== 'false';

    return data.list
      .map((vod): SiliconSourceHit | null => {
        const title = String(vod.vod_name || '').trim();
        if (!title) return null;
        const typeName = String(vod.type_name || '').trim();
        if (filterShortDrama && isShortDramaRaw(typeName, title)) return null;

        const routes = parsePlayRoutes(
          String(vod.vod_play_url || ''),
          String(vod.vod_play_from || '')
        );
        if (routes.length === 0) return null;

        const episodeCount = routes.reduce((max, r) => Math.max(max, r.episodes.length), 0);
        const hasDirectRoute = routes.some((r) => r.isDirect);

        return {
          sourceKey: source.key,
          sourceName: source.name,
          sourceUrl: source.url,
          vodId: String(vod.vod_id ?? ''),
          title,
          subTitle: String(vod.vod_sub || '').trim() || undefined,
          year: String(vod.vod_year || '').trim(),
          area: String(vod.vod_area || '').trim(),
          typeName,
          poster: vod.vod_pic ? toSiliconImageProxy(String(vod.vod_pic).trim()) : '',
          remarks: String(vod.vod_remarks || '').trim(),
          actor: String(vod.vod_actor || '').trim() || undefined,
          director: String(vod.vod_director || '').trim() || undefined,
          durationMinutes: parseDurationMinutes(vod.vod_duration),
          episodeCount,
          hasDirectRoute,
          emaLatencyMs,
          routes,
        };
      })
      .filter((item): item is SiliconSourceHit => item !== null);
  } catch {
    recordSourceFailure(source.key, Date.now() - start, SOURCE_TIMEOUT_MS);
    return [];
  } finally {
    clearTimeout(timer);
  }
}

export async function GET(req: Request) {
  const params = new URL(req.url).searchParams;
  const wd = params.get('wd')?.trim() || '';
  if (!wd || wd.length > 100) {
    return NextResponse.json({ error: '缺少有效的搜索关键词 wd' }, { status: 400 });
  }

  const sources = orderSourcesByHealth(await resolveSiliconSources());
  if (sources.length === 0) {
    return NextResponse.json({ wd, total: 0, sourceCount: 0, items: [], rawHits: [] });
  }

  const settled = await Promise.allSettled(sources.map((src) => searchSingleSource(src, wd)));
  const allHits = settled.flatMap((r) => (r.status === 'fulfilled' ? r.value : []));

  const filterAdult = process.env.DEFAULT_YELLOW_FILTER !== 'false';
  const cleanHits = filterAdultResults(allHits, filterAdult);

  // 向后兼容的片名聚合列表 items（供首页搜索页直接消费）
  const grouped = new Map<string, SiliconSearchItem>();
  for (const hit of cleanHits) {
    const key = normalizeTitle(hit.title) || hit.title;
    const existing = grouped.get(key);
    const taggedLines = hit.routes.map((line) => ({
      name: `${hit.sourceName} · ${line.name}`,
      isM3u8: line.isM3u8,
      episodes: line.episodes,
    }));

    if (!existing) {
      const calibrated = calibrateAccentColor(hit.title);
      grouped.set(key, {
        title: hit.title,
        year: hit.year,
        area: hit.area,
        typeName: hit.typeName,
        poster: hit.poster,
        remarks: hit.remarks,
        lines: taggedLines.sort((a, b) => Number(b.isM3u8) - Number(a.isM3u8)),
        sources: [
          {
            sourceKey: hit.sourceKey,
            sourceName: hit.sourceName,
            vodId: hit.vodId,
            remarks: hit.remarks || undefined,
          },
        ],
        accentColor: calibrated.accentColor,
        accentRgb: calibrated.accentRgb,
      });
    } else {
      if (!existing.poster && hit.poster) existing.poster = hit.poster;
      if (!existing.year && hit.year) existing.year = hit.year;
      if (!existing.area && hit.area) existing.area = hit.area;
      if (!existing.remarks && hit.remarks) existing.remarks = hit.remarks;
      existing.lines.push(...taggedLines);
      existing.lines.sort((a, b) => Number(b.isM3u8) - Number(a.isM3u8));
      if (!existing.sources.some((s) => s.sourceKey === hit.sourceKey && s.vodId === hit.vodId)) {
        existing.sources.push({
          sourceKey: hit.sourceKey,
          sourceName: hit.sourceName,
          vodId: hit.vodId,
          remarks: hit.remarks || undefined,
        });
      }
    }
  }

  const exact = normalizeTitle(wd);
  const items = Array.from(grouped.values()).sort((a, b) => {
    const ae = normalizeTitle(a.title) === exact ? 0 : 1;
    const be = normalizeTitle(b.title) === exact ? 0 : 1;
    if (ae !== be) return ae - be;
    return b.lines.length - a.lines.length;
  });

  return NextResponse.json(
    { wd, total: items.length, sourceCount: sources.length, items, rawHits: cleanHits },
    { headers: { 'Cache-Control': 'public, max-age=180' } }
  );
}
