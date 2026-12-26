import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { safeAssetPath, assetContentType, assetIsHashed } from '@/lib/three/assetPath';
import { githubAssetsConfig, githubContentsUrl, githubRawUrl } from '@/lib/three/githubAssets';

/**
 * Assets del mode 3D (models, animacions, mapes, miniatures i `catalog.json`). Dues fonts:
 *
 * 1. `DIVAS_ASSETS_DIR` (`.env.local` del PC del DM): la carpeta local.
 * 2. Si no hi ha carpeta (Vercel): una branca d'un repositori de GitHub (per defecte `models-mobil` del
 *    de l'app, veure `githubAssets.ts`). Es redirigeix (302) al fitxer de GitHub: així no passa per la
 *    funció de Vercel (límit de 4,5 MB per resposta).
 *    - Repositori públic (sense token, v7.16): directe a `raw.githubusercontent.com`.
 *    - Repositori privat (`DIVAS_ASSETS_GITHUB_TOKEN`, v7.15): a l'enllaç temporal que dona l'API
 *      (`download_url`, amb un `token=` que caduca als pocs minuts). El token no surt del servidor.
 *
 * Pública com `/player` (veure `isPublicPath`): la pantalla de jugador la llegeix directament.
 *
 * Si la branca no hi és, GitHub torna 404 i el 3D surt amb miniatures (v7.13).
 */
export const dynamic = 'force-dynamic';

export async function GET(_req: Request, ctx: { params: Promise<{ path: string[] }> }) {
  const rel = safeAssetPath((await ctx.params).path ?? []);
  const type = rel && assetContentType(rel);
  if (!rel || !type) return Response.json({ error: 'bad-path' }, { status: 400 });

  const root = process.env.DIVAS_ASSETS_DIR;
  if (root) return serveLocal(root, rel, type);

  const gh = githubAssetsConfig(process.env);
  if (gh) return serveGithub(gh, rel);

  return Response.json({ error: 'no-assets' }, { status: 404 });
}

async function serveLocal(root: string, rel: string, type: string): Promise<Response> {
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

async function serveGithub(gh: NonNullable<ReturnType<typeof githubAssetsConfig>>, rel: string): Promise<Response> {
  if (!gh.token) {
    // Repositori públic: cap crida des del servidor. Els noms amb hash no canvien mai de contingut.
    const cache = assetIsHashed(rel) ? 'public, max-age=86400' : 'public, max-age=60';
    return new Response(null, { status: 302, headers: { Location: githubRawUrl(gh, rel), 'Cache-Control': cache } });
  }
  const res = await fetch(githubContentsUrl(gh, rel), {
    headers: {
      Authorization: `Bearer ${gh.token}`,
      Accept: 'application/vnd.github.object',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'rpg-map-viewer',
    },
    cache: 'no-store',
  });
  if (res.status === 404) return Response.json({ error: 'not-found' }, { status: 404 });
  if (!res.ok) return Response.json({ error: 'github', status: res.status }, { status: 502 });
  const info = await res.json().catch(() => null) as { type?: string; download_url?: string | null } | null;
  if (info?.type !== 'file' || !info.download_url) return Response.json({ error: 'not-found' }, { status: 404 });
  // L'enllaç porta un token que caduca: que el navegador no desi la redirecció.
  return new Response(null, { status: 302, headers: { Location: info.download_url, 'Cache-Control': 'private, no-store' } });
}
