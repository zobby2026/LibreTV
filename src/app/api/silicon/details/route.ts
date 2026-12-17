import { NextResponse } from 'next/server';
import { withEdgeCache } from '@/lib/edge-cache';
import { fetchUpstream } from '@/lib/fetch-utils';
import { buildYingxiaDetailsUrl, toMetadataProxyUrl } from '@/lib/silicon';

export const runtime = 'nodejs';

const SIX_HOURS = 21600;

interface YingxiaDetailsPayload {
  id: number | string;
  type: 'movie' | 'tv';
  logo: string;
  logoProxy: string;
  logoDirect: string;
  source: 'yingxia-tmdb' | 'none';
}

/**
 * GET /api/silicon/details?type=movie|tv&id=693134&language=zh-CN
 * 代理映匣 TMDBMatch.details() 接口，提取透明 PNG 艺术字 logo 及 MetadataProxy 回退地址。
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const id = url.searchParams.get('id')?.trim() || '';
  const typeParam = url.searchParams.get('type')?.trim().toLowerCase();
  const type: 'movie' | 'tv' = typeParam === 'tv' ? 'tv' : 'movie';
  const language = url.searchParams.get('language')?.trim() || 'zh-CN';

  if (!/^\d+$/.test(id)) {
    return NextResponse.json({ error: '无效的 TMDB id' }, { status: 400 });
  }

  const cacheReq = new Request(req.url, { method: 'GET' });
  return withEdgeCache(cacheReq, SIX_HOURS, async () => {
    const endpoint = buildYingxiaDetailsUrl(type, id, language);
    try {
      const res = await fetchUpstream(endpoint, {
        timeoutMs: 5000,
        headers: {
          Accept: 'application/json',
        },
      });
      if (!res.ok) {
        const empty: YingxiaDetailsPayload = {
          id,
          type,
          logo: '',
          logoProxy: '',
          logoDirect: '',
          source: 'none',
        };
        return NextResponse.json(empty, { status: 200 });
      }

      const data = (await res.json()) as { logo?: unknown };
      const rawLogo = typeof data?.logo === 'string' ? data.logo.trim() : '';
      const { proxyUrl, directUrl } = toMetadataProxyUrl(rawLogo);

      const payload: YingxiaDetailsPayload = {
        id,
        type,
        logo: rawLogo,
        logoProxy: proxyUrl,
        logoDirect: directUrl,
        source: rawLogo ? 'yingxia-tmdb' : 'none',
      };
      return NextResponse.json(payload, {
        status: 200,
        headers: {
          'Cache-Control': `public, max-age=${SIX_HOURS}`,
        },
      });
    } catch {
      const empty: YingxiaDetailsPayload = {
        id,
        type,
        logo: '',
        logoProxy: '',
        logoDirect: '',
        source: 'none',
      };
      return NextResponse.json(empty, { status: 200 });
    }
  });
}
