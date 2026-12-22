'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';
import type { MetaSearchItem } from '@/app/api/silicon/meta-search/route';
import { api } from '@/lib/client-api';
import { catalog, type CatalogItem } from '@/lib/catalog';
import { clearAllHistory } from '@/lib/db';
import { normalizeDirectTitle } from '@/lib/search-intent';
import { isInDisabledSubscription, isSourceDisabled, resolveSource, useAppStore } from '@/lib/store';
import { buildWatchUrl, validateSourceUrl } from '@/lib/utils';
import { useAuth } from './auth';
import {
  calibrateAccentColor,
  toSiliconMovie,
  type SiliconHomePayload,
  type SiliconMovieItem,
  type SiliconRatings,
} from '@/lib/silicon';
import { BrandMark, BrandWordmark } from './brand-mark';
import { ContinueWatching } from './continue-watching';
import { HeroCarousel, type HeroSlideItem } from './hero-carousel';
import {
  clearMetaSearchHistory,
  MetaSearchPanel,
  pushMetaSearchHistory,
  readMetaSearchHistory,
} from './meta-search-panel';
import { MovieDetailModal, prefetchSiliconRawHits } from './movie-detail-modal';
import { SiliconPosterCard } from './silicon-poster-card';
import { useToast } from './toast';
import type { SearchResultItem, SourceConfig } from '@/lib/types';

/** 重组件按需懒加载，缩小首屏体积 */
const AccountPanel = dynamic(() => import('./account-panel').then((m) => m.AccountPanel), { ssr: false });
const SourceManagerDrawer = dynamic(() => import('./source-manager').then((m) => m.SourceManagerDrawer), { ssr: false });

const FASTEST_SOURCES_KEY = 'libretv_fastest_sources';
const SOURCE_TIMEOUT_MS = 3000;

type DisplayCatalogItem = CatalogItem & { ratings?: SiliconRatings };
type DisplayBoard = { id: string; name: string; sub: string; items: DisplayCatalogItem[] };

function siliconMovieToCatalogItem(m: SiliconMovieItem | HeroSlideItem): DisplayCatalogItem {
  return {
    id: m.id,
    t: m.title,
    y: m.year,
    d: m.date,
    r: m.rating,
    a: m.accentColor,
    b: '#0d0f14',
    ty: m.type,
    poster: m.poster,
    backdrop: m.backdrop || undefined,
    logo: m.logo || undefined,
    w: m.overview,
    accentColor: m.accentColor,
    accentRgb: m.accentRgb,
    ratings: m.ratings,
  };
}

function readFastestSources(): Record<string, number> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = localStorage.getItem(FASTEST_SOURCES_KEY);
    return raw ? (JSON.parse(raw) as Record<string, number>) : {};
  } catch {
    return {};
  }
}

function recordSourceSpeed(sourceKey: string, ms: number): void {
  if (typeof window === 'undefined' || !sourceKey || !Number.isFinite(ms)) return;
  try {
    const current = readFastestSources();
    const prev = current[sourceKey];
    current[sourceKey] = prev ? Math.round(prev * 0.6 + ms * 0.4) : Math.round(ms);
    localStorage.setItem(FASTEST_SOURCES_KEY, JSON.stringify(current));
  } catch {
    /* 隐私模式静默跳过 */
  }
}

function sortSourcesBySpeed(sources: SourceConfig[]): SourceConfig[] {
  const speeds = readFastestSources();
  return [...sources].sort((a, b) => {
    const sa = speeds[a.key] ?? Number.MAX_SAFE_INTEGER;
    const sb = speeds[b.key] ?? Number.MAX_SAFE_INTEGER;
    return sa - sb;
  });
}

/** 映匣风格全端响应式首页（桌面顶部导航 + 横向海报货架 + 手机底部 Dock） */
export function CinemaHome({ initialTab = 'home' }: { initialTab?: 'home' | 'library' }) {
  const router = useRouter();
  const { user, verified, isAdmin, openLogin, logout } = useAuth();
  const { toast } = useToast();

  const [hero, setHero] = useState<DisplayCatalogItem[]>(() => catalog.hero || []);
  const [boards, setBoards] = useState<DisplayBoard[]>(() => catalog.boards || []);
  const [tab, setTab] = useState<'home' | 'library' | 'live'>(initialTab);
  const [heroIdx, setHeroIdx] = useState(0);
  const [fullBoard, setFullBoard] = useState<DisplayBoard | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const [sourceOpen, setSourceOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [mountedPanels, setMountedPanels] = useState({ source: false, account: false });

  useEffect(() => {
    if (sourceOpen) setMountedPanels((p) => (p.source ? p : { ...p, source: true }));
  }, [sourceOpen]);
  useEffect(() => {
    if (accountOpen) setMountedPanels((p) => (p.account ? p : { ...p, account: true }));
  }, [accountOpen]);

  // 拉取映匣元数据 Worker 实时首页榜单与 Hero
  useEffect(() => {
    let cancelled = false;
    void fetch('/api/silicon/home')
      .then((res) => (res.ok ? (res.json() as Promise<SiliconHomePayload>) : null))
      .then((data) => {
        if (cancelled || !data) return;
        if (Array.isArray(data.hero) && data.hero.length > 0) {
          setHero(data.hero.map(siliconMovieToCatalogItem));
        }
        if (Array.isArray(data.boards) && data.boards.length > 0) {
          setBoards(
            data.boards.map((b) => ({
              id: b.id,
              name: b.name,
              sub: b.sub,
              items: b.items.map(siliconMovieToCatalogItem),
            }))
          );
        }
      })
      .catch(() => {
        /* 离线或异常时保留内置 catalog.json */
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // 纯元数据搜片状态（搜片不搜源）
  const [query, setQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const [metaLoading, setMetaLoading] = useState(false);
  const [metaItems, setMetaItems] = useState<MetaSearchItem[]>([]);
  const [metaError, setMetaError] = useState('');
  const [searchProgress, setSearchProgress] = useState(0);
  const [searchHistory, setSearchHistory] = useState<string[]>([]);
  const searchSeqRef = useRef(0);
  const searchAbortRef = useRef<AbortController | null>(null);
  const progressTimerRef = useRef<number | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setSearchHistory(readMetaSearchHistory());
  }, []);

  const [scrolled, setScrolled] = useState(false);
  const railRef = useRef<HTMLDivElement>(null);

  const [active, setActive] = useState<DisplayCatalogItem | null>(null);
  const [hits, setHits] = useState<SearchResultItem[]>([]);
  const [hitsLoading, setHitsLoading] = useState(false);

  const selectedSources = useSelectedSources();
  const yellowFilter = useAppStore((s) => s.yellowFilter);
  const adFilter = useAppStore((s) => s.adFilter);
  const autoplayNext = useAppStore((s) => s.autoplayNext);
  const autoSkipSegments = useAppStore((s) => s.autoSkipSegments);
  const volumeBoost = useAppStore((s) => s.volumeBoost);
  const updateSettings = useAppStore((s) => s.updateSettings);
  const liveCount = useAppStore((s) => s.liveEnvSources.length + s.liveSubscriptions.length);

  const heroSlides = useMemo<HeroSlideItem[]>(
    () =>
      hero.slice(0, 10).map((item) => ({
        ...toSiliconMovie(item),
        ratings: item.ratings,
      })),
    [hero]
  );
  const heroCount = heroSlides.length;

  // 仅驱动底层环境光晕 --hero-a，控件固定使用 CSS 中的 --a: #dba64a
  const sampledColorCacheRef = useRef<Map<string, { accentColor: string; accentRgb: string }>>(new Map());
  const [sampledGlow, setSampledGlow] = useState<{ accentColor: string; accentRgb: string } | null>(null);

  const activeHeroSlide = heroSlides[heroIdx];
  const fallbackGlow = useMemo(() => {
    if (activeHeroSlide) {
      return {
        accentColor: activeHeroSlide.accentColor,
        accentRgb: activeHeroSlide.accentRgb,
      };
    }
    return calibrateAccentColor('#dba64a');
  }, [activeHeroSlide]);

  useEffect(() => {
    const imgUrl = activeHeroSlide?.backdrop || activeHeroSlide?.poster || '';
    if (!imgUrl) {
      setSampledGlow(null);
      return;
    }
    const cached = sampledColorCacheRef.current.get(imgUrl);
    if (cached) {
      setSampledGlow(cached);
      return;
    }

    let cancelled = false;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.decoding = 'async';
    img.onload = () => {
      if (cancelled) return;
      try {
        const size = 16;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.drawImage(img, 0, 0, size, size);
        const { data } = ctx.getImageData(0, 0, size, size);

        let bestR = 0;
        let bestG = 0;
        let bestB = 0;
        let bestWeight = 0;
        let sumR = 0;
        let sumG = 0;
        let sumB = 0;
        let count = 0;

        for (let i = 0; i < data.length; i += 4) {
          const r = data[i];
          const g = data[i + 1];
          const b = data[i + 2];
          const a = data[i + 3];
          if (a < 128) continue;
          const max = Math.max(r, g, b);
          const min = Math.min(r, g, b);
          const lum = (max + min) / 2;
          const sat = max === 0 ? 0 : (max - min) / max;
          sumR += r;
          sumG += g;
          sumB += b;
          count += 1;
          if (lum > 28 && lum < 230 && sat > 0.22) {
            const weight = sat * (1 - Math.abs(lum - 128) / 140);
            if (weight > bestWeight) {
              bestWeight = weight;
              bestR = r;
              bestG = g;
              bestB = b;
            }
          }
        }

        const r = bestWeight > 0 ? bestR : count > 0 ? Math.round(sumR / count) : 219;
        const g = bestWeight > 0 ? bestG : count > 0 ? Math.round(sumG / count) : 166;
        const b = bestWeight > 0 ? bestB : count > 0 ? Math.round(sumB / count) : 74;
        const toHex = (n: number) => Math.max(0, Math.min(255, n)).toString(16).padStart(2, '0');
        const calibrated = calibrateAccentColor(`#${toHex(r)}${toHex(g)}${toHex(b)}`);
        sampledColorCacheRef.current.set(imgUrl, calibrated);
        setSampledGlow(calibrated);
      } catch {
        /* 跨域画布不可读时静默回退到默认色 */
      }
    };
    img.src = imgUrl;
    return () => {
      cancelled = true;
    };
  }, [activeHeroSlide?.backdrop, activeHeroSlide?.poster]);

  const { accentColor: heroGlowHex, accentRgb: heroGlowRgb } = sampledGlow || fallbackGlow;

  useEffect(() => {
    document.documentElement.style.setProperty('--hero-a', heroGlowHex);
    document.documentElement.style.setProperty('--hero-a-rgb', heroGlowRgb);
  }, [heroGlowHex, heroGlowRgb]);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 36);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    const id = window.setInterval(() => {
      if (window.scrollY >= 60 || tab !== 'home' || searchOpen || active || !railRef.current || heroCount < 2) return;
      const rail = railRef.current;
      const next = (heroIdx + 1) % heroCount;
      rail.scrollTo({ left: next * rail.clientWidth, behavior: 'smooth' });
    }, 6000);
    return () => window.clearInterval(id);
  }, [active, heroIdx, heroCount, searchOpen, tab]);

  const onHeroScroll = () => {
    const rail = railRef.current;
    if (!rail) return;
    const i = Math.round(rail.scrollLeft / Math.max(rail.clientWidth, 1));
    if (i !== heroIdx && heroSlides[i]) {
      setHeroIdx(i);
    }
  };

  const scrollHeroTo = (idx: number) => {
    const rail = railRef.current;
    if (!rail || heroCount === 0) return;
    const target = ((idx % heroCount) + heroCount) % heroCount;
    setHeroIdx(target);
    rail.scrollTo({ left: target * rail.clientWidth, behavior: 'smooth' });
  };

  // 桌面端 Cmd/Ctrl+K 快速呼出搜索
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen(true);
        window.setTimeout(() => searchInputRef.current?.focus(), 60);
      } else if (e.key === 'Escape' && searchOpen && !active) {
        setSearchOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [searchOpen, active]);

  const stopProgressTimer = () => {
    if (progressTimerRef.current !== null) {
      window.clearInterval(progressTimerRef.current);
      progressTimerRef.current = null;
    }
  };

  const startMetaSearch = (q: string) => {
    const text = normalizeDirectTitle(q).slice(0, 100);
    if (!text) return;
    const seq = ++searchSeqRef.current;
    searchAbortRef.current?.abort();
    const controller = new AbortController();
    searchAbortRef.current = controller;

    setQuery(text);
    setSearchOpen(true);
    setHasSearched(true);
    setMetaLoading(true);
    setMetaItems([]);
    setMetaError('');
    setSearchHistory(pushMetaSearchHistory(text));

    stopProgressTimer();
    setSearchProgress(12);
    progressTimerRef.current = window.setInterval(() => {
      setSearchProgress((prev) => {
        const remain = 88 - prev;
        if (remain <= 0.5) return prev;
        return Math.min(88, prev + Math.max(1.8, remain * 0.24));
      });
    }, 150);

    void fetch(`/api/silicon/meta-search?q=${encodeURIComponent(text)}`, {
      signal: controller.signal,
    })
      .then(async (res) => {
        if (!res.ok) throw new Error('search failed');
        return (await res.json()) as { items?: MetaSearchItem[] };
      })
      .then((data) => {
        if (searchSeqRef.current !== seq) return;
        setMetaItems(Array.isArray(data.items) ? data.items : []);
      })
      .catch((err) => {
        if (searchSeqRef.current !== seq || (err instanceof Error && err.name === 'AbortError')) return;
        setMetaError('片源检索暂不可用，请稍后重试');
      })
      .finally(() => {
        if (searchSeqRef.current !== seq) return;
        stopProgressTimer();
        setSearchProgress(100);
        setMetaLoading(false);
        window.setTimeout(() => {
          if (searchSeqRef.current === seq) setSearchProgress(0);
        }, 220);
      });
  };

  const clearMetaSearch = () => {
    searchSeqRef.current += 1;
    searchAbortRef.current?.abort();
    stopProgressTimer();
    setSearchProgress(0);
    setQuery('');
    setHasSearched(false);
    setMetaLoading(false);
    setMetaItems([]);
    setMetaError('');
  };

  const openMetaItemDetail = (item: MetaSearchItem) => {
    prefetchSiliconRawHits(item.title);
    const displayItem: DisplayCatalogItem = {
      id: item.id,
      t: item.title,
      y: item.year,
      d: item.year ? String(item.year) : '',
      r: item.rating || 0,
      a: '#E8A856',
      b: '#0d0f14',
      ty: item.mediaType === 'tv' ? '剧集' : '电影',
      poster: item.posterProxy || item.posterDirect,
      backdrop: item.backdropProxy || item.backdropDirect || item.posterProxy || item.posterDirect,
      w: item.overview,
      ratings: item.ratings,
    };
    void openDetail(displayItem);
  };

  const openSearchOverlay = () => {
    setSearchOpen(true);
    window.setTimeout(() => searchInputRef.current?.focus(), 60);
  };

  const closeSearch = () => {
    searchSeqRef.current += 1;
    searchAbortRef.current?.abort();
    stopProgressTimer();
    setSearchProgress(0);
    setMetaLoading(false);
    setSearchOpen(false);
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const raw = query.trim();
    if (!raw) {
      openSearchOverlay();
      return;
    }
    startMetaSearch(raw);
  };

  const openDetail = async (movie: DisplayCatalogItem) => {
    prefetchSiliconRawHits(movie.t);
    setActive(movie);
    setHits([]);
    setHitsLoading(true);
    try {
      const found = await searchTitleFast(movie.t, selectedSources, yellowFilter, {
        onProgress: (partial) => setHits(partial),
      });
      setHits(found);
    } finally {
      setHitsLoading(false);
    }
  };

  const play = (item: SearchResultItem, opts?: { index?: number; episodeUrl?: string }) => {
    router.push(
      buildWatchUrl({
        sourceKey: item.sourceKey,
        vodId: item.vodId,
        index: opts?.index,
        episodeUrl: opts?.episodeUrl,
        title: item.name,
        sourceUrl: item.sourceUrl,
      })
    );
  };

  const transparentHeader = tab === 'home' && !searchOpen && !scrolled;

  return (
    <div className="cinema-app relative min-h-screen pb-24 text-[#f3efe6] lg:pb-14">
      <div id="glow" aria-hidden="true" />

      {/* 顶部导航栏：桌面端完整导航 + 移动端精简顶栏（右上角搜索图标，不再压在海报底部） */}
      <header
        className={`fixed inset-x-0 top-0 z-30 transition-all duration-300 ${
          transparentHeader
            ? 'bg-gradient-to-b from-[#08090b]/72 via-[#08090b]/28 to-transparent'
            : 'bg-[#08090b]/82 backdrop-blur-2xl'
        }`}
      >
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-4 px-4 lg:h-16 lg:px-6">
          <div className="flex items-center gap-6">
            <button
              type="button"
              onClick={() => {
                setSearchOpen(false);
                setTab('home');
              }}
              className="flex shrink-0 items-center gap-2.5 text-left transition-opacity hover:opacity-90"
            >
              <BrandMark className="h-7 w-7 shrink-0 lg:h-8 lg:w-8" />
              <BrandWordmark className="text-[16px] lg:text-[17px]" />
            </button>

            <nav className="hidden items-center gap-1 text-sm lg:flex">
              {([
                { id: 'home', label: '发现' },
                { id: 'library', label: '片库' },
                { id: 'live', label: '直播' },
              ] as const).map((nav) => (
                <button
                  key={nav.id}
                  type="button"
                  onClick={() => {
                    setSearchOpen(false);
                    if (nav.id === 'live' && liveCount > 0) {
                      router.push('/live');
                    } else {
                      setTab(nav.id);
                    }
                  }}
                  className={`rounded-full px-4 py-1.5 transition-colors ${
                    tab === nav.id
                      ? 'bg-white/12 font-medium text-[#f3efe6]'
                      : 'text-white/60 hover:bg-white/5 hover:text-white'
                  }`}
                  style={tab === nav.id ? { color: 'var(--a)' } : undefined}
                >
                  {nav.label}
                </button>
              ))}
            </nav>
          </div>

          {/* 桌面端单框搜索 */}
          <form
            onSubmit={handleSearchSubmit}
            className="hidden w-full max-w-sm items-center gap-2 rounded-full border border-white/12 bg-white/[0.06] px-3.5 py-1.5 backdrop-blur-md transition focus-within:border-[#dba64a]/60 focus-within:bg-[#0d0f14]/90 lg:flex"
          >
            <svg className="h-4 w-4 shrink-0 text-white/45" fill="none" stroke="currentColor" strokeWidth="1.8" viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="11" cy="11" r="7" />
              <path strokeLinecap="round" d="M20 20l-3.5-3.5" />
            </svg>
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索电影、剧集、演员"
              enterKeyHint="search"
              aria-label="搜索片名"
              className="min-w-0 flex-1 bg-transparent text-xs text-[#f3efe6] placeholder:text-white/40 focus:outline-none"
            />
            {query && (
              <button
                type="button"
                aria-label="清空"
                onClick={() => setQuery('')}
                className="text-white/40 hover:text-white/80"
              >
                <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.8" viewBox="0 0 24 24" aria-hidden="true">
                  <path strokeLinecap="round" d="M6 6l12 12M18 6L6 18" />
                </svg>
              </button>
            )}
          </form>

          {/* 右侧操作按钮 */}
          <div className="flex shrink-0 items-center gap-2">
            {/* 移动端搜索触发按钮 */}
            <button
              type="button"
              onClick={openSearchOverlay}
              aria-label="搜索"
              className="glass flex h-9 w-9 items-center justify-center rounded-full text-white/85 hover:bg-white/15 lg:hidden"
            >
              <svg className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8" viewBox="0 0 24 24" aria-hidden="true">
                <circle cx="11" cy="11" r="7" />
                <path strokeLinecap="round" d="M20 20l-3.5-3.5" />
              </svg>
            </button>

            <div className="hidden items-center gap-2 lg:flex">
              {verified && user ? (
                <button
                  type="button"
                  onClick={() => setSettingsOpen(true)}
                  className="glass flex items-center gap-2 rounded-full px-3 py-1.5 text-xs text-white/85 transition-colors hover:bg-white/15"
                >
                  <span className="max-w-[96px] truncate font-medium">{user.username}</span>
                  <span
                    className="rounded-full px-1.5 py-0.5 font-mono text-[10px]"
                    style={
                      isAdmin
                        ? { background: 'var(--a)', color: '#08090b' }
                        : { background: 'rgba(255,255,255,.12)' }
                    }
                  >
                    {isAdmin ? '管理员' : '访客'}
                  </span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={openLogin}
                  className="rounded-full px-3.5 py-1.5 text-xs font-medium text-[#08090b]"
                  style={{ background: 'var(--a)' }}
                >
                  登录
                </button>
              )}
              <button
                type="button"
                onClick={() => setSettingsOpen(true)}
                aria-label="设置"
                className="glass flex h-9 w-9 items-center justify-center rounded-full text-white/75 hover:bg-white/15 hover:text-white"
              >
                <svg className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.7" viewBox="0 0 24 24" aria-hidden="true">
                  <circle cx="12" cy="12" r="3" />
                  <path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M19.1 4.9l-1.4 1.4M6.3 17.7l-1.4 1.4" />
                </svg>
              </button>
            </div>
          </div>
        </div>
      </header>

      {/* 映匣风格 Hero 大图轮播 */}
      {tab === 'home' && (
        <HeroCarousel
          items={heroSlides}
          activeIndex={heroIdx}
          scrolled={scrolled}
          railRef={railRef}
          onScrollRail={onHeroScroll}
          onSelectSlide={scrollHeroTo}
          onPlay={(slide) => void openDetail(siliconMovieToCatalogItem(slide))}
          onOpenDetail={(slide) => void openDetail(siliconMovieToCatalogItem(slide))}
        />
      )}

      {/* 主内容区 */}
      <div className={`relative z-10 mx-auto w-full max-w-7xl lg:px-6 ${tab === 'home' ? '' : 'pt-14 lg:pt-16'}`}>
        {tab === 'home' && (
          <div className="space-y-8 pb-6 pt-5 lg:space-y-10 lg:pt-7">
            {/* 继续观看（保留原有特色） */}
            <div className="px-4 lg:px-0">
              <ContinueWatching />
            </div>

            {/* 映匣风横向影片货架 */}
            {boards.map((board) => (
              <BoardShelf
                key={board.id}
                board={board}
                onOpenMovie={(m) => void openDetail(m)}
                onViewAll={() => setFullBoard(board)}
              />
            ))}
          </div>
        )}

        {tab === 'library' && (
          <LibraryPane onOpen={(item) => void openDetail(item)} onSearch={startMetaSearch} />
        )}

        {tab === 'live' && (
          <div className="flex min-h-[75vh] flex-col items-center justify-center px-6 text-center">
            <div className="relative mb-4 flex h-24 w-24 items-center justify-center rounded-full border border-white/10 bg-white/[0.04]">
              <svg className="h-12 w-12 text-white/70" fill="none" stroke="currentColor" strokeWidth="1.4" viewBox="0 0 24 24" aria-hidden="true">
                <rect x="2" y="7" width="20" height="14" rx="2" />
                <path strokeLinecap="round" d="M17 2l-5 5-5-5" />
              </svg>
            </div>
            {liveCount > 0 ? (
              <button
                type="button"
                className="rounded-full px-5 py-2.5 text-sm font-medium text-[#08090b]"
                style={{ background: 'var(--a)' }}
                onClick={() => router.push('/live')}
              >
                进入电视直播
              </button>
            ) : (
              <p className="text-sm tracking-wide text-white/60">直播源未配置</p>
            )}
          </div>
        )}
      </div>

      {/* 纯元数据搜片浮层（搜片不搜源 + 7大平台榜 + 大家都在搜 + 历史） */}
      {searchOpen && (
        <div className="fixed inset-0 z-40 overflow-y-auto bg-[#08090b]/96 backdrop-blur-md">
          <div className="mx-auto min-h-screen max-w-6xl px-4 pb-16 pt-4 lg:px-8 lg:pt-6">
            <div className="mb-5 flex items-center gap-2.5">
              <button
                type="button"
                className="glass inline-flex shrink-0 items-center gap-1 rounded-full px-3 py-1.5 text-xs text-white/85 hover:bg-white/15"
                onClick={closeSearch}
              >
                <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.8" viewBox="0 0 24 24" aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M15 18l-6-6 6-6" />
                </svg>
                <span>返回</span>
              </button>
              <form
                onSubmit={handleSearchSubmit}
                className="relative flex min-w-0 flex-1 items-center gap-2 overflow-hidden rounded-full border border-white/15 bg-[#101218] px-4 py-2 focus-within:border-[#E8A856]/65"
              >
                {searchProgress > 0 && (
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-y-0 left-0 bg-gradient-to-r from-[#E8A856]/10 to-[#E8A856]/25 transition-all duration-150"
                    style={{ width: `${Math.min(100, Math.round(searchProgress))}%` }}
                  />
                )}
                <svg className="relative z-10 h-4 w-4 shrink-0 text-white/45" fill="none" stroke="currentColor" strokeWidth="1.8" viewBox="0 0 24 24" aria-hidden="true">
                  <circle cx="11" cy="11" r="7" />
                  <path strokeLinecap="round" d="M20 20l-3.5-3.5" />
                </svg>
                <input
                  ref={searchInputRef}
                  value={query}
                  onChange={(e) => {
                    const v = e.target.value;
                    setQuery(v);
                    if (!v.trim() && hasSearched) {
                      clearMetaSearch();
                    }
                  }}
                  placeholder="搜索电影、剧集或原名"
                  enterKeyHint="search"
                  className="relative z-10 min-w-0 flex-1 bg-transparent text-sm text-[#f3efe6] placeholder:text-white/40 focus:outline-none"
                />
                {query && !metaLoading && (
                  <button
                    type="button"
                    aria-label="清空"
                    onClick={clearMetaSearch}
                    className="relative z-10 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-white/15 text-white/70 hover:bg-white/25 hover:text-white"
                  >
                    <svg className="h-3 w-3" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24" aria-hidden="true">
                      <path strokeLinecap="round" d="M6 6l12 12M18 6L6 18" />
                    </svg>
                  </button>
                )}
                <button
                  type="submit"
                  className="relative z-10 shrink-0 rounded-full px-3.5 py-1 text-xs font-medium text-[#08090b] transition hover:brightness-110"
                  style={{ background: 'var(--a)' }}
                >
                  搜索
                </button>
              </form>
            </div>

            <MetaSearchPanel
              query={query}
              hasSearched={hasSearched}
              loading={metaLoading}
              items={metaItems}
              error={metaError}
              history={searchHistory}
              onClearHistory={() => {
                clearMetaSearchHistory();
                setSearchHistory([]);
              }}
              onSearchWord={(word) => startMetaSearch(word)}
              onSelectItem={openMetaItemDetail}
            />
          </div>
        </div>
      )}

      {/* 映匣双栏详情弹窗 */}
      {active && (
        <MovieDetailModal
          movie={active}
          hits={hits}
          hitsLoading={hitsLoading}
          isAdmin={isAdmin}
          onClose={() => setActive(null)}
          onPlay={play}
        />
      )}

      {/* 完整榜单网格浮层 */}
      {fullBoard && (
        <div
          className="fixed inset-0 z-40 overflow-y-auto bg-black/82 backdrop-blur-md lg:flex lg:items-center lg:justify-center lg:p-6"
          onClick={() => setFullBoard(null)}
        >
          <div
            className="mx-auto min-h-screen w-full max-w-5xl bg-[#0b0c10] px-4 pb-12 pt-4 lg:min-h-0 lg:max-h-[88vh] lg:overflow-y-auto lg:rounded-3xl lg:border lg:border-white/12 lg:p-7"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-5 flex items-center justify-between">
              <div>
                <h2 className="font-serif text-lg font-semibold lg:text-xl">{fullBoard.name}</h2>
                {fullBoard.sub && (
                  <p className="mt-0.5 text-xs text-white/45">{fullBoard.sub}</p>
                )}
              </div>
              <button
                type="button"
                aria-label="关闭榜单"
                className="glass flex h-9 w-9 items-center justify-center rounded-full text-white/80 hover:bg-white/15"
                onClick={() => setFullBoard(null)}
              >
                <svg className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8" viewBox="0 0 24 24" aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6 6l12 12M18 6L6 18" />
                </svg>
              </button>
            </div>
            <div className="grid grid-cols-3 gap-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 lg:gap-4">
              {fullBoard.items.map((item) => (
                <SiliconPosterCard
                  key={`${fullBoard.id}-${item.id}`}
                  title={item.t}
                  poster={item.poster}
                  rating={item.r}
                  ratings={item.ratings}
                  year={item.y}
                  date={item.d}
                  type={item.ty}
                  accent={item.a}
                  onClick={() => void openDetail(item)}
                />
              ))}
            </div>
          </div>
        </div>
      )}

      {/* 暗黑毛玻璃设置面板 */}
      {settingsOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 backdrop-blur-sm lg:items-center lg:p-6"
          onClick={() => setSettingsOpen(false)}
        >
          <div
            className="glass w-full max-w-lg rounded-t-3xl border-b-0 bg-[#101218]/95 p-5 lg:rounded-3xl lg:border-b"
            style={{ paddingBottom: 'calc(24px + env(safe-area-inset-bottom))' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-white/20 lg:hidden" />
            <div className="mb-4 flex items-center justify-between">
              <h3 className="font-serif text-lg font-semibold">设置</h3>
              <button
                type="button"
                className="text-xs text-white/50 hover:text-white"
                onClick={() => setSettingsOpen(false)}
              >
                关闭
              </button>
            </div>

            {/* 账号与角色区 */}
            <div className="mb-4 flex items-center justify-between rounded-2xl border border-white/10 bg-white/[0.04] p-3.5">
              <div>
                <div className="flex items-center gap-2 text-sm font-medium">
                  <span>{verified && user ? user.username : '未登录'}</span>
                  {verified && user && (
                    <span
                      className="rounded-full px-2 py-0.5 font-mono text-[10px]"
                      style={
                        isAdmin
                          ? { background: 'var(--a)', color: '#08090b' }
                          : { background: 'rgba(255,255,255,.12)', color: '#f3efe6' }
                      }
                    >
                      {isAdmin ? '管理员' : '访客'}
                    </span>
                  )}
                </div>
                <div className="mt-0.5 text-[11px] text-white/45">
                  {verified
                    ? isAdmin
                      ? '拥有片源维护、订阅同步与用户/邀请码管理权限'
                      : '当前为访客权限，片源由管理员统一维护'
                    : '登录后可跨设备同步观看记录与偏好设置'}
                </div>
              </div>
              {verified ? (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    className="rounded-xl border border-white/15 bg-white/10 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-white/20 active:scale-95"
                    onClick={() => {
                      setSettingsOpen(false);
                      setAccountOpen(true);
                    }}
                  >
                    {isAdmin ? '邀请码' : '账号'}
                  </button>
                  <button
                    type="button"
                    className="rounded-xl bg-white/5 px-2 py-1.5 text-xs text-white/50 hover:bg-white/10 hover:text-white"
                    onClick={() => {
                      setSettingsOpen(false);
                      void logout();
                    }}
                  >
                    退出
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  className="rounded-xl px-3.5 py-1.5 text-xs font-medium text-[#08090b]"
                  style={{ background: 'var(--a)' }}
                  onClick={() => {
                    setSettingsOpen(false);
                    openLogin();
                  }}
                >
                  登录
                </button>
              )}
            </div>

            {/* 通用播放偏好 */}
            <div className="mb-4 divide-y divide-white/10 rounded-2xl border border-white/10 bg-white/[0.04] px-4">
              <SettingToggle
                title="自动连播下一集"
                desc="当前集播完后自动切入下一集"
                checked={autoplayNext}
                onChange={(v) => updateSettings({ autoplayNext: v })}
              />
              <SettingToggle
                title="智能过滤切片广告"
                desc="播放 HLS 时自动跳过常见插播广告分片"
                checked={adFilter}
                onChange={(v) => updateSettings({ adFilter: v })}
              />
              <SettingToggle
                title="自动跳过已标记片头/片尾"
                desc="命中自定义跳过区间时自动跳转"
                checked={autoSkipSegments}
                onChange={(v) => updateSettings({ autoSkipSegments: v })}
              />
              <SettingToggle
                title="音量放大 (1.8×)"
                desc="提升偏小声片源响度（默认关闭）"
                checked={volumeBoost}
                onChange={(v) => updateSettings({ volumeBoost: v })}
              />
            </div>

            {/* 数据清理 */}
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                className="rounded-xl bg-white/10 py-2.5 text-xs text-white/85 hover:bg-white/15"
                onClick={() => {
                  void clearAllHistory();
                  toast('已清空观看记录', 'success');
                }}
              >
                清空观看记录
              </button>
              <button
                type="button"
                className="rounded-xl bg-white/10 py-2.5 text-xs text-white/85 hover:bg-white/15"
                onClick={() => {
                  try {
                    localStorage.removeItem(FASTEST_SOURCES_KEY);
                  } catch {}
                  toast('已清理本地测速缓存', 'success');
                }}
              >
                清理本地缓存
              </button>
            </div>

            {/* 管理员专属入口 */}
            {isAdmin && (
              <div className="mt-4 border-t border-white/10 pt-4">
                <div className="mb-2 font-mono text-[10px] uppercase tracking-wider" style={{ color: 'var(--a)' }}>
                  管理员控制台
                </div>
                <div className="divide-y divide-white/10 overflow-hidden rounded-2xl border border-white/10 bg-white/[0.04]">
                  <button
                    type="button"
                    className="flex w-full items-center justify-between px-4 py-3 text-left text-xs font-medium text-[#f3efe6] transition hover:bg-white/[0.06] active:scale-[0.99]"
                    onClick={() => {
                      setSettingsOpen(false);
                      setAccountOpen(true);
                    }}
                  >
                    <span className="flex items-center gap-2.5">
                      <svg className="h-4 w-4 shrink-0" style={{ color: 'var(--a)' }} fill="none" stroke="currentColor" strokeWidth="1.7" viewBox="0 0 24 24" aria-hidden="true">
                        <path strokeLinecap="round" strokeLinejoin="round" d="M15 7a2 2 0 11-4 0 2 2 0 014 0zM4 20a6 6 0 0112 0M17 11h4m-2-2v4" />
                      </svg>
                      <span>生成与管理邀请码 / 用户列表</span>
                    </span>
                    <span className="font-mono text-white/40">›</span>
                  </button>
                  <button
                    type="button"
                    className="flex w-full items-center justify-between px-4 py-3 text-left text-xs font-medium text-[#f3efe6] transition hover:bg-white/[0.06] active:scale-[0.99]"
                    onClick={() => {
                      setSettingsOpen(false);
                      setSourceOpen(true);
                    }}
                  >
                    <span className="flex items-center gap-2.5">
                      <svg className="h-4 w-4 shrink-0" style={{ color: 'var(--a)' }} fill="none" stroke="currentColor" strokeWidth="1.7" viewBox="0 0 24 24" aria-hidden="true">
                        <rect x="3" y="4" width="18" height="6" rx="1.5" />
                        <rect x="3" y="14" width="18" height="6" rx="1.5" />
                        <circle cx="7" cy="7" r="0.8" fill="currentColor" />
                        <circle cx="7" cy="17" r="0.8" fill="currentColor" />
                      </svg>
                      <span>管理点播片源与直播订阅</span>
                    </span>
                    <span className="font-mono text-white/40">›</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {mountedPanels.source && (
        <SourceManagerDrawer open={sourceOpen} onClose={() => setSourceOpen(false)} />
      )}
      {mountedPanels.account && (
        <AccountPanel open={accountOpen} onClose={() => setAccountOpen(false)} />
      )}

      {/* 移动端底部毛玻璃 Dock */}
      {!searchOpen && !active && !fullBoard && (
        <nav
          aria-label="主导航"
          className="fixed inset-x-0 bottom-0 z-30 border-t border-white/15 bg-[#0b0d12]/95 shadow-[0_-8px_28px_rgba(0,0,0,0.88)] backdrop-blur-xl lg:hidden"
          style={{ paddingBottom: 'calc(8px + env(safe-area-inset-bottom))' }}
        >
          <div className="mx-auto grid max-w-[480px] grid-cols-4 pt-2">
            <DockButton label="发现" active={tab === 'home'} onClick={() => setTab('home')} icon="compass" />
            <DockButton label="片库" active={tab === 'library'} onClick={() => setTab('library')} icon="grid" />
            <DockButton label="直播" active={tab === 'live'} onClick={() => setTab('live')} icon="live" />
            <DockButton label="设置" active={false} onClick={() => setSettingsOpen(true)} icon="gear" />
          </div>
        </nav>
      )}
    </div>
  );
}

/** 映匣风横向海报货架（桌面端支持左右箭头翻页，移动端平滑横滑） */
function BoardShelf({
  board,
  onOpenMovie,
  onViewAll,
}: {
  board: DisplayBoard;
  onOpenMovie: (item: DisplayCatalogItem) => void;
  onViewAll: () => void;
}) {
  const scrollerRef = useRef<HTMLDivElement>(null);

  const scrollByPage = (dir: -1 | 1) => {
    const el = scrollerRef.current;
    if (!el) return;
    el.scrollBy({ left: dir * Math.max(320, el.clientWidth * 0.8), behavior: 'smooth' });
  };

  if (!board.items.length) return null;

  return (
    <section className="relative px-4 lg:px-0">
      <div className="mb-3 flex items-end justify-between gap-3">
        <div>
          <h2 className="font-serif text-lg font-semibold tracking-tight text-[#f3efe6] lg:text-xl">
            {board.name}
          </h2>
          {board.sub && (
            <p className="mt-0.5 text-[11px] text-white/45 lg:text-xs">{board.sub}</p>
          )}
        </div>
        <div className="flex items-center gap-1.5">
          <div className="hidden items-center gap-1 lg:flex">
            <button
              type="button"
              aria-label={`向左滚动 ${board.name}`}
              onClick={() => scrollByPage(-1)}
              className="glass flex h-7 w-7 items-center justify-center rounded-full text-white/70 transition hover:bg-white/15 hover:text-white"
            >
              <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.8" viewBox="0 0 24 24" aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" d="M15 18l-6-6 6-6" />
              </svg>
            </button>
            <button
              type="button"
              aria-label={`向右滚动 ${board.name}`}
              onClick={() => scrollByPage(1)}
              className="glass flex h-7 w-7 items-center justify-center rounded-full text-white/70 transition hover:bg-white/15 hover:text-white"
            >
              <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.8" viewBox="0 0 24 24" aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" d="M9 18l6-6-6-6" />
              </svg>
            </button>
          </div>
          <button
            type="button"
            onClick={onViewAll}
            className="inline-flex items-center gap-0.5 rounded-full px-2 py-1 text-[11px] text-white/55 transition hover:text-[#f3efe6]"
          >
            <span>查看全部</span>
            <svg className="h-3 w-3" fill="none" stroke="currentColor" strokeWidth="1.8" viewBox="0 0 24 24" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="M9 18l6-6-6-6" />
            </svg>
          </button>
        </div>
      </div>

      <div
        ref={scrollerRef}
        className="no-scrollbar -mx-4 flex gap-3 overflow-x-auto px-4 pb-1 lg:mx-0 lg:gap-4 lg:px-0"
      >
        {board.items.map((item) => (
          <SiliconPosterCard
            key={`${board.id}-${item.id}`}
            title={item.t}
            poster={item.poster}
            rating={item.r}
            ratings={item.ratings}
            year={item.y}
            date={item.d}
            type={item.ty}
            accent={item.a}
            onClick={() => onOpenMovie(item)}
            className="w-[118px] flex-shrink-0 sm:w-[136px] lg:w-[168px]"
          />
        ))}
      </div>
    </section>
  );
}

function SettingToggle({
  title,
  desc,
  checked,
  onChange,
}: {
  title: string;
  desc: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-3 py-3 text-xs">
      <div>
        <div className="font-medium text-white/90">{title}</div>
        <div className="mt-0.5 text-[10px] text-white/45">{desc}</div>
      </div>
      <button
        type="button"
        aria-pressed={checked}
        className="relative h-6 w-11 shrink-0 rounded-full transition-colors"
        style={{ background: checked ? 'var(--a)' : 'rgba(255,255,255,.15)' }}
        onClick={() => onChange(!checked)}
      >
        <span
          className="absolute top-0.5 h-5 w-5 rounded-full bg-[#08090b] transition-all"
          style={{ left: checked ? 22 : 2 }}
        />
      </button>
    </div>
  );
}

function DockButton({
  label,
  active,
  onClick,
  icon,
}: {
  label: string;
  active: boolean;
  onClick: () => void;
  icon: 'compass' | 'grid' | 'live' | 'gear';
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="relative flex flex-col items-center gap-1 py-1 transition-colors"
      style={{ color: active ? 'var(--a)' : 'rgba(243,239,230,.75)' }}
    >
      {active && (
        <span
          aria-hidden="true"
          className="absolute -top-2 h-0.5 w-7 rounded-full"
          style={{ background: 'var(--a)', boxShadow: '0 0 8px var(--a)' }}
        />
      )}
      {icon === 'compass' && (
        <svg className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.7" viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="12" cy="12" r="9" />
          <path strokeLinecap="round" strokeLinejoin="round" d="M16 8l-2.2 5.8L8 16l2.2-5.8L16 8z" />
        </svg>
      )}
      {icon === 'grid' && (
        <svg className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.7" viewBox="0 0 24 24" aria-hidden="true">
          <rect x="3" y="3" width="7" height="7" rx="1" />
          <rect x="14" y="3" width="7" height="7" rx="1" />
          <rect x="3" y="14" width="7" height="7" rx="1" />
          <rect x="14" y="14" width="7" height="7" rx="1" />
        </svg>
      )}
      {icon === 'live' && (
        <svg className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.7" viewBox="0 0 24 24" aria-hidden="true">
          <rect x="2" y="7" width="20" height="14" rx="2" />
          <path strokeLinecap="round" d="M17 2l-5 5-5-5" />
        </svg>
      )}
      {icon === 'gear' && (
        <svg className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.7" viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="12" cy="12" r="3" />
          <path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M19.1 4.9l-1.4 1.4M6.3 17.7l-1.4 1.4" />
        </svg>
      )}
      <span className={`text-[11px] leading-none ${active ? 'font-semibold' : 'font-medium'}`}>{label}</span>
    </button>
  );
}

function LibraryPane({
  onOpen,
  onSearch,
}: {
  onOpen: (item: DisplayCatalogItem) => void;
  onSearch: (q: string) => void;
}) {
  const [lib, setLib] = useState({ type: '全部', region: '全部', year: '全部', sort: '热度' });
  const [keyword, setKeyword] = useState('');
  const [items, setItems] = useState<DisplayCatalogItem[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);

  const load = async (reset: boolean, next = lib, nextPage = reset ? 1 : page) => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ ...next, page: String(nextPage) });
      const res = await fetch(`/api/library?${qs.toString()}`);
      if (res.status === 401) {
        window.dispatchEvent(new CustomEvent('libretv:unauthorized'));
        return;
      }
      const data = (await res.json()) as { total?: number; items?: DisplayCatalogItem[] };
      setTotal(data.total || 0);
      setItems((prev) => (reset ? data.items || [] : [...prev, ...(data.items || [])]));
      setPage(nextPage + 1);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load(true);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const setFilter = (key: keyof typeof lib, val: string) => {
    const next = { ...lib, [key]: val };
    setLib(next);
    void load(true, next, 1);
  };

  const shown = keyword.trim()
    ? items.filter((i) => i.t.toLowerCase().includes(keyword.trim().toLowerCase()))
    : items;

  const chip = (on: boolean) =>
    on
      ? { background: 'var(--a)', color: '#08090b', fontWeight: 600 }
      : { background: 'rgba(255,255,255,.07)', color: 'rgba(243,239,230,.65)' };

  return (
    <div className="px-4 pb-6 pt-4 lg:px-0 lg:pt-6">
      <form
        className="glass mb-4 flex max-w-xl items-center gap-2 rounded-full px-4 py-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (keyword.trim()) onSearch(keyword);
        }}
      >
        <svg className="h-4 w-4 shrink-0 text-white/45" fill="none" stroke="currentColor" strokeWidth="1.8" viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="11" cy="11" r="7" />
          <path strokeLinecap="round" d="M20 20l-3.5-3.5" />
        </svg>
        <input
          value={keyword}
          onChange={(e) => setKeyword(e.target.value)}
          placeholder="筛选片名，回车全网搜片源"
          className="flex-1 bg-transparent text-xs text-white placeholder:text-white/40 focus:outline-none lg:text-sm"
        />
        {keyword.trim() && (
          <button
            type="submit"
            className="shrink-0 rounded-full px-3 py-1 text-[11px] font-medium text-[#08090b]"
            style={{ background: 'var(--a)' }}
          >
            搜索
          </button>
        )}
      </form>

      <div className="mb-5 space-y-2.5 text-xs">
        <div className="no-scrollbar flex gap-5 overflow-x-auto border-b border-white/10 pb-2.5">
          {['全部', '电影', '剧集', '动画', '综艺'].map((v) => (
            <button
              key={v}
              type="button"
              className={lib.type === v ? 'font-semibold text-white' : 'text-white/50 hover:text-white'}
              onClick={() => setFilter('type', v)}
            >
              {v}
            </button>
          ))}
        </div>
        <div className="no-scrollbar flex gap-2 overflow-x-auto">
          {['全部', '大陆', '港台', '欧美', '日韩'].map((v) => (
            <button
              key={v}
              type="button"
              className="rounded-full px-3 py-1"
              style={chip(lib.region === v)}
              onClick={() => setFilter('region', v)}
            >
              {v}
            </button>
          ))}
        </div>
        <div className="no-scrollbar flex gap-2 overflow-x-auto">
          {['全部', '2026', '2025', '2024', '更早'].map((v) => (
            <button
              key={v}
              type="button"
              className="rounded-full px-3 py-1 font-mono"
              style={chip(lib.year === v)}
              onClick={() => setFilter('year', v)}
            >
              {v}
            </button>
          ))}
        </div>
        <div className="flex items-center justify-between pt-1">
          <div className="flex gap-2">
            {['热度', '评分', '最新'].map((v) => (
              <button
                key={v}
                type="button"
                className={`rounded-lg px-2.5 py-1 text-[11px] ${
                  lib.sort === v
                    ? 'border border-white/35 bg-white/10 text-white'
                    : 'text-white/45 hover:text-white'
                }`}
                onClick={() => setFilter('sort', v)}
              >
                按{v}
              </button>
            ))}
          </div>
          <span className="font-mono text-[10px] text-white/40 lg:text-xs">
            共 {total} 部 · 按{lib.sort}排序
          </span>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 lg:gap-4">
        {shown.map((item) => (
          <SiliconPosterCard
            key={`${item.id}-${item.t}`}
            title={item.t}
            poster={item.poster}
            rating={item.r}
            ratings={item.ratings}
            year={item.y}
            date={item.d}
            type={item.ty}
            accent={item.a}
            onClick={() => onOpen(item)}
          />
        ))}
      </div>

      <div className="mt-6 text-center">
        {!loading && shown.length === 0 && (
          <p className="py-8 text-xs text-white/40">当前筛选条件下暂无影片</p>
        )}
        {items.length > 0 && !loading && (
          <button
            type="button"
            className="glass rounded-full px-5 py-2 text-xs text-white/75 hover:bg-white/15"
            onClick={() => void load(false)}
          >
            加载更多
          </button>
        )}
        {loading && <span className="font-mono text-xs text-white/40">片库加载中…</span>}
      </div>
    </div>
  );
}

function useSelectedSources(): SourceConfig[] {
  const customAPIs = useAppStore((s) => s.customAPIs);
  const envSources = useAppStore((s) => s.envSources);
  const selectedKeys = useAppStore((s) => s.selectedKeys);
  const sourceHealth = useAppStore((s) => s.sourceHealth);
  const subscriptions = useAppStore((s) => s.subscriptions);
  return useMemo(() => {
    const seen = new Set<string>();
    return selectedKeys
      .map((key) => resolveSource({ customAPIs, envSources }, key))
      .filter((s): s is SourceConfig => {
        if (!s || !validateSourceUrl(s.url) || seen.has(s.key)) return false;
        seen.add(s.key);
        return true;
      })
      .filter((s) => !isSourceDisabled({ sourceHealth }, s.key))
      .filter((s) => !isInDisabledSubscription({ subscriptions }, s.key));
  }, [customAPIs, envSources, selectedKeys, sourceHealth, subscriptions]);
}

function pickMatchedHits(title: string, list: SearchResultItem[]): SearchResultItem[] {
  const matched = list.filter((item) => item.name?.includes(title) || title.includes(item.name || ''));
  return (matched.length ? matched : list).slice(0, 8);
}

/** 并发查源（单源 3 秒超时断路 + 渐进回调 + 最快源记忆） */
async function searchTitleFast(
  title: string,
  sources: SourceConfig[],
  yellowFilter: boolean,
  opts?: { onProgress?: (hits: SearchResultItem[]) => void; isStale?: () => boolean }
): Promise<SearchResultItem[]> {
  if (!sources.length) return [];
  const ordered = sortSourcesBySpeed(sources);
  const aggregated: SearchResultItem[] = [];
  const seen = new Set<string>();

  await Promise.allSettled(
    ordered.map(async (source) => {
      const controller = new AbortController();
      const timer = window.setTimeout(() => controller.abort(), SOURCE_TIMEOUT_MS);
      const started = performance.now();
      try {
        const res = await api.search(title, [source], yellowFilter, { signal: controller.signal });
        if (opts?.isStale?.()) return;
        const list = res.list || [];
        if (list.length > 0) {
          recordSourceSpeed(source.key, performance.now() - started);
          let changed = false;
          for (const item of list) {
            const key = `${item.sourceKey}:${item.vodId}`;
            if (seen.has(key)) continue;
            seen.add(key);
            aggregated.push(item);
            changed = true;
          }
          if (changed) {
            opts?.onProgress?.(pickMatchedHits(title, aggregated));
          }
        }
      } catch {
        /* 3s 超时或单源异常直接断路跳过 */
      } finally {
        window.clearTimeout(timer);
      }
    })
  );

  return pickMatchedHits(title, aggregated);
}
