import { describe, it, expect } from 'vitest';
import { statusTint, hasStatusFx3D } from '@/lib/three/statusFx3d';

describe('estats al model 3D', () => {
  it('tint de la pell com a l\'app Píxel: pedra > morint > verí', () => {
    expect(statusTint([], 0)).toBeNull();
    expect(statusTint(['poisoned'], 0)![1]).toBe(1);
    expect(statusTint(['poisoned', 'petrified'], 0)).toEqual([0.62, 0.6, 0.56]);
    expect(statusTint(['poisoned', 'dying'], 0)![0]).toBe(1);
  });
  it('partícules només als estats que en tenen', () => {
    expect(hasStatusFx3D(['prone', 'grappled'])).toBe(false);
    expect(hasStatusFx3D(['stunned'])).toBe(true);
  });
});
