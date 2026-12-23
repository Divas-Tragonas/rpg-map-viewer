/**
 * Ruta segura dins de la carpeta d'assets 3D (servidor `/api/a3d/...`). Pura: sense `fs`, testejable.
 * Rebutja `..`, rutes absolutes, unitats i caràcters de control; retorna la ruta relativa normalitzada
 * amb `/` o `null`.
 */
export function safeAssetPath(parts: string[]): string | null {
  const segs: string[] = [];
  for (const raw of parts) {
    for (const p of raw.split(/[\\/]+/)) {
      if (p === '' || p === '.') continue;
      if (p === '..' || /[\x00-\x1f:]/.test(p)) return null;
      segs.push(p);
    }
  }
  return segs.length ? segs.join('/') : null;
}

const TYPES: Record<string, string> = {
  glb: 'model/gltf-binary', gltf: 'model/gltf+json', webp: 'image/webp', png: 'image/png',
  jpg: 'image/jpeg', jpeg: 'image/jpeg', json: 'application/json', bin: 'application/octet-stream',
  // Universal VTT dels escenaris 3D (cenital + graella + parets + portes + llums).
  dd2vtt: 'application/json',
  // Rampes de color dels efectes del joc (BC6H → Radiance HDR, v6.95).
  hdr: 'application/octet-stream',
  // Textures d'animació de vèrtexs (VAT) en float16 (v6.95).
  f16: 'application/octet-stream',
};

export function assetContentType(rel: string): string | null {
  const ext = rel.split('.').pop()?.toLowerCase() ?? '';
  return TYPES[ext] ?? null;
}

/** Els fitxers amb hash al nom (`wolf.3f9c1a.hi.glb`) no canvien mai: memòria cau immutable. */
export function assetIsHashed(rel: string): boolean {
  return /\.[0-9a-f]{6,}\.(?:(?:hi|lo|top|h|cenital|alcades)\.)?[a-z0-9]+$/i.test(rel.split('/').pop() ?? '');
}
