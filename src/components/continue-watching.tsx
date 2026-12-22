'use client';

import Link from 'next/link';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, upsertHistory } from '@/lib/db';
import { resolveSource, useAppStore } from '@/lib/store';
import { buildWatchUrl } from '@/lib/utils';
import { SmartImage } from './smart-image';

/**
 * 继续观看：横向滑动卡片，数据直接读本地 IndexedDB 的观看历史。
 * 统一适配映匣暗黑视觉（固定 #dba64a 进度条 + 简洁卡片排版，无历史时不占位）。
 */
export function ContinueWatching() {
  const history = useLiveQuery(
    () => db.history.orderBy('timestamp').reverse().limit(12).toArray(),
    []
  );
  const customAPIs = useAppStore((s) => s.customAPIs);
  const envSources = useAppStore((s) => s.envSources);
  const imageProxyMode = useAppStore((s) => s.imageProxyMode);
  const customImageProxy = useAppStore((s) => s.customImageProxy);

  if (!history || history.length === 0) return null;

  const items = history
    .map((entry) => ({
      entry,
      source: resolveSource({ customAPIs, envSources }, entry.sourceKey),
    }))
    .filter((x) => x.source);

  if (items.length === 0) return null;

  return (
    <section aria-label="继续观看">
      <div className="mb-3 flex items-end justify-between">
        <h2 className="font-serif text-lg font-semibold tracking-tight text-[#f3efe6] lg:text-xl">
          继续观看
        </h2>
        <span className="font-mono text-[11px] text-white/45">最近 {items.length} 条</span>
      </div>

      <div className="no-scrollbar -mx-4 flex snap-x gap-3 overflow-x-auto px-4 pb-1 lg:mx-0 lg:gap-4 lg:px-0">
        {items.map(({ entry, source }) => {
          const hasProgress =
            entry.playbackPosition > 10 &&
            entry.duration > 0 &&
            entry.playbackPosition < entry.duration * 0.95;
          const percent = hasProgress
            ? Math.max(2, Math.round((entry.playbackPosition / entry.duration) * 100))
            : 0;
          const episodeLabel =
            entry.totalEpisodes > 1 ? `第 ${entry.episodeIndex + 1} 集` : '继续播放';

          const href = buildWatchUrl({
            sourceKey: entry.sourceKey,
            vodId: entry.vodId,
            index: entry.episodeIndex,
            title: entry.title,
            sourceUrl: source?.url,
            detail: source?.detail,
          });

          return (
            <Link
              key={entry.id}
              href={href}
              onClick={() => {
                upsertHistory({ ...entry, timestamp: Date.now() }).catch(() => {});
              }}
              className="group w-[118px] shrink-0 snap-start transition-transform duration-200 hover:-translate-y-1 focus-visible:outline-none sm:w-[136px] lg:w-[168px]"
            >
              <div className="relative aspect-[2/3] overflow-hidden rounded-xl border border-white/10 bg-[#111318]">
                {entry.pic ? (
                  <SmartImage
                    url={entry.pic}
                    mode={imageProxyMode}
                    customProxy={customImageProxy}
                    alt={entry.title}
                    className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center p-3 text-center font-serif text-xs text-white/45">
                    {entry.title}
                  </div>
                )}

                <div className="pointer-events-none absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-black/88 via-black/35 to-transparent" />

                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/30 opacity-0 transition-opacity duration-200 group-hover:opacity-100"
                >
                  <span className="flex h-10 w-10 items-center justify-center rounded-full border border-white/25 bg-[#08090b]/80 text-[#f3efe6] backdrop-blur-md">
                    <svg className="ml-0.5 h-4 w-4 fill-current" viewBox="0 0 24 24">
                      <path d="M8 5v14l11-7z" />
                    </svg>
                  </span>
                </span>

                {percent > 0 && (
                  <div className="absolute inset-x-0 bottom-0 h-[3px] bg-white/20">
                    <div className="h-full bg-[#dba64a]" style={{ width: `${percent}%` }} />
                  </div>
                )}
              </div>

              <div className="mt-2 truncate text-xs font-medium text-[#f3efe6]/95 transition-colors group-hover:text-white lg:text-[13px]">
                {entry.title}
              </div>
              <div className="mt-0.5 truncate font-mono text-[10px] text-white/45">
                {episodeLabel}
              </div>
            </Link>
          );
        })}
      </div>
    </section>
  );
}
