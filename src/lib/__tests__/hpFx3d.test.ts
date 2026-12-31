import { beforeEach, describe, expect, it } from 'vitest';
import { _hpNumbers, _resetHpFx3D, hpFxBusy, noteHp3D, severity } from '@/lib/three/hpFx3d';

describe('vida al 3D (hpFx3d)', () => {
  beforeEach(() => _resetHpFx3D());

  it('el primer valor no compta (obrir una partida no és un cop)', () => {
    noteHp3D([{ key: 'lib_1', hp: 5, hpMax: 11 }], 0);
    expect(_hpNumbers()).toHaveLength(0);
    expect(hpFxBusy(0)).toBe(false);
  });

  it('el número és el que ha demanat el DM, no la vida perduda', () => {
    noteHp3D([{ key: 'lib_1', hp: 2, hpMax: 11, hitN: 1 }], 0);
    noteHp3D([{ key: 'lib_1', hp: 0, hpMax: 11, hitN: 2, hitD: -6 }], 100);
    expect(_hpNumbers().map(n => n.text)).toEqual(['6']);
  });

  it('una curació d\'un token ple surt igualment (+N)', () => {
    noteHp3D([{ key: 'pl_1', hp: 12, hpMax: 12, hitN: 3 }], 0);
    noteHp3D([{ key: 'pl_1', hp: 12, hpMax: 12, hitN: 4, hitD: 5 }], 50);
    expect(_hpNumbers().map(n => n.text)).toEqual(['+5']);
  });

  it('força com al Píxel', () => {
    expect(severity(1, 40)).toBe(0);
    expect(severity(5, 40)).toBe(1);
    expect(severity(10, 40)).toBe(2);
  });
});
