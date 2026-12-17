import { NextResponse } from 'next/server';
import { withEdgeCache } from '@/lib/edge-cache';
import { YINGXIA_TMDB_ENDPOINT } from '@/lib/silicon';

export const runtime = 'nodejs';

// 按 Yingxia-Data-API.md §4.2 / §7：签名会过期，缓存 <= 15 分钟
const FIFTEEN_MINUTES = 900;

interface PlaybackUrl {
  url?: string;
  mimeType?: string;
  displayName?: { value?: string };
}

interface ImdbVideoNode {
  id?: string;
  name?: { value?: string };
  playbackURLs?: PlaybackUrl[];
}

interface ImdbGraphqlResponse {
  data?: {
    title?: {
      primaryVideos?: {
        edges?: Array<{ node?: ImdbVideoNode }>;
      };
    };
  };
}

function qualityScore(label: string): number {
  const s = label.toUpperCase();
  if (s.includes('720')) return 4;
  if (s.includes('1080')) return 3;
  if (s.includes('480')) return 2;
  if (s.includes('AUTO')) return 1;
  return 0;
}

function pickBestTrailer(data: ImdbGraphqlResponse): {
  title: string;
  url: string;
  mimeType: string;
  quality: string;
} | null {
  const edges = data?.data?.title?.primaryVideos?.edges;
  if (!Array.isArray(edges) || edges.length === 0) return null;

  const sortedNodes = [...edges]
    .map((e) => e?.node)
    .filter((n): n is ImdbVideoNode => Boolean(n && Array.isArray(n.playbackURLs)))
    .sort((a, b) => {
      const aHit = /trailer|teaser/i.test(a.name?.value || '') ? 1 : 0;
      const bHit = /trailer|teaser/i.test(b.name?.value || '') ? 1 : 0;
      return bHit - aHit;
    });

  for (const node of sortedNodes) {
    const candidates = (node.playbackURLs || [])
      .filter((p) => {
        if (!p?.url || !p?.mimeType) return false;
        const okMime = p.mimeType === 'video/mp4' || p.mimeType === 'application/x-mpegurl';
        if (!okMime) return false;
        try {
          const parsed = new URL(p.url);
          return parsed.protocol === 'https:' && parsed.hostname.endsWith('.media-imdb.com');
        } catch {
          return false;
        }
      })
      .sort((a, b) => qualityScore(b.displayName?.value || '') - qualityScore(a.displayName?.value || ''));

    if (candidates.length > 0) {
      const best = candidates[0];
      return {
        title: node.name?.value || '官方预告片',
        url: best.url as string,
        mimeType: best.mimeType as string,
        quality: best.displayName?.value || 'AUTO',
      };
    }
  }
  return null;
}

async function queryImdbGraphql(endpoint: string, imdbId: string): Promise<ImdbGraphqlResponse | null> {
  const query = `query { title(id: "${imdbId}") { primaryVideos(first: 5) { edges { node { id name { value } playbackURLs { url mimeType displayName { value } } } } } } }`;
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      Origin: 'https://www.imdb.com',
      Referer: 'https://www.imdb.com/',
      'User-Agent':
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.6 Safari/605.1.15',
      'x-imdb-client-name': 'imdb-web-next',
    },
    body: JSON.stringify({ query }),
    signal: AbortSignal.timeout(6000),
  });
  if (!res.ok) return null;
  return (await res.json()) as ImdbGraphqlResponse;
}

/**
 * GET /api/silicon/trailer?id=tt0137523
 * 通过 IMDb GraphQL 解析预告片 MP4/HLS 直链（直连失败自动回退 Worker /v1/proxy/api.graphql.imdb.com/）。
 */
export async function GET(req: Request) {
  const imdbId = new URL(req.url).searchParams.get('id')?.trim() || '';
  if (!/^tt\d+$/.test(imdbId)) {
    return NextResponse.json({ error: '无效的 IMDb id' }, { status: 400 });
  }

  const cacheReq = new Request(req.url, { method: 'GET' });
  return withEdgeCache(cacheReq, FIFTEEN_MINUTES, async () => {
    let data: ImdbGraphqlResponse | null = null;
    try {
      data = await queryImdbGraphql('https://api.graphql.imdb.com/', imdbId);
    } catch {
      data = null;
    }

    if (!data) {
      try {
        data = await queryImdbGraphql(`${YINGXIA_TMDB_ENDPOINT}/v1/proxy/api.graphql.imdb.com/`, imdbId);
      } catch {
        data = null;
      }
    }

    const best = data ? pickBestTrailer(data) : null;
    if (!best) {
      return NextResponse.json({ found: false, trailer: null }, { status: 200 });
    }

    return NextResponse.json(
      {
        found: true,
        trailer: {
          title: best.title,
          mimeType: best.mimeType,
          quality: best.quality,
          streamUrl: `/api/silicon/trailer/stream?url=${encodeURIComponent(best.url)}`,
          directUrl: best.url,
        },
      },
      {
        status: 200,
        headers: { 'Cache-Control': `public, max-age=${FIFTEEN_MINUTES}` },
      }
    );
  });
}
