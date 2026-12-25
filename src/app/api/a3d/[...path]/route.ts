import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { cookies } from 'next/headers';
import { safeAssetPath, assetContentType, assetIsHashed } from '@/lib/three/assetPath';
import { SITE_COOKIE, siteAuthEnabled, verifySessionToken } from '@/lib/site-auth';
import { githubAssetsConfig, githubContentsUrl } from '@/lib/three/githubAssets';

/**
 * Assets del mode 3D (models, animacions, mapes, miniatures i `catalog.json`). Dues fonts:
 *
 * 1. `DIVAS_ASSETS_DIR` (`.env.local` del PC del DM): la carpeta local. Pública com `/player`
 *    (veure `isPublicPath`): la tablet de la LAN la llegeix sense contrasenya.
 * 2. Si no hi ha carpeta però sí `DIVAS_ASSETS_GITHUB_TOKEN` (Vercel, v7.15): els fitxers són en una
 *    branca d'un repositori PRIVAT de GitHub. Aquí la ruta demana la sessió de la web (`SITE_PASSWORD`):
 *    sense contrasenya configurada no se serveix res, perquè els models no han de quedar oberts a
 *    internet. Es redirigeix a l'enllaç temporal que dona GitHub (`download_url`, amb un `token=` que
 *    caduca als pocs minuts): així el fitxer no passa per la funció de Vercel (límit de 4,5 MB per
 *    resposta) i el token de GitHub no surt mai del servidor.
 *
 * Sense cap de les dues → 404 i el 3D surt amb miniatures (v7.13).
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
  // Sense contrasenya a la web, la porta seria oberta: no se serveixen.
  if (!siteAuthEnabled()) return Response.json({ error: 'needs-site-password' }, { status: 403 });
  const token = (await cookies()).get(SITE_COOKIE)?.value;
  if (!(await verifySessionToken(token))) return Response.json({ error: 'login' }, { status: 401 });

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
