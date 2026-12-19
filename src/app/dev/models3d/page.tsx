import { notFound } from 'next/navigation';
import { Models3DDev } from '@/components/dev/Models3DDev';

/** Banc de proves dels models 3D: només a `next dev` (o amb DIVAS_DEV_PAGES=1). */
export default function Models3DPage() {
  if (process.env.NODE_ENV !== 'development' && process.env.DIVAS_DEV_PAGES !== '1') notFound();
  return <Models3DDev />;
}
