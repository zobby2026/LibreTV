import { NextResponse } from 'next/server';
import { catalog } from '@/lib/catalog';
import { withEdgeCache } from '@/lib/edge-cache';
import {
  buildYingxiaCatalogUrl,
  calibrateAccentColor,
  toSiliconMovie,
  type SiliconBoard,
  type SiliconHomePayload,
  type SiliconMovieItem,
  type SiliconRatings,
} from '@/lib/silicon';

export const runtime = 'nodejs';

// 按 Yingxia-Data-API.md §7 建议：catalog 缓存 10 分钟
const TEN_MINUTES = 600;
const UA = 'Yingxia-Web/1.0';

const YINGXIA_FEEDS = [
  { id: 'featured', feed: 'featured', name: '今日精选', sub: '热门推荐' },
  { id: 'trending', feed: 'trending', name: '本周趋势', sub: '全球热榜' },
  { id: 'nowPlaying', feed: 'nowPlaying', name: '正在热映', sub: '院线新片' },
  { id: 'television', feed: 'television', name: '热门剧集', sub: '高热度追剧' },
  { id: 'chinese', feed: 'chinese', name: '华语精选', sub: '国产与港台' },
  { id: 'korean', feed: 'korean', name: '日韩剧', sub: '东亚热播' },
  { id: 'animation', feed: 'animation', name: '热门动漫', sub: '高分新番' },
  { id: 'topMovies', feed: 'topMovies', name: '高分电影', sub: '影史口碑' },
] as const;

interface YingxiaCatalogItem {
  id?: number | string;
  mediaType?: string;
  name?: string;
  originalName?: string;
  date?: string;
  year?: number;
  overview?: string;
  poster?: string;
  backdrop?: string;
  heroPoster?: string;
  logo?: string;
  rating?: number;
  ratings?: SiliconRatings;
}

function mapCatalogItem(raw: YingxiaCatalogItem, idx: number): SiliconMovieItem | null {
  const id = raw.id;
  const title = String(raw.name || raw.originalName || '').trim();
  if (!id || !title) return null;

  const isTv = String(raw.mediaType || '').toLowerCase() === 'tv';
  const year = Number(raw.year) || Number(String(raw.date || '').slice(0, 4)) || 0;
  const rating = Number((Number(raw.rating) || 0).toFixed(1));
  const overview = String(raw.overview || '').trim();
  const calibrated = calibrateAccentColor(`${id}-${title}-${idx}`);

  return {
    id,
    title,
    originalName: raw.originalName || undefined,
    year,
    date: String(raw.date || (year ? String(year) : '')),
    rating,
    type: isTv ? '剧集' : '电影',
    poster: raw.poster || '',
    backdrop: raw.backdrop || '',
    heroPoster: raw.heroPoster || undefined,
    logo: raw.logo || undefined,
    overview: overview || '',
    aiIntro: '',
    accentColor: calibrated.accentColor,
    accentRgb: calibrated.accentRgb,
    ratings: raw.ratings && typeof raw.ratings === 'object' ? raw.ratings : undefined,
  };
}

async function fetchYingxiaBoard(spec: (typeof YINGXIA_FEEDS)[number]): Promise<SiliconBoard | null> {
  const url = buildYingxiaCatalogUrl(spec.feed, 1, 'zh-CN');
  const res = await fetch(url, {
    headers: {
      'User-Agent': UA,
      Accept: 'application/json',
    },
    signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) return null;

  const data = (await res.json()) as { items?: YingxiaCatalogItem[] };
  const rawItems = Array.isArray(data.items) ? data.items : [];
  const items = rawItems
    .slice(0, 12)
    .map((item, idx) => mapCatalogItem(item, idx))
    .filter((i): i is SiliconMovieItem => i !== null);

  if (items.length === 0) return null;

  return {
    id: spec.id,
    name: spec.name,
    sub: spec.sub,
    items,
  };
}

function buildFallbackHome(): SiliconHomePayload {
  return {
    updated_at: catalog.updated_at || new Date().toISOString(),
    source: 'catalog',
    hero: (catalog.hero || []).slice(0, 10).map(toSiliconMovie),
    boards: (catalog.boards || []).map((b) => ({
      id: b.id,
      name: b.name,
      sub: b.sub,
      items: (b.items || []).slice(0, 10).map(toSiliconMovie),
    })),
  };
}

export async function GET(req: Request) {
  const cacheReq = new Request(req.url, { method: 'GET' });
  return withEdgeCache(cacheReq, TEN_MINUTES, async () => {
    const settled = await Promise.allSettled(YINGXIA_FEEDS.map((spec) => fetchYingxiaBoard(spec)));
    const boards = settled
      .map((r) => (r.status === 'fulfilled' ? r.value : null))
      .filter((b): b is SiliconBoard => b !== null && b.items.length > 0);

    if (boards.length === 0) {
      return NextResponse.json(buildFallbackHome(), {
        headers: { 'Cache-Control': `public, max-age=${TEN_MINUTES}` },
      });
    }

    const featuredBoard =
      boards.find((b) => b.id === 'featured') ||
      boards.find((b) => b.id === 'trending') ||
      boards[0];
    const hero = featuredBoard.items.slice(0, 10);
    const displayBoards = boards.filter((b) => b.id !== 'featured');

    const payload: SiliconHomePayload = {
      updated_at: new Date().toISOString(),
      source: 'yingxia',
      hero: hero.length > 0 ? hero : buildFallbackHome().hero,
      boards: displayBoards.length > 0 ? displayBoards : boards,
    };

    return NextResponse.json(payload, {
      headers: { 'Cache-Control': `public, max-age=${TEN_MINUTES}` },
    });
  });
}
