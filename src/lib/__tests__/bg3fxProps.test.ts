/**
 * B8: totes les propietats dels efectes de les 36 màgies que no són «per defecte» les llegeix el reproductor
 * (src/lib/three/bg3fx/player.ts) o són a la llista justificada d'IGNORADES.
 *
 * «Per defecte» = el valor més freqüent d'aquella propietat entre tots els components del mateix tipus de les 36 màgies
 * (l'exportador escriu totes les propietats de cada component). Una propietat que té el mateix valor a tots els
 * components no cal llegir-la: el reproductor ja fa servir aquest valor (o no en depèn).
 *
 * «Llegida» = el nom sencer, o el que queda després d'un dels prefixos que el reproductor concatena (P + 'Color'),
 * apareix entre cometes a player.ts. Per afegir-ne una: llegir-la a player.ts, o posar-la a IGNORADES amb el motiu.
 *
 * Les dades són al WORK de proves (fora del repositori): `BG3FX_DIR` o D:\DIVAS\DIVASRPG3D_prova_magies\assets3d\fx.
 * Si no hi són, el test es salta.
 */
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const PROVA = 'D:/DIVAS/DIVASRPG3D_prova_magies/assets3d/fx';
const FX = process.env.BG3FX_DIR ?? (process.env.DIVAS_ASSETS_DIR ? `${process.env.DIVAS_ASSETS_DIR}/fx` : fs.existsSync(PROVA) ? PROVA : '');
const PLAYER = path.resolve(__dirname, '../three/bg3fx/player.ts');
const SPELL = path.resolve(__dirname, '../three/bg3fx/spell.ts');
const has = fs.existsSync(path.join(FX, 'spells.json'));

/** prefixos que player.ts concatena amb el nom curt */
const PREFIXES = [
  'Particle.Appearance.Render Options - Axis Aligned.', 'Particle.Appearance.Render Options - Flipbook.',
  'Particle.Appearance.', 'System.Appearance.', 'Material Appearance.', 'Model Appearance.', 'Scale And Rotation.',
  'Appearance.', 'Scale By Particle Distance.', 'Scale By Effect Distance.',
];

/**
 * Propietats que no es llegeixen, amb el motiu. Clau: `<tipus>|<propietat>`, o `*|<propietat>` per a tots els tipus.
 */
const IGNORADES: Record<string, string> = {
  '*|Name': 'nom del component a l\'editor (només per depurar: fxonly)',
  'Decal|Appearance.Show Bounds': 'editor: dibuixa la caixa del decal',
  'Deflector|Visible': 'editor: dibuixa el pla del deflector',
  'ParticleSystem|Emitter.Show Emitter': 'editor: dibuixa la forma de l\'emissor',
  'ParticleSystem|Emitter.Mesh.Mesh Proxy GUID': 'l\'exportador l\'ha de convertir en `c.emissor` (glb), que sí que es llegeix',
  'ParticleSystem|Particle.Appearance.Attached Fx': 'l\'exportador l\'ha de convertir en `c.adjunt` (nom d\'efecte), que sí que es llegeix',
  'OverlayMaterial|Debug Mesh.Mesh GUID': 'editor: malla de prova de la capa (l\'exportador ja la descarta)',
  'OverlayMaterial|Custom.Float3 01.Name': 'nom del paràmetre del material (Custom.Float3 01.Value el fa servir el material)',
  'OverlayMaterial|Custom.Float3 01.Value': 'paràmetre del material de la capa (BonePosition): és cosa de material.ts, no del reproductor',
  'OverlayMaterial|Apply Base Map': 'quines textures del personatge fa servir el shader de la capa: material.ts',
  'OverlayMaterial|Apply Normal Map': 'ídem (material.ts)',
  'OverlayMaterial|Apply Glow Map': 'ídem (material.ts)',
  'OverlayMaterial|Apply Physical Map': 'ídem (material.ts)',
  'OverlayMaterial|Apply to Armour': 'quines peces del personatge: cal saber el tipus de cada malla (Scene3D); ara a totes',
  'OverlayMaterial|Apply to Horns': 'ídem',
  'OverlayMaterial|Apply to Instrument': 'ídem',
  'OverlayMaterial|Apply to Overhead': 'ídem',
  'OverlayMaterial|Apply to Weapon': 'ídem',
  'OverlayMaterial|Apply to Wings': 'ídem',
  'OverlayMaterial|Overlay Priority': 'ordre entre capes de diferents estats; a la vegada només n\'hi ha una per efecte',
  'OverlayMaterial|Fade Time (in seconds)': 'fosa en treure la capa (2 casos); la capa acaba amb el seu alfa',
  'OverlayMaterial|Render Channel': 'canal de render del joc (2 casos), sense equivalent',
  'Decal|Appearance.Layer': 'ordre entre decals del joc; a l\'app no se\'n superposen',
  'Decal|Ignore Parent Rotation': 'el decal ja només pren el gir horitzontal del marc',
  'Light|Appearance.Light UUID': 'plantilla de llum: totes es tracten com VFX_PointLight_Template_FXLight_01 (1000, radi 1)',
  'Light|Behavior.Animate Manually': 'sense efecte conegut sobre la llum [I]',
  'Light|Name': 'nom',
  'Light|BoundingSphere': 'volum per descartar la llum fora de càmera, no canvia la il·luminació',
  'Light|Behavior.Rotation': 'gir de la llum: les llums d\'efecte són puntuals (sense direcció)',
  'ParticleSystem|Physical Material.Radius Scale': 'radi de col·lisió amb el deflector (6 casos): la partícula xoca pel centre [I]',
  'ParticleSystem|Emitter.Cone.Spawn Position': 'significat desconegut (0/1, cap pista a bg3se): neixen a tota l\'alçada del con [I]',
  'Model|Show skeleton': 'editor',
  'Model|Model Appearance.Cast Shadows': 'les malles d\'efecte no fan ombra a l\'app (cal el pas d\'ombres de Scene3D)',
  'Model|Model Appearance.Receive Decals': 'a l\'app els decals no es projecten sobre malles',
  'Model|Model Appearance.Sync Animation Resource Time': 'les malles d\'efecte no tenen animació d\'esquelet a l\'app (les VAT van al shader)',
  'Ribbon 2.0|Color.Type': 'tipus de corba de l\'editor (el valor ja ve com a corba o constant)',
  'Ribbon 2.0|Scale.Type': 'ídem',
  'Ribbon 2.0|Dynamic Parameters.Type': 'ídem',
  'ParticleSystem|Particle.Behavior.Particle Death.Attach Death Fx To Parent': '1 cas; l\'efecte de mort es queda al lloc on mor la partícula',
};

interface Comp { tipus: string; props: Record<string, unknown> }

function collect() {
  const spells = JSON.parse(fs.readFileSync(path.join(FX, 'spells.json'), 'utf8')) as Record<string, { fases: Record<string, { efectes: { nom: string }[] }> }>;
  const effs = new Set<string>();
  for (const s of Object.values(spells)) for (const f of Object.values(s.fases)) for (const e of f.efectes) effs.add(e.nom);
  const vals = new Map<string, string[]>();
  for (const e of effs) {
    const f = path.join(FX, 'effects', e + '.json');
    if (!fs.existsSync(f)) continue;
    const E = JSON.parse(fs.readFileSync(f, 'utf8')) as { comps: Comp[] };
    for (const c of E.comps) for (const [k, v] of Object.entries(c.props)) {
      const key = `${c.tipus}|${k}`;
      let a = vals.get(key);
      if (!a) vals.set(key, a = []);
      a.push(JSON.stringify(v));
    }
  }
  return { vals, n: effs.size };
}

function readBy(src: string, name: string): boolean {
  const cands = [name, ...PREFIXES.filter(p => name.startsWith(p)).map(p => name.slice(p.length))];
  // entre cometes, o com a camp d'una sola paraula (`p.Offset`, `P.Normal`)
  return cands.some(c => src.includes(`'${c}'`) || src.includes(`"${c}"`) || (/^[A-Za-z]+$/.test(c) && new RegExp(`\\b[pP]\\.${c}\\b`).test(src)));
}

describe.skipIf(!has)('bg3fx: propietats dels efectes de les 36 màgies (B8)', () => {
  it('cada propietat que no és per defecte es llegeix o és a la llista justificada', () => {
    const { vals, n } = collect();
    expect(n).toBeGreaterThan(200);
    const src = fs.readFileSync(PLAYER, 'utf8');
    const missing: string[] = [];
    for (const [key, arr] of vals) {
      const freq = new Map<string, number>();
      for (const v of arr) freq.set(v, (freq.get(v) ?? 0) + 1);
      if (freq.size < 2) continue;   // el mateix valor a tots: és el per defecte
      const name = key.split('|')[1];
      if (IGNORADES[key] || IGNORADES[`*|${name}`]) continue;
      if (!readBy(src, name)) missing.push(`${key} (${arr.length - Math.max(...freq.values())} de ${arr.length} no per defecte)`);
    }
    expect(missing).toEqual([]);
  });

  it('la llista d\'ignorades només té propietats que existeixen a les dades (es manté neta)', () => {
    const { vals } = collect();
    const names = new Set([...vals.keys()].map(k => k.split('|')[1]));
    const orphan = Object.keys(IGNORADES).filter(k => (k.startsWith('*|') ? !names.has(k.slice(2)) : !vals.has(k)));
    expect(orphan).toEqual([]);
  });

  it('cada camp de les entrades (EffectInfo), cada marca i cada camp dels components es llegeix o és justificat (ronda 3)', () => {
    const spells = JSON.parse(fs.readFileSync(path.join(FX, 'spells.json'), 'utf8')) as Record<string, { fases: Record<string, { efectes: Record<string, unknown>[] }> }>;
    const sp = fs.readFileSync(SPELL, 'utf8'), pl = fs.readFileSync(PLAYER, 'utf8');
    const read = (src: string, k: string) => src.includes(`.${k}`) || src.includes(`'${k}'`);
    const missing = new Set<string>();
    const effs = new Set<string>();
    for (const s of Object.values(spells)) for (const f of Object.values(s.fases)) for (const e of f.efectes) {
      effs.add(String(e.nom));
      for (const k of Object.keys(e)) if (!read(sp, k) && !CAMPS[`entrada|${k}`]) missing.add(`entrada|${k}`);
      for (const m of (e.marques as string[] | undefined) ?? []) if (!read(sp, m) && !CAMPS[`marca|${m}`]) missing.add(`marca|${m}`);
    }
    for (const n of effs) {
      const f = path.join(FX, 'effects', n + '.json');
      if (!fs.existsSync(f)) continue;
      const E = JSON.parse(fs.readFileSync(f, 'utf8')) as { comps: (Record<string, unknown> & { moduls?: { Name: string; props?: string[] }[] })[] };
      for (const c of E.comps) {
        for (const k of Object.keys(c)) if (!read(pl, k) && !read(sp, k) && !CAMPS[`comp|${k}`]) missing.add(`comp|${k}`);
        for (const m of c.moduls ?? []) for (const p of m.props ?? []) if (!CAMPS[`modul|${c.tipus}|${m.Name}|${p}`]) missing.add(`modul|${c.tipus}|${m.Name}|${p}`);
      }
    }
    expect([...missing].sort()).toEqual([]);
  });
});

/**
 * Camps de les dades (no propietats del .lsfx) que el codi no llegeix, amb el motiu. Clau: `entrada|<camp>` (EffectInfo
 * de spells.json), `marca|<marca>`, `comp|<camp del component>`, `modul|<tipus>|<mòdul>|<propietat>`.
 */
const CAMPS: Record<string, string> = {
  'entrada|lligar_font': 'BindSourceTo: a les 36 màgies sempre SourceEntity (el valor per defecte)',
  'entrada|lligar_diana': 'BindTargetTo: sempre TargetEntity (per defecte)',
  'entrada|motiu': 'només explica per què `actiu` és false (actiu sí que es llegeix)',
  'entrada|etiquetes': 'ja aplicades a `actiu` per export_fx.conditions (qui llança i la diana són humans sense classe)',
  'entrada|superficies': 'ídem: SourceSurface/TargetSurface ja aplicades a `actiu`',
  'entrada|slots': 'Source/TargetSkeletonSlot: «1» als Dummy_EyeFX (són a la malla del cap); els GLB dels personatges ja porten tots els Dummy_* en un sol esquelet',
  'entrada|MinDistance': 'cap de les 36 màgies no en té',
  'entrada|MaxDistance': 'ídem',
  'entrada|DamageType': 'informatiu (el tipus de dany de l\'EffectInfo)',
  'entrada|VerbalIntent': 'informatiu',
  'entrada|clau_fi': 'EndTextKey: cap de les 36 no en té',
  'marca|KeepScale': 'l\'efecte pren l\'escala de l\'entitat: a l\'app sempre k (humà d\'1,8 m)',
  'marca|SourceCheckEquipmentTagConditions': 'ja aplicada a `actiu` (export_fx.conditions mira l\'equip: cap)',
  'marca|TargetCheckEquipmentTagConditions': 'ídem',
  'marca|UseDistance': 'la distància al destí es passa sempre que hi ha destí (`distance` de place)',
  'marca|HardAttach': 'efecte del clip d\'aparèixer d\'una invocació: segueix l\'os de la criatura, que a l\'app no es mou',
  'comp|tipus': 'es llegeix com c.tipus (paraula reservada al test)',
  'comp|id': 'identificador del component al .lsfx (referència de `pare`)',
  'comp|pare': 'ParentComponent: cap component de les 36 màgies en depèn per al lloc [I]',
  'comp|moduls': 'vegeu `modul|…`',
  'comp|mat_absent': 'GUID de material que no és a cap banc del joc: el component es queda sense `mat` (petició a agent 2: no pintar-lo)',
  'modul|Light|Position|Offset': 'el motor mou la llum (les torxes de l\'estat, la de Light): sense dades del valor; es fa servir Offset del fitxer [I]',
  'modul|ParticleSystem|Scale|Particle.Appearance.Axis Scale': 'escala controlada pel motor (flames dels ulls, Fire_Overlay): sense dades; la del fitxer [I]',
  'modul|ParticleSystem|Scale|Particle.Appearance.Scale Modifier Z': 'llargada controlada pel motor (raig de Ray of Enfeeblement #1; petició a agent 2: probablement la distància al destí) [I]',
  'modul|ParticleSystem|Color|Particle.Appearance.Color': 'color controlat pel motor (Sacred Flame, Guiding Bolt): sense dades; el del fitxer [I]',
  'modul|ParticleSystem|Lifetime|Emitter.Behavior.Lifespan': 'vida controlada pel motor: la del fitxer [I]',
};
