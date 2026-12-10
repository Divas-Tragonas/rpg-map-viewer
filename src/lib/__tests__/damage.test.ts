import { describe, expect, it } from 'vitest';
import { applyDefenses } from '@/lib/rules/damage';

describe('applyDefenses', () => {
  it('sense tipus ni defenses, el dany tal qual (enter i mai negatiu)', () => {
    expect(applyDefenses(7.8, undefined, undefined).final).toBe(7);
    expect(applyDefenses(-3, 'fire', {}).final).toBe(0);
  });
  it('immunitat, resistència i vulnerabilitat', () => {
    expect(applyDefenses(10, 'fire', { immunities: ['fire'] }).final).toBe(0);
    expect(applyDefenses(9, 'fire', { resistances: ['fire'] }).final).toBe(4);
    expect(applyDefenses(9, 'fire', { vulnerabilities: ['fire'] }).final).toBe(18);
    expect(applyDefenses(9, 'fire', { resistances: ['fire'], vulnerabilities: ['fire'] }).final).toBe(9);
  });
  it('les resistències a armes no màgiques no compten contra un atac màgic', () => {
    const d = { nonMagicResistances: ['slashing' as const] };
    expect(applyDefenses(10, 'slashing', d, false).final).toBe(5);
    expect(applyDefenses(10, 'slashing', d, true).final).toBe(10);
  });
});
