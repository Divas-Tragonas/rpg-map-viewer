import { describe, it, expect } from 'vitest';
import { weaponOf, weaponHint, spellLook, isWeaponKind, isSpellLook } from '@/lib/three/attackFx';
import { nextHpHit } from '@/lib/sprites/hitfx';

describe('weaponOf (arma pel nom de l\'atac)', () => {
  it('armes del bestiari i de les fitxes', () => {
    expect(weaponOf('Espasa curta')).toBe('espasa');
    expect(weaponOf('Espasa llarga (a dues mans)')).toBe('espasa');
    expect(weaponOf('Espasa gran')).toBe('espasa_gran');
    expect(weaponOf('Cimitarra')).toBe('cimitarra');
    expect(weaponOf('Daga')).toBe('daga');
    expect(weaponOf('Destral de mà')).toBe('destral');
    expect(weaponOf('Destral gran')).toBe('destral_gran');
    expect(weaponOf('Maça')).toBe('maça');
    expect(weaponOf('Martell de guerra')).toBe('martell');
    expect(weaponOf('Glaive')).toBe('alabarda');
    expect(weaponOf('Javelina')).toBe('javelina');
    expect(weaponOf('Llança')).toBe('llança');
    expect(weaponOf('Bastó')).toBe('basto');
    expect(weaponOf("Bàcul d'aranya")).toBe('basto');
    expect(weaponOf('Garrot gran')).toBe('garrot');
    expect(weaponOf('Ballesta de mà (CON 13)')).toBe('ballesta');
    expect(weaponOf('Arc llarg')).toBe('arc');
    expect(weaponOf('Fona')).toBe('fona');
    expect(weaponOf('Longsword')).toBe('espasa');
  });
  it('atacs naturals i noms que no diuen res → res a la mà', () => {
    expect(weaponOf('Mossegada')).toBeNull();
    expect(weaponOf('Urpes')).toBeNull();
    expect(weaponOf('Puny podrit')).toBeNull();
    expect(weaponOf('Toc paralitzant (CON 18)')).toBeNull();
    expect(weaponOf('Atac')).toBeNull();
    expect(weaponOf(undefined)).toBeNull();
  });
  it('a distància sense arma al nom → arc; un atac natural a distància, res', () => {
    expect(weaponOf('Atac a distància', 'ranged')).toBe('arc');
    expect(weaponOf('Mossegada', 'ranged')).toBeNull();
  });
});

describe('spellLook', () => {
  it('forma i color de cada família', () => {
    expect(spellLook('fireball').shape).toBe('bolt');
    expect(spellLook('magic_missile').count).toBe(3);
    expect(spellLook('ray_of_frost').shape).toBe('ray');
    expect(spellLook('breath_fire').shape).toBe('breath');
    expect(spellLook('shield').shape).toBe('aura');
    expect(spellLook('cure_wounds').shape).toBe('touch');
  });
  it('desconeguda → arcana a les mans, amb el color que es doni', () => {
    expect(spellLook('xyz', '#123456')).toMatchObject({ shape: 'hands', color: '#123456' });
  });
  it('arma i màgia no es confonen', () => {
    expect(isWeaponKind('espasa')).toBe(true);
    expect(isWeaponKind('fireball')).toBe(false);
    expect(isSpellLook('fireball')).toBe(true);
  });
});

describe('HpHit.w', () => {
  it('viatja dins del cop només si n\'hi ha', () => {
    expect(nextHpHit(undefined, -5, 'melee', 'pl_1', 'espasa')).toEqual({ d: -5, n: 1, k: 'melee', a: 'pl_1', w: 'espasa' });
    expect(nextHpHit(undefined, -5, 'melee', 'pl_1', null)).toEqual({ d: -5, n: 1, k: 'melee', a: 'pl_1' });
  });
});

describe('weaponHint (el que viatja a HpHit.w, v6.68)', () => {
  it('el nom mana; un atac natural guarda l\'arma; si no, el tipus de dany', () => {
    expect(weaponHint('Cimitarra', 'melee', 'slashing')).toBe('cimitarra');
    expect(weaponHint('Mossegada', 'melee', 'piercing')).toBe('mans');
    expect(weaponHint('Atac amb arma', 'melee', 'slashing')).toBe('espasa');
    expect(weaponHint('Atac amb arma', 'melee', 'bludgeoning')).toBe('maça');
    expect(weaponHint('Atac', 'ranged', 'piercing')).toBe('arc');
    expect(weaponHint('Toc paralitzant', 'melee', 'cold')).toBe('mans');
    expect(weaponHint('Atac especial', 'melee', 'necrotic')).toBeNull();
  });
});
