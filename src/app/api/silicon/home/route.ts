import { NextResponse } from 'next/server';
import { catalog, flattenCatalog, type CatalogItem } from '@/lib/catalog';
import { withEdgeCache } from '@/lib/edge-cache';
import {
  calibrateAccentColor,
  toSiliconImageProxy,
  toSiliconMovie,
  type SiliconBoard,
  type SiliconHomePayload,
  type SiliconMovieItem,
} from '@/lib/silicon';

export const runtime = 'nodejs';

const SIX_HOURS = 6 * 60 * 60;
const MOBILE_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';

const DOUBAN_BOARDS = [
  { id: 'hot_movie', collection: 'movie_showing', name: '热门电影', sub: '豆瓣实时热映', ty: '电影' },
  { id: 'hot_tv', collection: 'tv_hot', name: '热门剧集', sub: '豆瓣实时热播', ty: '剧集' },
  { id: 'china', collection: 'tv_domestic', name: '华语热播', sub: '国产剧风向', ty: '剧集' },
  { id: 'jpk', collection: 'tv_korean', name: '日韩剧', sub: '东亚精选热播', ty: '剧集' },
  { id: 'anime', collection: 'tv_animation', name: '动画榜', sub: '高分新番热播', ty: '剧集' },
  { id: 'weekly', collection: 'movie_weekly_best', name: '一周口碑榜', sub: '豆瓣每周精选', ty: '电影' },
] as const;

interface DoubanCollectionItem {
  id?: string | number;
  title?: string;
  year?: string | number;
  type?: string;
  card_subtitle?: string;
  info?: string;
  recommend_comment?: string;
  rating?: { value?: number };
  pic?: { normal?: string; large?: string };
  cover?: { url?: string };
}

function buildCatalogLookup(): Map<string, CatalogItem> {
  const map = new Map<string, CatalogItem>();
  for (const item of flattenCatalog(catalog)) {
    if (!map.has(item.t)) map.set(item.t, item);
  }
  return map;
}

async function fetchDoubanBoard(
  spec: (typeof DOUBAN_BOARDS)[number],
  lookup: Map<string, CatalogItem>
): Promise<SiliconBoard | null> {
  const url = `https://m.douban.com/rexxar/api/v2/subject_collection/${spec.collection}/items?start=0&count=12`;
  const res = await fetch(url, {
    headers: {
      'User-Agent': MOBILE_UA,
      Referer: 'https://m.douban.com/',
      Accept: 'application/json',
    },
    signal: AbortSignal.timeout(4500),
  });
  if (!res.ok) return null;

  const data = (await res.json()) as { subject_collection_items?: DoubanCollectionItem[] };
  const rawItems = Array.isArray(data.subject_collection_items) ? data.subject_collection_items : [];
  if (rawItems.length === 0) return null;

  const items: SiliconMovieItem[] = rawItems.slice(0, 10).map((raw, idx) => {
    const title = String(raw.title || '未知片名').trim();
    const matched = lookup.get(title);
    const year =
      Number(raw.year) ||
      Number(String(raw.card_subtitle || '').match(/(19|20)\d{2}/)?.[0]) ||
      matched?.y ||
      0;
    const coverUrl = raw.pic?.normal || raw.pic?.large || raw.cover?.url || '';
    const rating = Number((raw.rating?.value || matched?.r || 0).toFixed(1));
    const subtitle = String(raw.recommend_comment || raw.card_subtitle || raw.info || '').trim();
    const overview = (subtitle || matched?.w || '暂无简介').slice(0, 80);
    const isTv = raw.type === 'tv' || spec.ty === '剧集';
    const calibrated = calibrateAccentColor(matched?.a || `${raw.id || title}-${idx}`);

    return {
      id: `db_${raw.id || idx}`,
      title,
      year,
      date: matched?.d || (year ? String(year) : ''),
      rating,
      type: isTv ? '剧集' : '电影',
      poster: coverUrl ? toSiliconImageProxy(coverUrl) : toSiliconImageProxy(matched?.poster),
      backdrop: matched?.backdrop ? toSiliconImageProxy(matched.backdrop) : '',
      overview,
      aiIntro: matched?.ai || overview,
      accentColor: calibrated.accentColor,
      accentRgb: calibrated.accentRgb,
    };
  });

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
  return withEdgeCache(cacheReq, SIX_HOURS, async () => {
    const lookup = buildCatalogLookup();
    const settled = await Promise.allSettled(
      DOUBAN_BOARDS.map((spec) => fetchDoubanBoard(spec, lookup))
    );

    const boards = settled
      .map((r) => (r.status === 'fulfilled' ? r.value : null))
      .filter((b): b is SiliconBoard => b !== null && b.items.length > 0);

    if (boards.length < 2) {
      return NextResponse.json(buildFallbackHome(), {
        headers: { 'Cache-Control': `public, max-age=${SIX_HOURS}` },
      });
    }

    const seen = new Set<string>();
    const hero: SiliconMovieItem[] = [];
    const primaryOrder = ['hot_movie', 'weekly', 'hot_tv'];
    for (const id of primaryOrder) {
      const board = boards.find((b) => b.id === id);
      if (!board) continue;
      for (const item of board.items) {
        if (seen.has(item.title)) continue;
        seen.add(item.title);
        hero.push(item);
        if (hero.length >= 10) break;
      }
      if (hero.length >= 10) break;
    }

    const payload: SiliconHomePayload = {
      updated_at: new Date().toISOString(),
      source: 'douban',
      hero: hero.length > 0 ? hero : buildFallbackHome().hero,
      boards,
    };

    return NextResponse.json(payload, {
      headers: { 'Cache-Control': `public, max-age=${SIX_HOURS}` },
    });
  });
}
