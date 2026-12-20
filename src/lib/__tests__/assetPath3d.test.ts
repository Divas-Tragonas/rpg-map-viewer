import { describe, expect, it } from 'vitest';
import { assetContentType, assetIsHashed, safeAssetPath } from '@/lib/three/assetPath';

describe('servidor d\'assets 3D', () => {
  it('no deixa sortir de la carpeta', () => {
    expect(safeAssetPath(['maps', '..', 'x'])).toBeNull();
    expect(safeAssetPath(['C:', 'x'])).toBeNull();
    expect(safeAssetPath(['maps', 'a.glb'])).toBe('maps/a.glb');
  });

  it('tipus dels fitxers dels escenaris (GLB, cenital, alçades, Universal VTT)', () => {
    expect(assetContentType('maps/m.1a2b3c4d.hi.glb')).toBe('model/gltf-binary');
    expect(assetContentType('maps/m.1a2b3c4d.cenital.webp')).toBe('image/webp');
    expect(assetContentType('maps/m.1a2b3c4d.alcades.png')).toBe('image/png');
    expect(assetContentType('maps/m.1a2b3c4d.dd2vtt')).toBe('application/json');
    expect(assetContentType('maps/m.exe')).toBeNull();
  });

  it('els fitxers amb hash dels escenaris tenen memòria cau immutable', () => {
    expect(assetIsHashed('maps/masmorra_prova.a6ba2857.hi.glb')).toBe(true);
    expect(assetIsHashed('maps/masmorra_prova.a6ba2857.cenital.webp')).toBe(true);
    expect(assetIsHashed('maps/masmorra_prova.a6ba2857.alcades.png')).toBe(true);
    expect(assetIsHashed('maps/masmorra_prova.a6ba2857.dd2vtt')).toBe(true);
    expect(assetIsHashed('catalog.json')).toBe(false);
  });
});
