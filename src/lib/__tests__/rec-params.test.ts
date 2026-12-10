import { describe, expect, it } from 'vitest';
import { recParams } from '@/lib/tracker/rec-params';

describe('gravacions del tracker', () => {
  it('accepta noms normals', () => {
    expect(recParams('2026-12-10_partida', 'video', 'camera.webm')).toEqual({ id: '2026-12-10_partida', kind: 'video', name: 'camera.webm' });
  });
  it('no deixa sortir de recordings/', () => {
    expect(recParams('..', 'file', 'next.config.ts')).toBeNull();
    expect(recParams('.', 'file', 'x.json')).toBeNull();
    expect(recParams('a/b', 'file', 'x.json')).toBeNull();
    expect(recParams('ok', 'file', '.env')).toBeNull();
    expect(recParams('ok', 'file', '../x')).toBeNull();
  });
  it('només tres tipus', () => {
    expect(recParams('ok', 'exe', 'x')).toBeNull();
  });
});
