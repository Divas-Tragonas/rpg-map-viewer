/**
 * Assets 3D en una branca d'un repositori de GitHub (servidor `/api/a3d/...` quan no hi ha
 * `DIVAS_ASSETS_DIR`, p. ex. a Vercel). Pur: testejable.
 *
 * - `DIVAS_ASSETS_GITHUB_TOKEN` (opcional): només per a un repositori privat; token amb lectura de
 *   continguts (només servidor). Sense token, el repositori ha de ser públic (v7.16).
 * - `DIVAS_ASSETS_GITHUB_REPO`: `propietari/repositori` (per defecte el de l'app).
 * - `DIVAS_ASSETS_GITHUB_REF`: branca (per defecte `models-mobil`).
 * - `DIVAS_ASSETS_GITHUB_PREFIX`: subcarpeta dins de la branca (per defecte, l'arrel).
 */
export interface GithubAssets { token: string; repo: string; ref: string; prefix: string }

export function githubAssetsConfig(env: Record<string, string | undefined>): GithubAssets | null {
  const token = env.DIVAS_ASSETS_GITHUB_TOKEN?.trim() ?? '';
  const repo = env.DIVAS_ASSETS_GITHUB_REPO?.trim() || 'Divas-Tragonas/rpg-map-viewer';
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo) || repo.split('/').some(s => /^\.+$/.test(s))) return null;
  const ref = env.DIVAS_ASSETS_GITHUB_REF?.trim() || 'models-mobil';
  const prefix = (env.DIVAS_ASSETS_GITHUB_PREFIX ?? '').trim().replace(/^\/+|\/+$/g, '');
  return { token, repo, ref, prefix };
}

function encodedPath(gh: GithubAssets, rel: string): string {
  return (gh.prefix ? `${gh.prefix}/${rel}` : rel).split('/').map(encodeURIComponent).join('/');
}

/** URL de l'API de continguts per a `rel` (ja validat amb `safeAssetPath`). Repositori privat (amb token). */
export function githubContentsUrl(gh: GithubAssets, rel: string): string {
  return `https://api.github.com/repos/${gh.repo}/contents/${encodedPath(gh, rel)}?ref=${encodeURIComponent(gh.ref)}`;
}

/** URL directa del fitxer en un repositori públic (sense token): `raw.githubusercontent.com`. */
export function githubRawUrl(gh: GithubAssets, rel: string): string {
  const ref = gh.ref.split('/').map(encodeURIComponent).join('/');
  return `https://raw.githubusercontent.com/${gh.repo}/${ref}/${encodedPath(gh, rel)}`;
}
