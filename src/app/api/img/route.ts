import { NextResponse } from 'next/server';
import { withEdgeCache } from '@/lib/edge-cache';
import { fetchUpstream } from '@/lib/fetch-utils';
import { checkUpstreamAllowed } from '@/lib/ssrf';

export const runtime = 'nodejs';

const THIRTY_DAYS = 2592000;
const DOUBAN_HOST_RE = /\.doubanio\.com$/i;
const TMDB_HOST_RE = /^images?\.tmdb\.org$/i;
const MOBILE_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';

/**
 * GET /api/img?url=...
 * 全能防盗链图片反代：
 * - 兼容豆瓣图片（*.doubanio.com，自动附带 Referer: https://movie.douban.com/ 与移动端 UA）
 * - 兼容 TMDB 图片（image.tmdb.org，禁用 original 原图降载为 w780）
 * - 兼容外部采集站图床（自动补全 HTTPS 并校验 SSRF）
 * - 写入 Cloudflare caches.default 边缘缓存 30 天（immutable）
 */
export async function GET(req: Request) {
  const raw = new URL(req.url).searchParams.get('url')?.trim() || '';
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return NextResponse.json({ error: '图片地址不合法' }, { status: 400 });
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return NextResponse.json({ error: '仅支持 http/https 图片' }, { status: 400 });
  }

  const isDouban = DOUBAN_HOST_RE.test(parsed.hostname);
  const isTmdb = TMDB_HOST_RE.test(parsed.hostname);

  if (!isDouban && !isTmdb) {
    const verdict = await checkUpstreamAllowed(parsed.href);
    if (!verdict.ok) {
      return NextResponse.json({ error: verdict.reason }, { status: 403 });
    }
  }

  // 自动补全 HTTPS
  const originalHref = parsed.href;
  parsed.protocol = 'https:';

  // 严禁加载 TMDB original 原图
  if (isTmdb && parsed.pathname.includes('/t/p/original/')) {
    parsed.pathname = parsed.pathname.replace('/t/p/original/', '/t/p/w780/');
  }

  const cacheReq = new Request(req.url, { method: 'GET' });
  return withEdgeCache(cacheReq, THIRTY_DAYS, async () => {
    const headers: Record<string, string> = {
      'User-Agent': MOBILE_UA,
      Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
      Referer: isDouban ? 'https://movie.douban.com/' : `${parsed.origin}/`,
    };

    let upstream: Response | null = null;
    try {
      upstream = await fetchUpstream(parsed.href, { timeoutMs: 8000, headers });
    } catch {
      upstream = null;
    }

    // 若外部采集站图床不支持 HTTPS，回退原 http:// 地址尝试
    if ((!upstream || !upstream.ok) && !isDouban && !isTmdb && originalHref.startsWith('http://')) {
      try {
        upstream = await fetchUpstream(originalHref, { timeoutMs: 8000, headers });
      } catch {
        upstream = null;
      }
    }

    if (!upstream || !upstream.ok) {
      return new NextResponse(null, { status: 404 });
    }

    const contentType = upstream.headers.get('content-type') || 'image/jpeg';
    if (!contentType.startsWith('image/')) {
      return new NextResponse(null, { status: 404 });
    }

    const bytes = await upstream.arrayBuffer();
    return new NextResponse(bytes, {
      status: 200,
      headers: {
        'Content-Type': contentType,
        'Cache-Control': `public, max-age=${THIRTY_DAYS}, immutable`,
      },
    });
  });
}
