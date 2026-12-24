import { describe, it, expect } from 'vitest';
import { frameCues, isLongSpell, tokenAtPoint, type CueFrame, type CueToken } from '@/lib/three/events';

const tok = (key: string, x: number, o: Partial<CueToken> = {}): CueToken =>
  ({ key, x, z: 0, r: 0.5, side: key.startsWith('pl_') ? 'pl' : 'enemy', hp: 10, down: false, ...o });
const frame = (tokens: CueToken[], o: Partial<CueFrame> = {}): CueFrame =>
  ({ combat: true, activeKey: null, tokens, spells: [], ...o });

describe('frameCues (esdeveniments d\'escena 3D)', () => {
  it('el primer fotograma no dispara res', () => {
    expect(frameCues(null, frame([tok('pl_1', 0)], { activeKey: 'pl_1' }))).toEqual({ attacks: [], ones: [], loose: [] });
  });

  it('torn nou → emote_ready del token del torn', () => {
    const a = frame([tok('pl_1', 0), tok('lib_1', 2)], { activeKey: 'pl_1' });
    const b = frame([tok('pl_1', 0), tok('lib_1', 2)], { activeKey: 'lib_1' });
    expect(frameCues(a, b).ones).toEqual([{ key: 'lib_1', slot: 'emote_ready' }]);
  });

  it('cop sense origen: ataca el del torn, cos a cos si és a tocar', () => {
    const a = frame([tok('pl_1', 0), tok('lib_1', 1.5)], { activeKey: 'pl_1' });
    const b = frame([tok('pl_1', 0), tok('lib_1', 1.5, { hp: 6 })], { activeKey: 'pl_1' });
    expect(frameCues(a, b).attacks).toEqual([{ attacker: 'pl_1', victim: 'lib_1', kind: 'melee' }]);
  });

  it('el cop del DM diu l\'arma (v6.45): passa a l\'atac', () => {
    const a = frame([tok('pl_1', 0), tok('lib_1', 1.5, { hitN: 1 })]);
    const b = frame([tok('pl_1', 0), tok('lib_1', 1.5, { hp: 6, hitN: 2, hitK: 'melee', hitA: 'pl_1', hitW: 'espasa' })]);
    expect(frameCues(a, b).attacks).toEqual([{ attacker: 'pl_1', victim: 'lib_1', kind: 'melee', weapon: 'espasa' }]);
  });

  it('lluny de l\'abast → attack_ranged', () => {
    const a = frame([tok('pl_1', 0), tok('lib_1', 9)], { activeKey: 'pl_1' });
    const b = frame([tok('pl_1', 0), tok('lib_1', 9, { hp: 6 })], { activeKey: 'pl_1' });
    expect(frameCues(a, b).attacks[0].kind).toBe('ranged');
  });

  it('el cop del DM (HpHit) mana sobre el torn: atacant i tipus', () => {
    const a = frame([tok('pl_1', 0), tok('pl_2', 1), tok('lib_1', 1.5, { hitN: 1 })], { activeKey: 'pl_1' });
    const b = frame([tok('pl_1', 0), tok('pl_2', 1), tok('lib_1', 1.5, { hp: 4, hitN: 2, hitK: 'spell', hitA: 'pl_2' })], { activeKey: 'pl_1' });
    expect(frameCues(a, b).attacks).toEqual([{ attacker: 'pl_2', victim: 'lib_1', kind: 'cast' }]);
  });

  it('sense torn ni origen, un cop no fa atacar ningú', () => {
    const a = frame([tok('pl_1', 0), tok('lib_1', 1)]);
    const b = frame([tok('pl_1', 0), tok('lib_1', 1, { hp: 3 })]);
    expect(frameCues(a, b).attacks).toEqual([]);
  });

  it('efecte nou damunt d\'un token → aquest llança (curt o llarg)', () => {
    const t = [tok('pl_1', 0), tok('lib_1', 4)];
    const a = frame(t);
    const b = frame(t, { spells: [{ id: 's1', x: 0.2, z: 0, long: true }, { id: 's2', x: 20, z: 0, long: false }] });
    expect(frameCues(a, b).attacks).toEqual([{ attacker: 'pl_1', victim: null, kind: 'cast_long', spell: 's1' }]);
    expect(frameCues(a, b).loose).toEqual(['s2']);
    expect(frameCues(b, b)).toEqual({ attacks: [], ones: [], loose: [] });
  });

  it('el conjur i el seu dany al mateix fotograma: primer el conjur, que el cop és seu', () => {
    const a = frame([tok('pl_1', 0), tok('lib_1', 4, { hitN: 1 })]);
    const b = frame([tok('pl_1', 0), tok('lib_1', 4, { hp: 2, hitN: 2, hitK: 'spell', hitA: 'pl_1', hitW: 'fire_bolt' })],
      { spells: [{ id: 's1', x: 0, z: 0, long: false }] });
    expect(frameCues(a, b).attacks.map(x => x.spell ?? x.weapon)).toEqual(['s1', 'fire_bolt']);
  });

  it('empenta: hit en començar el moviment forçat', () => {
    const a = frame([tok('lib_1', 0)]);
    const b = frame([tok('lib_1', 0, { forced: true })]);
    expect(frameCues(a, b).ones).toEqual([{ key: 'lib_1', slot: 'hit' }]);
    expect(frameCues(b, b).ones).toEqual([]);
  });

  it('victòria: fi del combat amb tots els enemics a terra → els jugadors drets celebren', () => {
    const a = frame([tok('pl_1', 0), tok('pl_2', 1, { down: true }), tok('lib_1', 3, { down: true })]);
    const b = frame(a.tokens, { combat: false });
    expect(frameCues(a, b).ones).toEqual([{ key: 'pl_1', slot: 'emote_victory' }]);
    const c = frame([tok('pl_1', 0), tok('lib_1', 3)]);
    expect(frameCues(c, frame(c.tokens, { combat: false })).ones).toEqual([]);
  });

  it('efectes llargs: àrees i alès', () => {
    expect(isLongSpell('fireball')).toBe(true);
    expect(isLongSpell('breath_fire')).toBe(true);
    expect(isLongSpell('lightning')).toBe(false);
    expect(isLongSpell('fire_bolt', 15)).toBe(true);
  });
});

describe('tokenAtPoint (qui rep una màgia)', () => {
  const toks = [tok('pl_1', 0), tok('lib_1', 3), tok('lib_2', 3.6)];
  it('el token que té el punt a dins; si en són dos, el més proper', () => {
    expect(tokenAtPoint(toks, 3, 0)).toBe('lib_1');
    expect(tokenAtPoint(toks, 3.4, 0)).toBe('lib_2');
  });
  it('al terra, lluny de tothom: ningú', () => {
    expect(tokenAtPoint(toks, 6, 0)).toBeNull();
    expect(tokenAtPoint(toks, 0.7, 0)).toBeNull();
    expect(tokenAtPoint(toks, 0.7, 0, r => r * 1.6)).toBe('pl_1');
  });
});
