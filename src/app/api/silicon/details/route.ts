import { NextResponse } from 'next/server';
import { catalog, flattenCatalog } from '@/lib/catalog';
import { withEdgeCache } from '@/lib/edge-cache';
import { fetchUpstream } from '@/lib/fetch-utils';
import {
  buildYingxiaDetailsUrl,
  inferSiliconMediaType,
  normalizeSiliconDetails,
} from '@/lib/silicon';

export const runtime = 'nodejs';

// 按 Yingxia-Data-API.md §7 建议：details 缓存 30 分钟
const THIRTY_MINUTES = 1800;

function resolveNumericTmdbIdFromCatalog(title: string): { id: string; type?: 'movie' | 'tv' } | null {
  const clean = title.trim().toLowerCase();
  if (!clean) return null;
  const flat = flattenCatalog(catalog);
  const exact =
    flat.find((m) => m.t.trim().toLowerCase() === clean && /^\d+$/.test(String(m.id))) ||
    flat.find(
      (m) =>
        /^\d+$/.test(String(m.id)) &&
        (m.t.toLowerCase().includes(clean) || clean.includes(m.t.toLowerCase()))
    );
  if (!exact) return null;
  return {
    id: String(exact.id),
    type: inferSiliconMediaType(exact.kind || exact.ty),
  };
}

/**
 * GET /api/silicon/details?type=movie|tv&id=550&language=zh-CN
 * 代理映匣 Worker /v1/details?v=5 接口，返回完整影片元数据（logo、heroPoster、ratings、cast、crew、stills、trailer）。
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  let id = url.searchParams.get('id')?.trim() || '';
  const title = url.searchParams.get('title')?.trim() || '';
  const typeParam = url.searchParams.get('type')?.trim().toLowerCase();
  let type: 'movie' | 'tv' = typeParam === 'tv' ? 'tv' : 'movie';
  const language = url.searchParams.get('language')?.trim() || 'zh-CN';

  if (!/^\d+$/.test(id) && title) {
    const matched = resolveNumericTmdbIdFromCatalog(title);
    if (matched) {
      id = matched.id;
      if (!typeParam && matched.type) type = matched.type;
    }
  }

  if (!/^\d+$/.test(id)) {
    return NextResponse.json(normalizeSiliconDetails(id || 'unknown', type, null), { status: 200 });
  }

  const cacheReq = new Request(req.url, { method: 'GET' });
  return withEdgeCache(cacheReq, THIRTY_MINUTES, async () => {
    const endpoint = buildYingxiaDetailsUrl(type, id, language);
    try {
      const res = await fetchUpstream(endpoint, {
        timeoutMs: 6000,
        headers: {
          'User-Agent': 'Yingxia-Web/1.0',
          Accept: 'application/json',
        },
      });
      if (!res.ok) {
        return NextResponse.json(normalizeSiliconDetails(id, type, null), { status: 200 });
      }

      const data = (await res.json()) as Record<string, unknown>;
      const payload = normalizeSiliconDetails(id, type, data);
      return NextResponse.json(payload, {
        status: 200,
        headers: {
          'Cache-Control': `public, max-age=${THIRTY_MINUTES}`,
        },
      });
    } catch {
      return NextResponse.json(normalizeSiliconDetails(id, type, null), { status: 200 });
    }
  });
}
