import { NextResponse } from 'next/server';

export const runtime = 'nodejs';

/**
 * GET /api/silicon/trailer/stream?url=https://imdb-video.media-imdb.com/...
 * 仅允许代理 *.media-imdb.com 视频直链，补全 Referer: https://www.imdb.com/ 并透传 Range。
 */
export async function GET(req: Request) {
  const raw = new URL(req.url).searchParams.get('url')?.trim() || '';
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return NextResponse.json({ error: '无效的视频地址' }, { status: 400 });
  }

  if (parsed.protocol !== 'https:' || !parsed.hostname.endsWith('.media-imdb.com')) {
    return NextResponse.json({ error: '仅允许代理 IMDb 预告片 CDN' }, { status: 403 });
  }

  const headers: Record<string, string> = {
    Referer: 'https://www.imdb.com/',
    Origin: 'https://www.imdb.com',
    'User-Agent':
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.6 Safari/605.1.15',
  };
  const range = req.headers.get('range');
  if (range) headers.Range = range;

  try {
    const upstream = await fetch(parsed.href, {
      headers,
      signal: AbortSignal.timeout(15000),
    });

    const outHeaders = new Headers();
    const contentType = upstream.headers.get('content-type');
    const contentLength = upstream.headers.get('content-length');
    const contentRange = upstream.headers.get('content-range');
    const acceptRanges = upstream.headers.get('accept-ranges');
    if (contentType) outHeaders.set('Content-Type', contentType);
    if (contentLength) outHeaders.set('Content-Length', contentLength);
    if (contentRange) outHeaders.set('Content-Range', contentRange);
    if (acceptRanges) outHeaders.set('Accept-Ranges', acceptRanges);
    outHeaders.set('Cache-Control', 'public, max-age=600');

    return new NextResponse(upstream.body, {
      status: upstream.status,
      headers: outHeaders,
    });
  } catch {
    return NextResponse.json({ error: '预告片代理请求失败' }, { status: 502 });
  }
}
