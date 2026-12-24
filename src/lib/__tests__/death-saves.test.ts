import { describe, expect, it } from 'vitest';
import { applyDeathSave, applyHp, deathConditions, deathPhase, migrateDown, turnSkips } from '@/lib/rules/death-saves';
import { nextActive } from '@/lib/turn';
import type { Player } from '@/types';

const P = (o: Partial<Player> = {}): Player => ({ id: 1, name: 'A', color: '#fff', x: 0, y: 0, visible: true, hp: 0, hpMax: 20, ...o });

describe('tirades de salvació', () => {
  it('caure a 0 comença sense punts i «Morint»', () => {
    const r = applyHp(P({ hp: 5 }), -9, { hit: true });
    expect(r).toEqual({ hp: 0, deathSaves: { s: 0, f: 0 } });
    expect(deathPhase(P(r), false)).toBe('dying');
    expect(deathConditions(['poisoned'], 'dying')).toEqual(['poisoned', 'dying']);
  });
  it('un cop a 0 és una fallada, dues si és crític, i els botons de vida no en són cap', () => {
    const p = P({ deathSaves: { s: 1, f: 0 } });
    expect(applyHp(p, -3, { hit: true }).deathSaves).toEqual({ s: 1, f: 1 });
    expect(applyHp(p, -3, { hit: true, crit: true }).deathSaves).toEqual({ s: 1, f: 2 });
    expect(applyHp(p, -3).deathSaves).toEqual({ s: 1, f: 0 });
  });
  it('dany massiu: cal confirmar la mort', () => {
    expect(deathPhase(P(applyHp(P({ hp: 5 }), -25, { hit: true })), false)).toBe('confirm');
    expect(deathPhase(P(applyHp(P({ hp: 5 }), -24, { hit: true })), false)).toBe('dying');
    expect(deathPhase(P(applyHp(P(), -20, { hit: true })), false)).toBe('confirm');
  });
  it('una cura esborra els punts i els estats', () => {
    const r = applyHp(P({ deathSaves: { s: 2, f: 2 } }), 4);
    expect(r).toEqual({ hp: 4 });
    expect(deathConditions(['dying', 'prone'], 'up')).toEqual(['prone']);
  });
  it('tres èxits: estable; un cop el fa tornar a tirar des de zero', () => {
    const r = applyDeathSave(P({ deathSaves: { s: 2, f: 1 } }), 'ok');
    expect(deathPhase(P(r), false)).toBe('stable');
    expect(applyHp(P(r), -1, { hit: true }).deathSaves).toEqual({ s: 0, f: 1 });
  });
  it('naturals i mort', () => {
    expect(applyDeathSave(P(), 'nat20')).toEqual({ hp: 1 });
    expect(applyDeathSave(P({ deathSaves: { s: 0, f: 1 } }), 'nat1').deathSaves).toEqual({ s: 0, f: 3 });
    expect(applyDeathSave(P({ deathSaves: { s: 0, f: 3 } }), 'die').dead).toBe(true);
  });
  it('el torn para a qui està morint i se salta els estables i els morts', () => {
    const ps = [P({ id: 1, hp: 9 }), P({ id: 2, deathSaves: { s: 0, f: 1 } }), P({ id: 3, deathSaves: { s: 3, f: 0 } }), P({ id: 4, deathSaves: { s: 0, f: 3 } })];
    const sk = turnSkips({ pl_4: true }, ps), order = ['pl_1', 'pl_2', 'pl_3', 'pl_4'];
    expect(nextActive(order, 0, sk).index).toBe(1);
    expect(nextActive(order, 1, sk)).toEqual({ index: 0, wraps: 1 });
  });
  it('partides antigues: derrotat a 0 de vida passa a «Morint»; una mort confirmada no', () => {
    const m = migrateDown([P({ id: 1 }), P({ id: 2, deathSaves: { s: 0, f: 3 } })], { pl_1: true, pl_2: true, lib_1: true }, {});
    expect(m.defeated).toEqual({ pl_2: true, lib_1: true });
    expect(m.conditions).toEqual({ pl_1: ['dying'] });
  });
});
