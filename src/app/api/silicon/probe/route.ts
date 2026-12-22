import { NextResponse } from 'next/server';
import {
  computeQualitySpeedScore,
  extractFirstM3u8VariantUrl,
  extractFirstSegmentUrl,
  extractMaxM3u8Height,
  isSuspiciousShortDuration,
  parseM3u8DurationSeconds,
} from '@/lib/source-matcher';
import { checkUpstreamAllowed } from '@/lib/ssrf';

export const runtime = 'nodejs';

const MOBILE_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.6 Mobile/15E148 Safari/604.1';

function isHtmlBody(text: string): boolean {
  const head = text.slice(0, 512).trimStart().toLowerCase();
  return head.startsWith('<!doctype html') || head.startsWith('<html') || head.includes('<body');
}

function buildProbeHeaders(targetUrl: string, range?: string): Record<string, string> {
  const headers: Record<string, string> = {
    'User-Agent': MOBILE_UA,
    Accept: '*/*',
  };
  try {
    const origin = new URL(targetUrl).origin;
    headers.Referer = `${origin}/`;
  } catch {
    /* ignore */
  }
  if (range) headers.Range = range;
  return headers;
}

export interface SiliconProbeResult {
  ok: boolean;
  latencyMs: number;
  resolutionHeight: number;
  durationSeconds: number;
  suspiciousShort: boolean;
  isM3u8: boolean;
  qualitySpeedScore: number;
  error?: string;
}

/**
 * GET /api/silicon/probe?url=...&expectedMinutes=...
 * 实时流探活：
 * 1. 校验 HTTP 2xx/3xx + 非 HTML + 合法 #EXTM3U
 * 2. 展开 Master Playlist 提取最高分辨率与子清单
 * 3. Range: bytes=0-1 探测首个媒体分片，拦截索引 200 但分片 403/404
 * 4. 长视频/电影汇总 #EXTINF 总时长，剔除预告片/残片假源
 */
export async function GET(req: Request) {
  const params = new URL(req.url).searchParams;
  const rawUrl = params.get('url')?.trim() || '';
  const expectedMinutes = Number(params.get('expectedMinutes') || 0) || 0;

  if (!rawUrl || !/^https?:\/\//i.test(rawUrl)) {
    return NextResponse.json(
      { ok: false, latencyMs: 0, resolutionHeight: 0, durationSeconds: 0, suspiciousShort: false, isM3u8: false, qualitySpeedScore: 0, error: '无效的视频地址' } satisfies SiliconProbeResult,
      { status: 400 }
    );
  }

  const verdict = await checkUpstreamAllowed(rawUrl);
  if (!verdict.ok) {
    return NextResponse.json(
      { ok: false, latencyMs: 0, resolutionHeight: 0, durationSeconds: 0, suspiciousShort: false, isM3u8: false, qualitySpeedScore: 0, error: '地址未通过安全校验' } satisfies SiliconProbeResult,
      { status: 403 }
    );
  }

  const isM3u8 = /\.m3u8(?:\?|#|$)/i.test(rawUrl) || rawUrl.toLowerCase().includes('.m3u8');
  const start = Date.now();

  try {
    const res = await fetch(rawUrl, {
      method: 'GET',
      headers: buildProbeHeaders(rawUrl, isM3u8 ? undefined : 'bytes=0-4095'),
      redirect: 'follow',
      signal: AbortSignal.timeout(2200),
    });
    const latencyMs = Math.max(1, Date.now() - start);

    if (res.status < 200 || res.status >= 400) {
      return NextResponse.json({
        ok: false,
        latencyMs,
        resolutionHeight: 0,
        durationSeconds: 0,
        suspiciousShort: false,
        isM3u8,
        qualitySpeedScore: 0,
        error: `HTTP ${res.status}`,
      } satisfies SiliconProbeResult);
    }

    const bodyText = isM3u8 ? await res.text() : await res.text().then((t) => t.slice(0, 1024));
    if (isHtmlBody(bodyText)) {
      return NextResponse.json({
        ok: false,
        latencyMs,
        resolutionHeight: 0,
        durationSeconds: 0,
        suspiciousShort: false,
        isM3u8,
        qualitySpeedScore: 0,
        error: '返回 HTML 页面',
      } satisfies SiliconProbeResult);
    }

    if (!isM3u8) {
      return NextResponse.json({
        ok: true,
        latencyMs,
        resolutionHeight: 0,
        durationSeconds: 0,
        suspiciousShort: false,
        isM3u8: false,
        qualitySpeedScore: computeQualitySpeedScore(0, latencyMs),
      } satisfies SiliconProbeResult);
    }

    if (!bodyText.toLowerCase().includes('#extm3u')) {
      return NextResponse.json({
        ok: false,
        latencyMs,
        resolutionHeight: 0,
        durationSeconds: 0,
        suspiciousShort: false,
        isM3u8: true,
        qualitySpeedScore: 0,
        error: '无效的 m3u8 索引',
      } satisfies SiliconProbeResult);
    }

    let resolutionHeight = extractMaxM3u8Height(bodyText);
    let mediaPlaylist = bodyText;
    let mediaBaseUrl = res.url || rawUrl;

    // 主清单不包含 #EXTINF，展开首个最高码率变体清单
    if (!bodyText.includes('#EXTINF')) {
      const variantUrl = extractFirstM3u8VariantUrl(bodyText, mediaBaseUrl);
      if (variantUrl) {
        const variantVerdict = await checkUpstreamAllowed(variantUrl);
        if (variantVerdict.ok) {
          const vRes = await fetch(variantUrl, {
            method: 'GET',
            headers: buildProbeHeaders(variantUrl),
            redirect: 'follow',
            signal: AbortSignal.timeout(2000),
          });
          if (vRes.ok) {
            const vText = await vRes.text();
            if (!isHtmlBody(vText) && vText.toLowerCase().includes('#extm3u')) {
              mediaPlaylist = vText;
              mediaBaseUrl = vRes.url || variantUrl;
              resolutionHeight = Math.max(resolutionHeight, extractMaxM3u8Height(vText));
            }
          }
        }
      }
    }

    // 探测首个媒体分片（Range: bytes=0-1），拦截索引 200 但分片 403/404
    const firstSegUrl = extractFirstSegmentUrl(mediaPlaylist, mediaBaseUrl);
    if (firstSegUrl) {
      const segVerdict = await checkUpstreamAllowed(firstSegUrl);
      if (!segVerdict.ok) {
        return NextResponse.json({
          ok: false,
          latencyMs,
          resolutionHeight,
          durationSeconds: 0,
          suspiciousShort: false,
          isM3u8: true,
          qualitySpeedScore: 0,
          error: '首分片地址未通过校验',
        } satisfies SiliconProbeResult);
      }

      const segRes = await fetch(firstSegUrl, {
        method: 'GET',
        headers: buildProbeHeaders(firstSegUrl, 'bytes=0-1'),
        redirect: 'follow',
        signal: AbortSignal.timeout(1800),
      });
      if (segRes.status < 200 || segRes.status >= 400) {
        return NextResponse.json({
          ok: false,
          latencyMs,
          resolutionHeight,
          durationSeconds: 0,
          suspiciousShort: false,
          isM3u8: true,
          qualitySpeedScore: 0,
          error: `首分片 HTTP ${segRes.status}`,
        } satisfies SiliconProbeResult);
      }
    }

    // 长视频/电影真时长反作弊
    const durationSeconds = parseM3u8DurationSeconds(mediaPlaylist);
    const suspiciousShort = isSuspiciousShortDuration(expectedMinutes, durationSeconds);
    if (suspiciousShort) {
      return NextResponse.json({
        ok: false,
        latencyMs,
        resolutionHeight,
        durationSeconds,
        suspiciousShort: true,
        isM3u8: true,
        qualitySpeedScore: 0,
        error: `疑似预告片/残片（仅 ${Math.round(durationSeconds / 60)} 分钟）`,
      } satisfies SiliconProbeResult);
    }

    return NextResponse.json(
      {
        ok: true,
        latencyMs,
        resolutionHeight,
        durationSeconds,
        suspiciousShort: false,
        isM3u8: true,
        qualitySpeedScore: computeQualitySpeedScore(resolutionHeight, latencyMs),
      } satisfies SiliconProbeResult,
      { headers: { 'Cache-Control': 'public, max-age=180' } }
    );
  } catch (err) {
    const latencyMs = Math.max(1, Date.now() - start);
    const msg = err instanceof Error && err.name === 'TimeoutError' ? '探活超时' : '探活失败';
    return NextResponse.json({
      ok: false,
      latencyMs,
      resolutionHeight: 0,
      durationSeconds: 0,
      suspiciousShort: false,
      isM3u8,
      qualitySpeedScore: 0,
      error: msg,
    } satisfies SiliconProbeResult);
  }
}
