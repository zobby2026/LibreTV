'use client';

import { useEffect, useState } from 'react';
import {
  inferSiliconMediaType,
  toMetadataProxyUrl,
  type SiliconMovieDetails,
} from '@/lib/silicon';

const detailsCache = new Map<string, SiliconMovieDetails | null>();
const inflightMap = new Map<string, Promise<SiliconMovieDetails | null>>();

export function fetchSiliconDetailsCached(
  id: string | number,
  type: string,
  title?: string
): Promise<SiliconMovieDetails | null> {
  const mediaType = inferSiliconMediaType(type);
  const idStr = String(id).trim();
  const titleStr = (title || '').trim();
  const isNumeric = /^\d+$/.test(idStr);

  if (!isNumeric && !titleStr) return Promise.resolve(null);

  const cacheKey = isNumeric ? `${mediaType}:${idStr}` : `${mediaType}:t:${titleStr}`;
  if (detailsCache.has(cacheKey)) {
    return Promise.resolve(detailsCache.get(cacheKey) ?? null);
  }
  const existing = inflightMap.get(cacheKey);
  if (existing) return existing;

  const params = new URLSearchParams({ type: mediaType, language: 'zh-CN' });
  if (isNumeric) params.set('id', idStr);
  if (titleStr) params.set('title', titleStr);

  const p = fetch(`/api/silicon/details?${params.toString()}`)
    .then((res) => (res.ok ? (res.json() as Promise<SiliconMovieDetails>) : null))
    .then((data) => {
      const normalized = data && data.source !== 'none' ? data : null;
      detailsCache.set(cacheKey, normalized);
      return normalized;
    })
    .catch(() => {
      detailsCache.set(cacheKey, null);
      return null;
    })
    .finally(() => {
      inflightMap.delete(cacheKey);
    });

  inflightMap.set(cacheKey, p);
  return p;
}

/**
 * 复用艺术字标题组件（MetadataProxy 三级回退）：
 * 1. 默认走 Worker 中继 /v1/proxy/images.tmdb.org/t/p/w500/...
 * 2. 若 Workers 中继不通，自动回退直连 https://images.tmdb.org/...
 * 3. 若图片加载失败或无 logo，回退到纯文本标题
 */
export function TitleLogo({
  id,
  type,
  title,
  initialLogo,
  fetchPriority,
  size = 'hero',
}: {
  id: string | number;
  type: string;
  title: string;
  initialLogo?: string;
  fetchPriority?: 'high' | 'low' | 'auto';
  size?: 'hero' | 'detail';
}) {
  const mediaType = inferSiliconMediaType(type);
  const cacheKey = /^\d+$/.test(String(id).trim())
    ? `${mediaType}:${String(id).trim()}`
    : `${mediaType}:t:${title.trim()}`;

  const [rawLogo, setRawLogo] = useState<string>(
    () => initialLogo || detailsCache.get(cacheKey)?.logo || ''
  );
  const [stage, setStage] = useState<'proxy' | 'direct' | 'text'>(() => {
    const existing = initialLogo || detailsCache.get(cacheKey)?.logo || '';
    return existing ? 'proxy' : 'text';
  });

  useEffect(() => {
    if (initialLogo) {
      setRawLogo(initialLogo);
      setStage('proxy');
      return;
    }

    let cancelled = false;
    void fetchSiliconDetailsCached(id, type, title).then((details) => {
      if (cancelled) return;
      const found = details?.logo || '';
      if (found) {
        setRawLogo(found);
        setStage('proxy');
      } else {
        setRawLogo('');
        setStage('text');
      }
    });

    return () => {
      cancelled = true;
    };
  }, [id, initialLogo, title, type]);

  const { proxyUrl, directUrl } = toMetadataProxyUrl(rawLogo);
  const activeSrc = stage === 'proxy' ? proxyUrl : stage === 'direct' ? directUrl : '';

  const textClass =
    size === 'hero'
      ? 'mb-2 font-serif text-[34px] font-bold leading-tight tracking-tight text-[#f3efe6] lg:text-5xl'
      : 'font-serif text-2xl font-bold leading-tight text-[#f3efe6] lg:text-3xl';

  const imgClass =
    size === 'hero'
      ? 'max-h-14 w-auto max-w-[82%] object-contain object-left drop-shadow-[0_6px_18px_rgba(0,0,0,0.65)] lg:max-h-20'
      : 'max-h-12 w-auto max-w-[78%] object-contain object-left drop-shadow-[0_4px_14px_rgba(0,0,0,0.65)] lg:max-h-16';

  if (!activeSrc || stage === 'text') {
    return size === 'hero' ? <h1 className={textClass}>{title}</h1> : <h2 className={textClass}>{title}</h2>;
  }

  const imgEl = (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={activeSrc}
      alt={title}
      fetchPriority={fetchPriority}
      decoding="async"
      className={imgClass}
      onError={() => {
        setStage((prev) => {
          if (prev === 'proxy' && directUrl && directUrl !== proxyUrl) {
            return 'direct';
          }
          return 'text';
        });
      }}
    />
  );

  return size === 'hero' ? (
    <h1 className="mb-2 flex items-end">{imgEl}</h1>
  ) : (
    <h2 className="flex items-end">{imgEl}</h2>
  );
}
