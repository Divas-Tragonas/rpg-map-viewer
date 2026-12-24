/** Mostres (GLSL) dels mapes dels materials il·luminats; si el material no en porta, un valor neutre. */
import { normalSwizzle } from '../data';
import type { FxMatInput } from './contract';

const tex = (k: string) => 't_' + k.replace(/[^A-Za-z0-9_]/g, '_').replace(/_{2,}/g, '_').replace(/^_/, '');

/** canals X i Y crus (0..1) del mapa de normals `key` a `uv` (convenció de three): per a `fxNormalMap` */
export const nrmAt = (inp: FxMatInput, key: string, uv: string): string =>
  inp.textures[key] ? `texture2D(${tex(key)}, ${uv}).${normalSwizzle(inp.textures[key])}` : 'vec2(0.5)';

/** metall, rugositat i oclusió del mapa físic `key` a `uv` */
export const physAt = (inp: FxMatInput, key: string, uv: string): string =>
  inp.textures[key] ? `texture2D(${tex(key)}, ${uv}).rgb` : 'vec3(0.0, 0.7, 1.0)';
