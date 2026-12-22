import { NextResponse } from 'next/server';
import { withEdgeCache } from '@/lib/edge-cache';
import { fetchUpstream } from '@/lib/fetch-utils';
import { toMetadataProxyUrl, YINGXIA_TMDB_ENDPOINT } from '@/lib/silicon';

export const runtime = 'nodejs';

const THIRTY_MINUTES = 1800;

export interface SiliconEpisodeMeta {
  number: number;
  name: string;
  overview: string;
  airDate: string;
  runtime: number;
  stillProxy: string;
  stillDirect: string;
}

export interface SiliconSeasonPayload {
  id: string;
  seasonNumber: number;
  episodes: SiliconEpisodeMeta[];
  source: 'yingxia-season' | 'yingxia-details' | 'none';
}

function normalizeStillUrl(raw: unknown): { proxyUrl: string; directUrl: string } {
  if (typeof raw !== 'string') return { proxyUrl: '', directUrl: '' };
  const s = raw.trim();
  if (!s) return { proxyUrl: '', directUrl: '' };
  if (/^https?:\/\//i.test(s) || s.startsWith('/v1/proxy/')) {
    return toMetadataProxyUrl(s);
  }
  if (s.startsWith('/')) {
    return toMetadataProxyUrl(`/v1/proxy/images.tmdb.org/t/p/w500${s}`);
  }
  return { proxyUrl: '', directUrl: '' };
}

function normalizeEpisodes(rawList: unknown): SiliconEpisodeMeta[] {
  if (!Array.isArray(rawList)) return [];
  const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
  const num = (v: unknown) => {
    const n = Number(v);
    return Number.isFinite(n) ? n : 0;
  };

  return rawList
    .map((entry) => {
      if (!entry || typeof entry !== 'object') return null;
      const e = entry as Record<string, unknown>;
      const number = Math.round(num(e.number ?? e.episodeNumber ?? e.episode_number));
      if (number <= 0) return null;
      const stillUrls = normalizeStillUrl(e.still ?? e.still_path ?? e.image ?? e.thumb);
      return {
        number,
        name: str(e.name ?? e.title),
        overview: str(e.overview ?? e.summary),
        airDate: str(e.airDate ?? e.air_date ?? e.date),
        runtime: Math.max(0, Math.round(num(e.runtime ?? e.duration))),
        stillProxy: stillUrls.proxyUrl,
        stillDirect: stillUrls.directUrl,
      };
    })
    .filter((x): x is SiliconEpisodeMeta => x !== null)
    .sort((a, b) => a.number - b.number);
}

/**
 * GET /api/silicon/season?id=1396&season=1&language=zh-CN
 * 代理映匣 Worker 分季剧集元数据（缩略图 still、简介 overview、播出日期 airDate、时长 runtime）。
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const id = url.searchParams.get('id')?.trim() || '';
  const seasonNumber = Math.max(1, Math.round(Number(url.searchParams.get('season') || 1) || 1));
  const language = url.searchParams.get('language')?.trim() || 'zh-CN';

  if (!/^\d+$/.test(id)) {
    const empty: SiliconSeasonPayload = { id: id || 'unknown', seasonNumber, episodes: [], source: 'none' };
    return NextResponse.json(empty, { status: 200 });
  }

  const cacheReq = new Request(req.url, { method: 'GET' });
  return withEdgeCache(cacheReq, THIRTY_MINUTES, async () => {
    const candidates: Array<{ endpoint: string; source: SiliconSeasonPayload['source'] }> = [
      {
        endpoint: `${YINGXIA_TMDB_ENDPOINT}/v1/season?${new URLSearchParams({
          id,
          season: String(seasonNumber),
          language,
        }).toString()}`,
        source: 'yingxia-season',
      },
      {
        endpoint: `${YINGXIA_TMDB_ENDPOINT}/v1/details?${new URLSearchParams({
          type: 'tv',
          id,
          season: String(seasonNumber),
          language,
          v: '5',
        }).toString()}`,
        source: 'yingxia-details',
      },
    ];

    for (const candidate of candidates) {
      try {
        const res = await fetchUpstream(candidate.endpoint, {
          timeoutMs: 6000,
          headers: {
            'User-Agent': 'Yingxia-Web/1.0',
            Accept: 'application/json',
          },
        });
        if (!res.ok) continue;
        const data = (await res.json()) as Record<string, unknown>;
        const rawEpisodes = Array.isArray(data?.episodes)
          ? data.episodes
          : Array.isArray((data?.season as Record<string, unknown> | undefined)?.episodes)
            ? (data.season as Record<string, unknown>).episodes
            : null;
        const episodes = normalizeEpisodes(rawEpisodes);
        if (episodes.length > 0) {
          const payload: SiliconSeasonPayload = {
            id,
            seasonNumber,
            episodes,
            source: candidate.source,
          };
          return NextResponse.json(payload, {
            status: 200,
            headers: {
              'Cache-Control': `public, max-age=${THIRTY_MINUTES}`,
            },
          });
        }
      } catch {
        /* 继续尝试回退接口 */
      }
    }

    const empty: SiliconSeasonPayload = { id, seasonNumber, episodes: [], source: 'none' };
    return NextResponse.json(empty, {
      status: 200,
      headers: {
        'Cache-Control': 'public, max-age=300',
      },
    });
  });
}
