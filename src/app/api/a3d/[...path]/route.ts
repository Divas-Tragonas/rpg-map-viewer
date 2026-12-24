import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { safeAssetPath, assetContentType, assetIsHashed } from '@/lib/three/assetPath';

/**
 * Assets del mode 3D (models, animacions, mapes, miniatures i `catalog.json`). Viuen FORA del repo,
 * a la carpeta `DIVAS_ASSETS_DIR` (`.env.local` del PC del DM). Sense la variable (Vercel) → 404 i
 * el 3D surt amb miniatures (v7.13). Pública com `/player` (veure `isPublicPath`): la tablet la llegeix.
 */
export const dynamic = 'force-dynamic';

export async function GET(_req: Request, ctx: { params: Promise<{ path: string[] }> }) {
  const root = process.env.DIVAS_ASSETS_DIR;
  if (!root) return Response.json({ error: 'no-assets' }, { status: 404 });
  const rel = safeAssetPath((await ctx.params).path ?? []);
  const type = rel && assetContentType(rel);
  if (!rel || !type) return Response.json({ error: 'bad-path' }, { status: 400 });
  const abs = path.resolve(root, rel);
  if (!abs.startsWith(path.resolve(root) + path.sep)) return Response.json({ error: 'bad-path' }, { status: 400 });
  try {
    const st = await stat(abs);
    if (!st.isFile()) throw new Error('no-file');
    const data = await readFile(abs);
    return new Response(new Uint8Array(data), {
      headers: {
        'Content-Type': type,
        'Content-Length': String(data.length),
        'Cache-Control': assetIsHashed(rel) ? 'public, max-age=31536000, immutable' : 'no-cache',
      },
    });
  } catch {
    return Response.json({ error: 'not-found' }, { status: 404 });
  }
}
