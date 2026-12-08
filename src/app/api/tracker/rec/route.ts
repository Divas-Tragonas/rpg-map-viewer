import type { NextRequest } from 'next/server';
import { appendFile, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

/**
 * Gravacions del tracker (v5.57): el tracker (al PC o a l'iPhone) hi puja a trossos el vídeo de la
 * càmera, el registre del que fa el programa i captures del que veu, i es desen a
 * `recordings/<id>/` dins del projecte (fora de git), per analitzar-les després.
 * `POST ?id=<gravació>&kind=video|log|file&name=<fitxer>` amb el cos en brut: `video` i `log`
 * s'afegeixen al final del fitxer; `file` el crea (o el substitueix).
 * Només funciona amb el servidor del PC (`npm run dev`). En un desplegament sense disc (Vercel)
 * respon 501 `no-disk` i el tracker desa la gravació al mateix aparell (v5.58, `recorder.ts`).
 */
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const SAFE = /^[\w.-]{1,80}$/;

export async function POST(request: NextRequest) {
  const q = request.nextUrl.searchParams;
  const id = q.get('id') ?? '', kind = q.get('kind') ?? '', name = q.get('name') ?? '';
  if (!SAFE.test(id) || !SAFE.test(name) || name.startsWith('.') || !['video', 'log', 'file'].includes(kind)) {
    return Response.json({ error: 'paràmetres' }, { status: 400 });
  }
  if (process.env.VERCEL) return Response.json({ error: 'no-disk' }, { status: 501 });
  const dir = path.join(process.cwd(), 'recordings', id);
  const buf = Buffer.from(await request.arrayBuffer());
  try {
    await mkdir(dir, { recursive: true });
    if (kind === 'file') await writeFile(path.join(dir, name), buf);
    else await appendFile(path.join(dir, name), buf);
  } catch (e) {
    return Response.json({ error: `no es pot desar: ${(e as Error).message}` }, { status: 500 });
  }
  return Response.json({ ok: true, dir: `recordings/${id}`, bytes: buf.length });
}
