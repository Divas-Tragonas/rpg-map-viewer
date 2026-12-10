import { defineConfig } from 'vitest/config';
import path from 'node:path';

// Tests de la lògica pura (`src/**/*.test.ts`): regles, geometria, càmera, contrasenya.
// No hi ha DOM ni canvas: el que en depèn es prova a mà o amb Playwright.
export default defineConfig({
  resolve: { alias: { '@': path.resolve(__dirname, 'src') } },
  test: { include: ['src/**/*.test.ts'], environment: 'node' },
});
