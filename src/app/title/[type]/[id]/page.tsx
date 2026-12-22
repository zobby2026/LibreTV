import { TitleDetailClient } from '@/components/title-detail-client';

interface TitlePageProps {
  params: Promise<{ type: string; id: string }>;
  searchParams: Promise<{ t?: string; y?: string }>;
}

export default async function TitleDetailPage({ params, searchParams }: TitlePageProps) {
  const { type, id } = await params;
  const sp = await searchParams;
  const normalizedType = type === 'tv' ? 'tv' : 'movie';
  const title = typeof sp.t === 'string' && sp.t.trim() ? sp.t.trim() : decodeURIComponent(id);
  const yearNum = sp.y ? Number(sp.y) : NaN;
  const year = Number.isFinite(yearNum) && yearNum > 0 ? yearNum : undefined;

  return (
    <TitleDetailClient
      id={decodeURIComponent(id)}
      type={normalizedType}
      title={title}
      year={year}
    />
  );
}
