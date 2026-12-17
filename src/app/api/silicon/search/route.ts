import { NextResponse } from 'next/server';
import {
  cmsRequestHeaders,
  filterAdultResults,
  filterRelevantResults,
  normalizeTitle,
} from '@/lib/cms-parser';
import { getEnvSources } from '@/lib/env-sources';
import { fetchUpstream } from '@/lib/fetch-utils';
import {
  calibrateAccentColor,
  parseSiliconPlayLines,
  toSiliconImageProxy,
  type SiliconPlayLine,
  type SiliconSearchItem,
} from '@/lib/silicon';
import { checkUpstreamAllowed } from '@/lib/ssrf';
import type { SourceConfig } from '@/lib/types';

export const runtime = 'nodejs';

const SOURCE_TIMEOUT_MS = 3000;
const CLOUDFLARE_CONTEXT = Symbol.for('__cloudflare-context__');

type KvNamespace = {
  get(key: string, options: { type: 'text' }): Promise<string | null>;
};

interface RawVodItem {
  vod_id?: string | number;
  vod_name?: string;
  vod_pic?: string;
  type_name?: string;
  vod_year?: string;
  vod_area?: string;
  vod_remarks?: string;
  vod_play_from?: string;
  vod_play_url?: string;
}

interface SourceHit {
  sourceKey: string;
  sourceName: string;
  vodId: string;
  title: string;
  year: string;
  area: string;
  typeName: string;
  poster: string;
  remarks: string;
  lines: SiliconPlayLine[];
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

  // 尝试读取 Cloudflare KV 绑定 LIBRETV_DATA 中的自定义源配置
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

async function searchSingleSource(source: SourceConfig, wd: string): Promise<SourceHit[]> {
  const verdict = await checkUpstreamAllowed(source.url);
  if (!verdict.ok) return [];

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SOURCE_TIMEOUT_MS);

  try {
    const api = `${source.url.replace(/\/+$/, '')}?ac=videolist&wd=${encodeURIComponent(wd)}&pg=1`;
    const res = await fetchUpstream(api, {
      timeoutMs: SOURCE_TIMEOUT_MS,
      headers: cmsRequestHeaders(),
      signal: controller.signal,
    });
    if (!res.ok) return [];
    const data = (await res.json()) as { list?: RawVodItem[] | null };
    if (!data || !Array.isArray(data.list)) return [];

    return data.list
      .map((vod): SourceHit => {
        const title = String(vod.vod_name || '').trim();
        const lines = parseSiliconPlayLines(
          String(vod.vod_play_url || ''),
          String(vod.vod_play_from || '')
        );
        return {
          sourceKey: source.key,
          sourceName: source.name,
          vodId: String(vod.vod_id ?? ''),
          title,
          year: String(vod.vod_year || '').trim(),
          area: String(vod.vod_area || '').trim(),
          typeName: String(vod.type_name || '').trim(),
          poster: vod.vod_pic ? toSiliconImageProxy(String(vod.vod_pic).trim()) : '',
          remarks: String(vod.vod_remarks || '').trim(),
          lines,
        };
      })
      .filter((item) => item.title.length > 0);
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

export async function GET(req: Request) {
  const wd = new URL(req.url).searchParams.get('wd')?.trim() || '';
  if (!wd || wd.length > 100) {
    return NextResponse.json({ error: '缺少有效的搜索关键词 wd' }, { status: 400 });
  }

  const sources = await resolveSiliconSources();
  if (sources.length === 0) {
    return NextResponse.json({ wd, total: 0, items: [] });
  }

  const settled = await Promise.allSettled(sources.map((src) => searchSingleSource(src, wd)));
  const rawHits = settled.flatMap((r) => (r.status === 'fulfilled' ? r.value : []));

  const filterAdult = process.env.DEFAULT_YELLOW_FILTER !== 'false';
  const cleanHits = filterRelevantResults(
    filterAdultResults(
      rawHits.map((h) => ({ ...h, name: h.title })),
      filterAdult
    ),
    wd
  );

  // 按片名归一化合并去重，聚合多条可用线路及剧集列表（优先 .m3u8 线路）
  const grouped = new Map<string, SiliconSearchItem>();
  for (const hit of cleanHits) {
    const key = normalizeTitle(hit.title) || hit.title;
    const existing = grouped.get(key);
    const taggedLines: SiliconPlayLine[] = hit.lines.map((line) => ({
      ...line,
      name: `${hit.sourceName} · ${line.name}`,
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
    { wd, total: items.length, items },
    { headers: { 'Cache-Control': 'public, max-age=180' } }
  );
}
