import { describe, it, expect } from 'vitest';
import { githubAssetsConfig, githubContentsUrl, githubRawUrl } from '@/lib/three/githubAssets';

describe('githubAssets', () => {
  it('sense token: repositori públic (token buit)', () => {
    expect(githubAssetsConfig({}))
      .toEqual({ token: '', repo: 'Divas-Tragonas/rpg-map-viewer', ref: 'models-mobil', prefix: '' });
    expect(githubAssetsConfig({ DIVAS_ASSETS_GITHUB_TOKEN: '  ' })?.token).toBe('');
  });

  it('URL directa de raw.githubusercontent.com', () => {
    const gh = githubAssetsConfig({ DIVAS_ASSETS_GITHUB_PREFIX: 'a3d', DIVAS_ASSETS_GITHUB_REF: 'feat/x y' })!;
    expect(githubRawUrl(gh, 'models/foc #1.glb'))
      .toBe('https://raw.githubusercontent.com/Divas-Tragonas/rpg-map-viewer/feat/x%20y/a3d/models/foc%20%231.glb');
  });

  it('valors per defecte: repo de l\'app i branca models-mobil', () => {
    expect(githubAssetsConfig({ DIVAS_ASSETS_GITHUB_TOKEN: 't' }))
      .toEqual({ token: 't', repo: 'Divas-Tragonas/rpg-map-viewer', ref: 'models-mobil', prefix: '' });
  });

  it('rebutja un repo mal format', () => {
    expect(githubAssetsConfig({ DIVAS_ASSETS_GITHUB_TOKEN: 't', DIVAS_ASSETS_GITHUB_REPO: '../x' })).toBeNull();
  });

  it('construeix la URL amb prefix, branca i noms codificats', () => {
    const gh = githubAssetsConfig({ DIVAS_ASSETS_GITHUB_TOKEN: 't', DIVAS_ASSETS_GITHUB_PREFIX: '/assets3d/', DIVAS_ASSETS_GITHUB_REF: 'a b' })!;
    expect(githubContentsUrl(gh, 'fx/tex/foc #1.png'))
      .toBe('https://api.github.com/repos/Divas-Tragonas/rpg-map-viewer/contents/assets3d/fx/tex/foc%20%231.png?ref=a%20b');
  });
});
