import { describe, it, expect } from 'vitest';
import { personatgeKey, resolveModelId, type Catalog } from '@/lib/three/catalog';

const cat: Catalog = {
  version: 't',
  models: [
    { id: 'pc_liriandor', nom: 'Liriandor', rig: 'ELF_M', hi: 'a', lo: 'b' },
    { id: 'goblin_melee', nom: 'Goblin', rig: 'GOB_M', hi: 'a', lo: 'b' },
    { id: 'npc_knight', nom: 'Cavaller', rig: 'HUM_M', hi: 'a', lo: 'b' },
  ] as Catalog['models'],
  rigs: [],
  bestiari: { goblin: 'goblin_melee' },
  personatges: { liriandor: 'pc_liriandor', jaume: 'model_que_no_hi_es' },
};

describe('personatgeKey', () => {
  it('pren el primer nom sense accents i en minúscules', () => {
    expect(personatgeKey('Liriandor Líadon')).toBe('liriandor');
    expect(personatgeKey('  Àlex  ')).toBe('alex');
    expect(personatgeKey('')).toBe('');
    expect(personatgeKey(undefined)).toBe('');
  });
});

describe('resolveModelId amb personatges', () => {
  it('troba el model del jugador pel nom', () => {
    expect(resolveModelId(cat, { key: 'pl_3', name: 'Liriandor' })).toBe('pc_liriandor');
  });
  it('el model3d explícit mana sobre el nom', () => {
    expect(resolveModelId(cat, { key: 'pl_3', name: 'Liriandor', model3d: 'npc_knight' })).toBe('npc_knight');
  });
  it('un model que no és al catàleg no es fa servir (cartell)', () => {
    expect(resolveModelId(cat, { key: 'pl_1', name: 'Jaume III' })).toBeNull();
  });
  it('sense nom ni plantilla no hi ha model', () => {
    expect(resolveModelId(cat, { key: 'pl_9' })).toBeNull();
  });
  it('el bestiari segueix funcionant per als enemics', () => {
    expect(resolveModelId(cat, { key: 'lib_1', templateId: 'goblin' })).toBe('goblin_melee');
  });
});
