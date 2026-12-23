// Verificació objectiva d'un model 3D (substitueix el «m'ho miro i em sembla bé»).
//
//   node verify/verify_model.mjs <model.glb> [--plan <pla.tex.json>] [--anims <rig.glb>] [--json] [--out <fitxer>]
//
// Comprovacions (cada una dona OK, AVÍS o ERROR amb el número que la justifica):
//   peces       totes les malles LOD0 que diu el banc de visuals (pla) són al GLB; cap s'ha perdut pel camí
//   cobertura   un humanoide té vèrtexs lligats a mans, avantbraços, braços i peus (si l'esquelet en té els ossos)
//   caixa       l'alçada en repòs coincideix amb BoundsMin/BoundsMax del banc de visuals (±10 %)
//   textures    cada material té color; normals vàlides (blau alt, R/G centrats); color no pla; alfa dels talls
//   parametres  textures del material del joc que el pipeline no ha fet servir (pistes de colors que falten)
//   mascara     el cos nu no conserva vèrtexs de zones que tapa l'equip (VertexColorMaskSlots, canal G)
//   pesos       pesos que sumen 1 i vèrtexs lligats a ossos que cap clip mou (la roba es queda enrere)
//   estirament  amb --anims: arestes que s'allarguen en animar (faldilles estirades, peces arrencades)
//   esquelet    amb --anims: cada os del model té el mateix repòs (eixos) que a la llibreria d'animacions
//   bind        amb --anims: el repòs de les animacions × la matriu de bind del model = identitat
//   terra       amb --anims: punt més baix del model al llarg de cada clip; mort/estirat: ni enfonsat ni flotant
// Surt amb codi 1 si hi ha cap ERROR.
import fs from 'node:fs';
import path from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import sharp from 'sharp';
import { poseAt, worldMatrices, skinnedPrims, skinPositions, edges, clipDuration, floats, mul } from './skin.mjs';

// Codis del canal G del color de vèrtex del cos nu (bg3.wiki, Modding:VertexColorMaskSlots).
export const MASK_CODES = {
  Torso: 0x32, Shoulders: 0x1E, upperarm: 0x41, lowerarm: 0x50, wrists: 0x3A, hands: 0x5F, Thighs: 0xB9,
  knees: 0x0F, shins: 0x24, feet: 0x96, decolletage_01: 0x6E, decolletage_02: 0x82, Underwear_Bra: 0xD0,
  Underwear_Panties: 0xD5, Private_Parts: 0x28, ModestyLeaf: 0x05, 'Nipple Covers': 0x2D, Sleeves: 0x38, Pants: 0x14,
};
// Regions del cos per nom d'os (BG3 fa servir noms en anglès: Hand, Finger, Elbow/Forearm, UpperArm, Foot, Toe).
const REGIONS = {
  // només dits: els punys de les mànigues van lligats al canell i a la mà, i una túnica sense mans hi sortia com si en tingués
  mans: /^(?!.*(dummy|_ik|fx|weapon))(?=.*(finger|thumb|index|pinky|ring|middle)).*/i,
  avantbracos: /(forearm|elbow|lowerarm)(?!.*(dummy|fx))/i,
  bracos: /(upperarm|upper_arm|shoulder)(?!.*(dummy|fx))/i,
  peus: /(foot|toe|ankle)(?!.*(dummy|ik|fx))/i,
};
const LYING = /death|knockdown|prone|deathpose|ko/i;
// Paràmetres de textura que prepare_textures.py sap fer servir (la resta es llisten com a «no usats»).
const KNOWN_PARAMS = /^(basecolor|body_color_texture|albedo|diffuse|normalmap|normal|fur_normalmap|physicalmap|physical|msk|mskcloth|mskskin|idmsk|hmvy|clea|mskcolor|regionmask|colorsmask|id_depth_root_alpha_mska)$/i;

const lvl = { OK: 0, 'AVÍS': 1, ERROR: 2 };

// Trams de les extremitats (ossos de BG3) per a la comprovació de continuïtat. La mà va del canell cap enfora,
// en la direcció de l'avantbraç (fins a 9 cm).
const LIMBS = [
  ['braç', 'Shoulder', 'Elbow'], ['avantbraç', 'Elbow', 'Wrist'], ['mà', 'Wrist', null],
  ['cuixa', 'Hip', 'Knee'], ['cama', 'Knee', 'Ankle'],
];

/**
 * Fracció de cada tram d'extremitat envoltada de malla. Per a 8 punts al llarg de l'os, mira els vèrtexs a
 * ±2 cm en la direcció de l'os i a menys de 16 cm de l'eix, i compta els quadrants (al voltant de l'eix) on
 * n'hi ha: un tub de malla en té 3 o 4; el tors al costat del braç o l'altra cama, només 1. `null` si
 * l'esquelet no té aquests ossos. Exportada per als tests.
 */
export function continuity(doc, world, restPos) {
  const byName = new Map(doc.getRoot().listNodes().map(n => [n.getName(), n]));
  const at = (name) => { const n = byName.get(name); const m = n && world.get(n); return m ? [m[12], m[13], m[14]] : null; };
  const out = [];
  for (const side of ['L', 'R']) {
    for (const [tram, a, b] of LIMBS) {
      const A = at(`${a}_${side}`);
      let B = b ? at(`${b}_${side}`) : null;
      if (!A) return null;
      if (!b) {   // mà: prolongació de l'avantbraç
        const E = at(`Elbow_${side}`);
        if (!E) return null;
        const d = [A[0] - E[0], A[1] - E[1], A[2] - E[2]], l = Math.hypot(...d) || 1;
        B = [A[0] + d[0] / l * 0.09, A[1] + d[1] / l * 0.09, A[2] + d[2] / l * 0.09];
      }
      if (!B) return null;
      const u = [B[0] - A[0], B[1] - A[1], B[2] - A[2]], L = Math.hypot(...u);
      if (L < 1e-4) continue;
      u[0] /= L; u[1] /= L; u[2] /= L;
      // base perpendicular a l'eix
      const t0 = Math.abs(u[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
      const v = [u[1] * t0[2] - u[2] * t0[1], u[2] * t0[0] - u[0] * t0[2], u[0] * t0[1] - u[1] * t0[0]];
      const lv = Math.hypot(...v); v[0] /= lv; v[1] /= lv; v[2] /= lv;
      const w = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      const N = 8, quads = Array.from({ length: N }, () => new Set());
      const t1 = b ? 0.15 : 0.2, t2 = b ? 0.85 : 1;
      for (const P of restPos) {
        for (let i = 0; i < P.length; i += 3) {
          const dx = P[i] - A[0], dy = P[i + 1] - A[1], dz = P[i + 2] - A[2];
          const s = (dx * u[0] + dy * u[1] + dz * u[2]) / L;
          if (s < t1 - 0.05 || s > t2 + 0.05) continue;
          const px = dx * v[0] + dy * v[1] + dz * v[2], py = dx * w[0] + dy * w[1] + dz * w[2];
          const r = Math.hypot(px, py);
          if (r < 0.003 || r > 0.16) continue;
          const q = (Math.atan2(py, px) + Math.PI) / (Math.PI / 2) | 0;
          for (let k = 0; k < N; k++) {
            const sk = t1 + (t2 - t1) * (k / (N - 1));
            if (Math.abs(s - sk) * L <= 0.02) quads[k].add(Math.min(3, q));
          }
        }
      }
      out.push({ tram: `${tram} ${side === 'L' ? 'esq.' : 'dr.'}`, frac: quads.filter(q => q.size >= 3).length / N });
    }
  }
  return out;
}

// Inversa d'una matriu 4×4 (columnes, com glTF).
function invert(m) {
  const a = Array.from(m), inv = new Float64Array(16);
  inv[0] = a[5]*a[10]*a[15]-a[5]*a[11]*a[14]-a[9]*a[6]*a[15]+a[9]*a[7]*a[14]+a[13]*a[6]*a[11]-a[13]*a[7]*a[10];
  inv[4] = -a[4]*a[10]*a[15]+a[4]*a[11]*a[14]+a[8]*a[6]*a[15]-a[8]*a[7]*a[14]-a[12]*a[6]*a[11]+a[12]*a[7]*a[10];
  inv[8] = a[4]*a[9]*a[15]-a[4]*a[11]*a[13]-a[8]*a[5]*a[15]+a[8]*a[7]*a[13]+a[12]*a[5]*a[11]-a[12]*a[7]*a[9];
  inv[12] = -a[4]*a[9]*a[14]+a[4]*a[10]*a[13]+a[8]*a[5]*a[14]-a[8]*a[6]*a[13]-a[12]*a[5]*a[10]+a[12]*a[6]*a[9];
  inv[1] = -a[1]*a[10]*a[15]+a[1]*a[11]*a[14]+a[9]*a[2]*a[15]-a[9]*a[3]*a[14]-a[13]*a[2]*a[11]+a[13]*a[3]*a[10];
  inv[5] = a[0]*a[10]*a[15]-a[0]*a[11]*a[14]-a[8]*a[2]*a[15]+a[8]*a[3]*a[14]+a[12]*a[2]*a[11]-a[12]*a[3]*a[10];
  inv[9] = -a[0]*a[9]*a[15]+a[0]*a[11]*a[13]+a[8]*a[1]*a[15]-a[8]*a[3]*a[13]-a[12]*a[1]*a[11]+a[12]*a[3]*a[9];
  inv[13] = a[0]*a[9]*a[14]-a[0]*a[10]*a[13]-a[8]*a[1]*a[14]+a[8]*a[2]*a[13]+a[12]*a[1]*a[10]-a[12]*a[2]*a[9];
  inv[2] = a[1]*a[6]*a[15]-a[1]*a[7]*a[14]-a[5]*a[2]*a[15]+a[5]*a[3]*a[14]+a[13]*a[2]*a[7]-a[13]*a[3]*a[6];
  inv[6] = -a[0]*a[6]*a[15]+a[0]*a[7]*a[14]+a[4]*a[2]*a[15]-a[4]*a[3]*a[14]-a[12]*a[2]*a[7]+a[12]*a[3]*a[6];
  inv[10] = a[0]*a[5]*a[15]-a[0]*a[7]*a[13]-a[4]*a[1]*a[15]+a[4]*a[3]*a[13]+a[12]*a[1]*a[7]-a[12]*a[3]*a[5];
  inv[14] = -a[0]*a[5]*a[14]+a[0]*a[6]*a[13]+a[4]*a[1]*a[14]-a[4]*a[2]*a[13]-a[12]*a[1]*a[6]+a[12]*a[2]*a[5];
  inv[3] = -a[1]*a[6]*a[11]+a[1]*a[7]*a[10]+a[5]*a[2]*a[11]-a[5]*a[3]*a[10]-a[9]*a[2]*a[7]+a[9]*a[3]*a[6];
  inv[7] = a[0]*a[6]*a[11]-a[0]*a[7]*a[10]-a[4]*a[2]*a[11]+a[4]*a[3]*a[10]+a[8]*a[2]*a[7]-a[8]*a[3]*a[6];
  inv[11] = -a[0]*a[5]*a[11]+a[0]*a[7]*a[9]+a[4]*a[1]*a[11]-a[4]*a[3]*a[9]-a[8]*a[1]*a[7]+a[8]*a[3]*a[5];
  inv[15] = a[0]*a[5]*a[10]-a[0]*a[6]*a[9]-a[4]*a[1]*a[10]+a[4]*a[2]*a[9]+a[8]*a[1]*a[6]-a[8]*a[2]*a[5];
  const det = a[0]*inv[0]+a[1]*inv[4]+a[2]*inv[8]+a[3]*inv[12];
  return inv.map(v => v / det);
}

export async function verifyModel(file, { plan, anims } = {}) {
  await MeshoptDecoder.ready;
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
  const doc = await io.read(file);
  const res = [];
  const add = (check, level, msg, data) => res.push({ check, level, msg, ...(data ? { data } : {}) });
  const prims = skinnedPrims(doc);
  const rest = worldMatrices(doc, poseAt(doc, null, 0));
  const restPos = prims.map(p => skinPositions(p, rest));
  const meshNames = new Set(prims.map(p => p.node.getName().replace(/\.\d{3}$/, '')));
  for (const p of prims) meshNames.add(p.mesh.getName().replace(/\.\d{3}$/, ''));

  // ── peces
  if (plan) {
    const hidden = new Set(Object.entries(plan.materials ?? {}).filter(([, m]) => m.alpha === 'hide').map(([k]) => k));
    const lost = [];
    let want = 0;
    const covers = new Set((plan.parts ?? []).flatMap(p => p.mask_slots ?? []));
    for (const part of plan.parts ?? []) {
      const proxies = new Set(part.cloth_proxies ?? []);
      for (const o of part.objects ?? []) {
        if (o.lod !== 0 || hidden.has(o.material)) continue;
        // malles de simulació de roba (el motor no les pinta) i cos nu tapat sencer per l'equip (el
        // pas de màscares en treu totes les cares i la malla buida no s'exporta)
        if (proxies.has(o.object)) continue;
        if (/_NKD_Body/.test(part.gr2 ?? '') && covers.size && !meshNames.has(String(o.object).split('.')[1])) continue;
        want++;
        const mesh = String(o.object).split('.')[1];
        if (!meshNames.has(mesh) && ![...meshNames].some(n => n.replace(/_\d+$/, '') === mesh)) lost.push(`${part.slot}: ${mesh}`);
      }
    }
    if (lost.length) add('peces', 'ERROR', `${lost.length} de ${want} malles del joc no són al GLB`, lost);
    else add('peces', 'OK', `${want} malles LOD0 del joc, totes presents`);
  }

  // ── cobertura (pesos per regió del cos)
  const nodesByName = new Map(doc.getRoot().listNodes().map(n => [n.getName(), n]));
  const regionCount = {}, regionBones = {};
  for (const [reg, rx] of Object.entries(REGIONS)) {
    regionBones[reg] = [...nodesByName.keys()].filter(n => rx.test(n));
    regionCount[reg] = 0;
  }
  for (const p of prims) {
    if (!p.skin) continue;
    const joints = p.skin.listJoints().map(j => j.getName());
    const J = p.prim.getAttribute('JOINTS_0')?.getArray(), W = (p.prim.getAttribute('WEIGHTS_0') && floats(p.prim.getAttribute('WEIGHTS_0')));
    if (!J) continue;
    for (let i = 0; i < W.length; i++) {
      if (W[i] < 0.25) continue;
      const name = joints[J[i]];
      for (const [reg, rx] of Object.entries(REGIONS)) if (rx.test(name)) regionCount[reg]++;
    }
  }
  const humanoid = regionBones.mans.length > 4 && regionBones.peus.length > 0;
  if (humanoid && plan?.compose?.nude_body === false) add('peces', 'ERROR', 'el pla treu el cos nu (nude_body: false): BG3 no el treu mai, n\'amaga les zones tapades; sense ell falten mans i braços');
  if (humanoid) {
    const empty = Object.keys(REGIONS).filter(r => regionBones[r].length && regionCount[r] < 30);
    if (empty.length) add('cobertura', 'ERROR', `regions sense malla: ${empty.join(', ')} (l'esquelet en té ossos)`, regionCount);
    else add('cobertura', 'OK', 'mans, avantbraços, braços i peus amb malla', regionCount);
  } else add('cobertura', 'OK', 'no és humanoide (sense ossos de mans): no s\'aplica', regionCount);

  // ── continuïtat (v6.55): cada tram de braç i de cama és un tub de malla al voltant de l'os, en repòs.
  // Els pesos no ho diuen: una espatllera lligada al braç o el puny d'una màniga lligat a la mà compten com a
  // «braç» o «mà» encara que no hi hagi res (l'Espardeny sense braços i el Liriandor sense mans hi passaven).
  if (humanoid) {
    const holes = continuity(doc, rest, restPos);
    if (holes === null) add('continuitat', 'OK', 'esquelet sense Shoulder/Elbow/Wrist/Hip/Knee/Ankle: no s\'aplica');
    else {
      const bad = holes.filter(h => h.frac < 0.6);
      const msg = holes.map(h => `${h.tram} ${Math.round(h.frac * 100)} %`).join(', ');
      if (bad.length) add('continuitat', 'ERROR', `trams sense malla al voltant de l'os: ${bad.map(h => h.tram).join(', ')} (${msg})`, holes);
      else add('continuitat', 'OK', `braços, mans i cames tancats (${msg})`, holes);
    }
  }

  // ── caixa
  let mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9];
  for (const P of restPos) for (let i = 0; i < P.length; i += 3) for (let k = 0; k < 3; k++) {
    mn[k] = Math.min(mn[k], P[i + k]); mx[k] = Math.max(mx[k], P[i + k]);
  }
  const H = mx[1] - mn[1];
  if (plan) {
    // la unió de les caixes de totes les peces (abans la de la peça més alta: la cuirassa sola feia 1,15 m)
    let lo1 = 1e9, hi1 = -1e9;
    for (const part of plan.parts ?? []) {
      const b = part.bounds;
      if (!b || !b[0] || !b[1]) continue;
      const lo = String(b[0]).split(/\s+/).map(Number), hi = String(b[1]).split(/\s+/).map(Number);
      if (lo.length === 3 && hi.length === 3 && hi[1] > lo[1]) { lo1 = Math.min(lo1, lo[1]); hi1 = Math.max(hi1, hi[1]); }
    }
    const bh = hi1 > lo1 ? hi1 - lo1 : 0;
    if (bh > 0) {
      const r = H / bh;
      add('caixa', Math.abs(r - 1) > 0.1 ? 'AVÍS' : 'OK', `alçada en repòs ${H.toFixed(2)} m; el joc diu ${bh.toFixed(2)} m (×${r.toFixed(2)})`);
    }
  }
  add('caixa', mn[1] < -0.05 || mn[1] > 0.1 ? 'AVÍS' : 'OK', `punt més baix en repòs y = ${mn[1].toFixed(3)} m (els peus han de ser a 0)`);

  // ── textures
  const texStats = new Map();
  async function stats(tex) {
    if (!tex) return null;
    if (texStats.has(tex)) return texStats.get(tex);
    try {
      const { data, info } = await sharp(Buffer.from(tex.getImage())).resize(128, 128, { fit: 'fill' }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
      const n = info.width * info.height, m = [0, 0, 0, 0], s = [0, 0, 0, 0];
      let lum = 0, lum2 = 0, cover = 0;
      for (let i = 0; i < n; i++) {
        for (let c = 0; c < 4; c++) { const v = data[i * 4 + c] / 255; m[c] += v; s[c] += v * v; }
        const l = (0.2126 * data[i * 4] + 0.7152 * data[i * 4 + 1] + 0.0722 * data[i * 4 + 2]) / 255;
        lum += l; lum2 += l * l;
        if (data[i * 4 + 3] > 127) cover++;
      }
      const mean = m.map(v => v / n), sd = s.map((v, c) => Math.sqrt(Math.max(0, v / n - mean[c] ** 2)));
      const r = { mean, sd, lumSd: Math.sqrt(Math.max(0, lum2 / n - (lum / n) ** 2)), cover: cover / n };
      texStats.set(tex, r);
      return r;
    } catch (e) { return { error: e.message }; }
  }
  for (const mat of doc.getRoot().listMaterials()) {
    const name = mat.getName();
    const bc = await stats(mat.getBaseColorTexture());
    const nm = await stats(mat.getNormalTexture());
    if (!bc) add('textures', /eye|tear|lash/i.test(name) ? 'OK' : 'AVÍS', `${name}: sense textura de color (color pla)`);
    else if (bc.error) add('textures', 'ERROR', `${name}: la textura de color no es pot llegir (${bc.error})`);
    else {
      if (bc.lumSd < 0.01 && !/skin|body/i.test(name)) add('textures', 'AVÍS', `${name}: textura de color plana (desv. ${bc.lumSd.toFixed(3)})`);
      if (mat.getAlphaMode() === 'MASK' && bc.cover < 0.02) add('textures', 'ERROR', `${name}: tall d'alfa amb només ${(bc.cover * 100).toFixed(1)} % de píxels visibles`);
    }
    if (nm && !nm.error) {
      const [r, g, b] = nm.mean;
      const bad = b < 0.7 || Math.abs(r - 0.5) > 0.12 || Math.abs(g - 0.5) > 0.12;
      if (bad) add('textures', 'ERROR', `${name}: mapa de normals estrany (mitjana R ${r.toFixed(2)} G ${g.toFixed(2)} B ${b.toFixed(2)}; s'espera ≈0,5 0,5 >0,7)`);
    }
  }
  if (!res.some(r => r.check === 'textures' && r.level !== 'OK')) add('textures', 'OK', `${doc.getRoot().listMaterials().length} materials amb textures coherents`);

  // ── parametres (textures del joc que no s'han fet servir)
  if (plan) {
    const unused = [];
    for (const m of Object.values(plan.materials ?? {})) {
      if (m.alpha === 'hide') continue;
      for (const [pn, t] of Object.entries(m.textures ?? {})) if (t?.dds && !KNOWN_PARAMS.test(pn)) unused.push(`${m.name}: ${pn}`);
    }
    add('parametres', unused.length ? 'AVÍS' : 'OK', unused.length ? `${unused.length} textures del material del joc no fetes servir` : 'totes les textures del joc tenen un ús', unused);
  }

  // ── mascara del cos nu
  const covered = new Set();
  for (const part of plan?.parts ?? []) {
    for (const s of part.vertex_color_mask_slots ?? part.VertexColorMaskSlots ?? part.mask_slots ?? []) covered.add(s);
  }
  for (const p of prims) {
    const col = p.prim.getAttribute('COLOR_0');
    const mname = p.prim.getMaterial()?.getName() ?? '';
    if (!col || !/skin_body|nkd_body|body/i.test(mname + p.node.getName())) continue;
    const arr = floats(col), size = col.getElementSize();
    const left = {};
    for (let i = 0; i < arr.length; i += size) {
      const g = Math.round(arr[i + 1] * 255);
      for (const s of covered) if (MASK_CODES[s] === g) left[s] = (left[s] ?? 0) + 1;
    }
    const k = Object.keys(left);
    add('mascara', k.length ? 'ERROR' : 'OK', k.length ? `${p.node.getName()}: vèrtexs del cos visibles sota l'equip (${k.join(', ')})` : `${p.node.getName()}: zones tapades per l'equip amagades`, left);
  }
  if (!res.some(r => r.check === 'mascara')) add('mascara', 'OK', covered.size ? 'cap cos nu amb color de vèrtex al GLB (zones ja tretes)' : 'el pla no declara zones tapades: no s\'aplica');

  // ── pesos
  let badSum = 0, total = 0;
  for (const p of prims) {
    const W = (p.prim.getAttribute('WEIGHTS_0') && floats(p.prim.getAttribute('WEIGHTS_0')));
    if (!W) continue;
    for (let i = 0; i < W.length; i += 4) { total++; if (Math.abs(W[i] + W[i + 1] + W[i + 2] + W[i + 3] - 1) > 0.02) badSum++; }
  }
  add('pesos', badSum / Math.max(1, total) > 0.001 ? 'ERROR' : 'OK', `${badSum} de ${total} vèrtexs amb pesos que no sumen 1`);

  // ── amb animacions
  if (anims) {
    const adoc = await io.read(anims);
    const clips = adoc.getRoot().listAnimations();

    // ── esquelet: el repòs dels ossos del model (el que surt de Blender) ha de ser el mateix que el de la
    // llibreria d'animacions (directa de Divine). three.js aplica els valors locals dels clips sobre els ossos
    // del model pel nom: si un os té un altre eix de repòs, el clip el gira malament (dits, faldilles, posa
    // d'estirat sota terra). També: la posa de repòs del model × la seva matriu de bind ha de ser la identitat.
    {
      const aNodes = new Map(adoc.getRoot().listNodes().map(n => [n.getName(), n]));
      const aWorld = worldMatrices(adoc, poseAt(adoc, null, 0));
      const ang = (q1, q2) => { const d = Math.abs(q1[0] * q2[0] + q1[1] * q2[1] + q1[2] * q2[2] + q1[3] * q2[3]); return 2 * Math.acos(Math.min(1, d)) * 180 / Math.PI; };
      const rows = [];
      const bind = [];
      const bindM = [];
      const seen = new Set();
      for (const p of prims) {
        if (!p.skin) continue;
        const ibm = p.skin.getInverseBindMatrices() ? floats(p.skin.getInverseBindMatrices()) : null;
        p.skin.listJoints().forEach((j, k) => {
          const name = j.getName();
          if (seen.has(name)) return;
          seen.add(name);
          const a = aNodes.get(name);
          if (a) {
            const dr = ang(j.getRotation(), a.getRotation());
            const t1 = j.getTranslation(), t2 = a.getTranslation();
            const dt = Math.hypot(t1[0] - t2[0], t1[1] - t2[1], t1[2] - t2[2]);
            if (dr > 1 || dt > 0.005) rows.push({ os: name, graus: +dr.toFixed(1), m: +dt.toFixed(3) });
            if (ibm) bindM.push({ os: name, m: mul(aWorld.get(a), Float64Array.from(ibm.slice(k * 16, k * 16 + 16))) });
          }
        });
      }
      // El model posat al repòs de les animacions ha de quedar igual que el bind: repòs × IBM ha de ser la
      // mateixa matriu per a tots els ossos. No ha de ser la identitat: KHR_mesh_quantization hi plega la
      // matriu de desquantització (igual per a tots). Es compara cada os amb la matriu que comparteixen més ossos.
      if (bindM.length) {
        const key = m => Array.from(m, v => v.toFixed(3)).join(',');
        const counts = new Map();
        for (const b of bindM) { const k = key(b.m); counts.set(k, (counts.get(k) || 0) + 1); }
        const refKey = [...counts].sort((x, y) => y[1] - x[1])[0][0];
        const inv = invert(bindM.find(b => key(b.m) === refKey).m);
        for (const b of bindM) {
          const r = mul(inv, b.m);
          const off = Math.hypot(r[12], r[13], r[14]);
          const rot = Math.acos(Math.max(-1, Math.min(1, (r[0] + r[5] + r[10] - 1) / 2))) * 180 / Math.PI;
          if (rot > 1 || off > 0.01) bind.push({ os: b.os, graus: +rot.toFixed(1), m: +off.toFixed(3) });
        }
      }
      rows.sort((x, y) => y.graus - x.graus); bind.sort((x, y) => y.graus - x.graus || y.m - x.m);
      add('esquelet', rows.length ? 'ERROR' : 'OK', rows.length
        ? `${rows.length} ossos amb un repòs diferent del de les animacions (pitjor ${rows[0].os}: ${rows[0].graus}°, ${rows[0].m} m)`
        : `${seen.size} ossos amb el mateix repòs que les animacions`, rows.slice(0, 40));
      add('bind', bind.length ? 'ERROR' : 'OK', bind.length
        ? `${bind.length} ossos on el repòs de les animacions no coincideix amb el bind del model (pitjor ${bind[0].os}: ${bind[0].graus}°, ${bind[0].m} m)`
        : 'el repòs de les animacions coincideix amb el bind del model', bind.slice(0, 40));
    }
    const animated = new Set();
    for (const a of clips) for (const ch of a.listChannels()) if (ch.getTargetPath() === 'rotation' || ch.getTargetPath() === 'translation') {
      const out = floats(ch.getSampler().getOutput()), s = ch.getSampler().getOutput().getElementSize();
      for (let i = s; i < out.length; i++) if (Math.abs(out[i] - out[i % s]) > 1e-4) { animated.add(ch.getTargetNode()?.getName()); break; }
    }
    // vèrtexs el pes principal dels quals va a un os que cap clip mou i que no penja de cap os animat (es queden quiets)
    const animatedOrChild = (node) => { for (let n = node; n; n = n.getParentNode()) if (animated.has(n.getName())) return true; return false; };
    for (const p of prims) {
      if (!p.skin) continue;
      const joints = p.skin.listJoints();
      const still = joints.map(j => !animatedOrChild(j));
      const J = p.prim.getAttribute('JOINTS_0').getArray(), W = floats(p.prim.getAttribute('WEIGHTS_0'));
      let n = 0;
      for (let i = 0; i < W.length; i += 4) {
        let best = 0; for (let k = 1; k < 4; k++) if (W[i + k] > W[i + best]) best = k;
        if (still[J[i + best]] && W[i + best] > 0.5) n++;
      }
      const frac = n / (W.length / 4);
      if (frac > 0.02) add('pesos', 'AVÍS', `${p.node.getName()}: ${(frac * 100).toFixed(1)} % dels vèrtexs van a ossos que cap clip mou (es quedaran enrere)`);
    }

    // estirament i terra: 10 mostres per clip
    // Calibratge (v6.92; abans marcava 42 models i a l'app no se'n veia cap esquinç): no compten les malles amb tall
    // d'alfa (pèl, plomes, cabells: les arestes entre fils no es veuen), les llengües que s'allarguen a propòsit
    // (granota, espectador), les arestes amb un vèrtex de roba simulada (R del COLOR_0 > 0,1: l'app la simula,
    // v6.78) ni les que s'allarguen menys d'1 cm (arestes de mil·límetres a la boca o l'entrecuix: ×3 no es veu).
    const skipMesh = p => {
      const m = p.prim.getMaterial();
      return (m && m.getAlphaMode() !== 'OPAQUE') || /tongue|llengua/i.test(p.node.getName());
    };
    const simulated = p => {
      const c = p.prim.getAttribute('COLOR_0');
      if (!c) return null;
      const f = floats(c), n = c.getElementSize();
      return i => f[i * n] > 0.1;
    };
    const solid = prims.map(p => {
      const m = p.prim.getMaterial();
      return m && m.getAlphaMode() !== 'OPAQUE' ? null : { sim: simulated(p) };
    });
    const edgeSets = prims.map(p => {
      if (skipMesh(p)) return [];
      const sim = simulated(p);
      return edges(p.prim).filter(([a, b]) => !sim || (!sim(a) && !sim(b)));
    });
    const restLen = prims.map((p, k) => edgeSets[k].map(([a, b]) => Math.hypot(restPos[k][a * 3] - restPos[k][b * 3], restPos[k][a * 3 + 1] - restPos[k][b * 3 + 1], restPos[k][a * 3 + 2] - restPos[k][b * 3 + 2])));
    const stretch = [], ground = [];
    for (const a of clips) {
      const name = a.getName();
      if (name.startsWith('x:')) continue;
      const D = clipDuration(a);
      const worst = new Map();
      let minY = 1e9, endMinY = 0;
      for (let s = 0; s <= 10; s++) {
        const t = D * s / 10;
        const w = worldMatrices(doc, poseAt(doc, a, t));
        let frameMin = 1e9, frameAll = 1e9;
        prims.forEach((p, k) => {
          const P = skinPositions(p, w);
          // terra: el pèl, les plomes i la roba simulada que freguen el terra no compten (tall d'alfa o R del COLOR_0)
          for (let i = 1, v = 0; i < P.length; i += 3, v++) {
            frameAll = Math.min(frameAll, P[i]);
            if (solid[k] && (!solid[k].sim || !solid[k].sim(v))) frameMin = Math.min(frameMin, P[i]);
          }
          const E = edgeSets[k], L = restLen[k];
          const ratios = [];
          for (let e = 0; e < E.length; e++) {
            if (L[e] < 1e-4) continue;
            const [u, v] = E[e];
            const len = Math.hypot(P[u * 3] - P[v * 3], P[u * 3 + 1] - P[v * 3 + 1], P[u * 3 + 2] - P[v * 3 + 2]);
            ratios.push(len - L[e] < 0.01 ? Math.min(1, len / L[e]) : len / L[e]);
          }
          ratios.sort((x, y) => x - y);
          const p99 = ratios[Math.floor(ratios.length * 0.99)] ?? 1, max = ratios[ratios.length - 1] ?? 1;
          const prev = worst.get(p.node.getName());
          if (!ratios.length) return;
          if (!prev || p99 > prev.p99) worst.set(p.node.getName(), { p99, max, t: +t.toFixed(2) });
        });
        // travessar: només el que és sòlid (si no n'hi ha cap, tot); acabar flotant: tot, roba i pèl inclosos (estirat,
        // el que toca el terra sovint és la roba, i comptant només el cos sortien 0,2–0,4 m «flotant»)
        minY = Math.min(minY, frameMin < 1e8 ? frameMin : frameAll);
        if (s === 10) endMinY = frameAll;
      }
      // obrir la boca o doblegar un colze allarga arestes de debò (×1,5–2): només és error quan una peça s'esquinça
      for (const [mesh, v] of worst) if (v.p99 > 2 || v.max > 8) stretch.push({ clip: name, mesh, ...v, p99: +v.p99.toFixed(2), max: +v.max.toFixed(2), greu: v.p99 > 3 || v.max > 20 });
      ground.push({ clip: name, minY: +minY.toFixed(3), endMinY: +endMinY.toFixed(3) });
    }
    const greus = stretch.filter(x => x.greu);
    if (greus.length) add('estirament', 'ERROR', `${new Set(greus.map(x => x.mesh)).size} malles s'esquincen en animar (1 % de les arestes més de ×3 o alguna de ×20): ${[...new Set(greus.map(x => x.mesh))].join(', ')}`, greus);
    if (stretch.length > greus.length) add('estirament', 'AVÍS', `malles que s'estiren força (1 % de les arestes més de ×2)`, stretch.filter(x => !x.greu));
    if (!stretch.length) add('estirament', 'OK', `${clips.length} clips sense malles estirades`);
    for (const g of ground) {
      const lying = LYING.test(g.clip);
      if (g.minY < -0.06 * H) add('terra', 'ERROR', `${g.clip}: travessa el terra (punt més baix ${g.minY} m)`, g);
      else if (lying && g.endMinY > 0.08 * H) add('terra', 'ERROR', `${g.clip}: acaba flotant (punt més baix al final ${g.endMinY} m)`, g);
    }
    if (!res.some(r => r.check === 'terra')) add('terra', 'OK', 'cap clip travessa el terra ni acaba flotant', ground);
  }

  const worst = res.reduce((w, r) => Math.max(w, lvl[r.level]), 0);
  return { file: path.basename(file), height: +H.toFixed(3), result: Object.keys(lvl)[worst], checks: res };
}

export function toMarkdown(r) {
  const icon = { OK: '✅', 'AVÍS': '⚠️', ERROR: '❌' };
  const lines = [`### ${r.file} — ${icon[r.result]} ${r.result}`, '', '| Comprovació | Resultat | Detall |', '|---|---|---|'];
  for (const c of r.checks) lines.push(`| ${c.check} | ${icon[c.level]} | ${c.msg.replace(/\|/g, '/')} |`);
  return lines.join('\n');
}

if (import.meta.url === `file://${process.argv[1].replace(/\\/g, '/')}` || process.argv[1]?.endsWith('verify_model.mjs')) {
  const a = process.argv.slice(2);
  const opt = (k) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : undefined; };
  if (!a[0] || a[0].startsWith('--')) { console.error('ús: node verify/verify_model.mjs <model.glb> [--plan pla.tex.json] [--anims rig.glb] [--json]'); process.exit(2); }
  const planFile = opt('--plan');
  const r = await verifyModel(a[0], { plan: planFile ? JSON.parse(fs.readFileSync(planFile, 'utf8').replace(/^\uFEFF/, '')) : null, anims: opt('--anims') });
  const text = a.includes('--json') ? JSON.stringify(r, null, 1) : toMarkdown(r);
  if (opt('--out')) fs.writeFileSync(opt('--out'), text);
  console.log(text);
  process.exit(r.result === 'ERROR' ? 1 : 0);
}
