'use client';

import { useRouter } from 'next/navigation';
import { buildWatchUrl } from '@/lib/utils';
import type { SearchResultItem } from '@/lib/types';
import { useAuth } from './auth';
import { MovieDetailModal } from './movie-detail-modal';

interface TitleDetailClientProps {
  id: string;
  type: 'movie' | 'tv';
  title: string;
  year?: number;
}

export function TitleDetailClient({ id, type, title, year }: TitleDetailClientProps) {
  const router = useRouter();
  const { isAdmin } = useAuth();

  const handleClose = () => {
    if (typeof window !== 'undefined' && window.history.length > 1) {
      router.back();
    } else {
      router.push('/');
    }
  };

  const handlePlay = (
    hit: SearchResultItem,
    opts?: { index?: number; episodeUrl?: string }
  ) => {
    router.push(
      buildWatchUrl({
        sourceKey: hit.sourceKey,
        vodId: hit.vodId,
        index: opts?.index,
        episodeUrl: opts?.episodeUrl,
        title: hit.name,
        sourceUrl: hit.sourceUrl,
      })
    );
  };

  return (
    <div className="min-h-screen bg-[#08090b] text-[#f3efe6]">
      <MovieDetailModal
        variant="page"
        movie={{
          id,
          t: title || id,
          y: year,
          ty: type === 'tv' ? '剧集' : '电影',
        }}
        hits={[]}
        hitsLoading={false}
        isAdmin={isAdmin}
        onClose={handleClose}
        onPlay={handlePlay}
      />
    </div>
  );
}
