import { notFound } from 'next/navigation';
import { Models3DDev } from '@/components/dev/Models3DDev';
import { Lineup3DDev } from '@/components/dev/Lineup3DDev';

/**
 * Banc de proves dels models 3D: només a `next dev` (o amb DIVAS_DEV_PAGES=1).
 * Amb `?lineup=…`, filera de models a l'escala de l'app (proporcions; vegeu `Lineup3DDev`).
 */
export default async function Models3DPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  if (process.env.NODE_ENV !== 'development' && process.env.DIVAS_DEV_PAGES !== '1') notFound();
  const sp = await searchParams;
  const one = (k: string) => (Array.isArray(sp[k]) ? sp[k][0] : sp[k]) as string | undefined;
  const lineup = one('lineup');
  if (lineup) return <Lineup3DDev spec={lineup} gs={Number(one('gs') ?? 70) || 70} legacy={one('old') === '1'} />;
  return <Models3DDev />;
}
