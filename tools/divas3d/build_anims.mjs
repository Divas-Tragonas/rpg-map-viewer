// node build_anims.mjs spec.json
// spec: { rig, skeleton: "skeleton.glb", out: "RIG.glb", clips: [{ clip, glb, gr2info?, inPlace, period? }] }
// Ajunta en una sola llibreria (un GLB amb l'esquelet base i cap malla) els clips convertits per Divine,
// reanomenats com el seu slot. Primer refà les corbes: LSLib escriu els punts de control de la B-spline de
// Granny com si fossin claus; amb `gr2info` (el JSON de tools/divas3d/gr2info d'aquell GR2: durada i, per
// os, grau, knots i controls) cada canal de grau ≥ 1 passa a la corba mostrejada a 60 Hz de 0 a
// `Animation.Duration` (src/lib/three/grannyCurve.mjs). Després, per a cada clip: durada, os que porta el moviment d'arrel, velocitat nativa
// (desplaçament horitzontal ÷ durada) i, si inPlace, la translació horitzontal d'aquell os fixada a la
// del primer fotograma (la vertical es conserva). Els bucles (idle, walk…) es tanquen amb la durada de BG3
// (`period` de l'spec, de build_rig.py) o la que se'n dedueix: vegeu src/lib/three/loopSeam.mjs.
// Escriu el resum en JSON per stdout.
import { NodeIO } from '@gltf-transform/core';
import { closeLoop, isLoopClip, seamReport } from '../../src/lib/three/loopSeam.mjs';
import { controlsFromKeys, sampleCurve } from '../../src/lib/three/grannyCurve.mjs';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import fs from 'node:fs';

const spec = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const base = await io.read(spec.skeleton);
const root = base.getRoot();
for (const a of root.listAnimations()) a.dispose();
const byName = new Map(root.listNodes().map(n => [n.getName(), n]));
const buf = root.listBuffers()[0] || base.createBuffer();
const summary = [];

// Un clip pot ser una seqüència de trossos (c.glb és una llista: BG3 parteix els atacs dels humanoides en
// Antic → Attack → Recover). S'encadenen canal a canal, cada tros desplaçat per la durada dels anteriors,
// amb 1/30 s d'enllaç entre trossos perquè no hi hagi dos fotogrames al mateix instant.
// Corbes per tros: c.gr2info és un JSON (o una llista, un per tros, en el mateix ordre que c.glb).
const HZ = 60;
async function channelsOf(c) {
  const parts = Array.isArray(c.glb) ? c.glb : [c.glb];
  const infos = c.gr2info ? (Array.isArray(c.gr2info) ? c.gr2info : [c.gr2info]) : [];
  const chans = new Map();
  const curves = { dense: 0, restored: 0, kept: 0, noMatch: 0 };
  let offset = 0, missing = 0, any = false;
  for (let pi = 0; pi < parts.length; pi++) {
    const g = parts[pi];
    const info = infos[pi] ? JSON.parse(fs.readFileSync(infos[pi], 'utf8')) : null;
    const dur = info && info.duration > 0 ? info.duration : null;
    const anims = (await io.read(g)).getRoot().listAnimations();
    if (!anims.length) continue;
    any = true;
    let partMax = 0;
    for (const ch of anims[0].listChannels()) {
      const node = ch.getTargetNode(); const path = ch.getTargetPath();
      const target = node && byName.get(node.getName());
      if (!target) { missing++; continue; }
      const s = ch.getSampler();
      let inp = s.getInput().getArray(); let outArr = s.getOutput().getArray();
      const key = target.getName() + '|' + path;
      // LSLib exporta les corbes de Granny com a punts de control (marcats STEP). Amb el GR2 (gr2info) es
      // refà la B-spline i es mostreja a 60 Hz; sense, els punts de control en LINEAR (com abans).
      let interp = s.getInterpolation() === 'STEP' ? 'LINEAR' : s.getInterpolation();
      const tr = info && (path === 'rotation' || path === 'translation') ? info.tracks?.[node.getName()]?.[path] : null;
      if (tr && tr.degree >= 1 && tr.knots?.length > 1 && tr.controls && dur) {
        const kind = path === 'rotation' ? 'quat' : 'vec';
        const cf = controlsFromKeys(inp, outArr, kind, tr);
        if (!cf.matched && cf.knots.length !== tr.knots.length) curves.noMatch++;
        curves.restored += cf.restored;
        const d = sampleCurve({ knots: cf.knots, controls: cf.controls, kind, degree: tr.degree }, dur, HZ);
        inp = d.times; outArr = d.values; interp = 'LINEAR';
        curves.dense++;
      } else if (inp.length > 1) curves.kept++;
      if (!chans.has(key)) chans.set(key, { target, path, type: s.getOutput().getType(), interp, inp: [], out: [] });
      const e = chans.get(key);
      for (let i = 0; i < inp.length; i++) e.inp.push(inp[i] - inp[0] + offset);
      for (let i = 0; i < outArr.length; i++) e.out.push(outArr[i]);
      partMax = Math.max(partMax, inp[inp.length - 1] - inp[0]);
    }
    // cada tros dura el que diu BG3 (Animation.Duration), encara que algun canal acabi abans
    if (dur) partMax = Math.max(partMax, dur);
    offset += partMax + 1 / 30;
  }
  return any ? { chans: [...chans.values()], missing, curves } : null;
}

for (const c of spec.clips) {
  const got = await channelsOf(c);
  if (!got) { summary.push({ clip: c.clip, error: 'sense animació' }); continue; }
  const out = base.createAnimation(c.clip);
  let tMax = 0, best = null, foot = 0, footIK = 0, cycles = 1;
  const missing = got.missing;
  const items = [];
  for (const e of got.chans) {
    const target = e.target; const path = e.path;
    const inp = Float32Array.from(e.inp);
    const outArr = Float32Array.from(e.out);
    // Clip d'un altre esquelet («@…» a rig_<RIG>_slots.json) amb proporcions diferents (el goblin nen amb els
    // clips de combat del GOB_M): el conform de Divine hi deixa les translacions de l'altre esquelet i la malla
    // s'estira (×2-3). Els ossos fan la llargada del repòs d'aquest esquelet; el que penja de l'arrel (Root_M,
    // els Dummy_*_IK) es multiplica per c.escala (escala_estrangers de l'spec: alçada de Root_M d'aquest ÷ l'altre).
    if (c.estranger && path === 'translation') {
      const par = target.getParentNode();
      const top = !par || /^Dummy_Root$/i.test(par.getName());
      if (top) {
        const k = c.escala ?? 1;
        for (let i = 0; i < outArr.length; i++) outArr[i] *= k;
      } else {
        const t = target.getTranslation();
        for (let i = 0; i < outArr.length; i += 3) { outArr[i] = t[0]; outArr[i + 1] = t[1]; outArr[i + 2] = t[2]; }
      }
    }
    // Retoc a mà (retoc_ossos del full del rig): rotació local q → q·corr per als ossos indicats
    const corr = c.retoc && path === 'rotation' ? c.retoc[target.getName()] : null;
    if (corr) {
      const [bx, by, bz, bw] = corr;
      for (let i = 0; i < outArr.length; i += 4) {
        const ax = outArr[i], ay = outArr[i + 1], az = outArr[i + 2], aw = outArr[i + 3];
        outArr[i] = aw * bx + ax * bw + ay * bz - az * by;
        outArr[i + 1] = aw * by - ax * bz + ay * bw + az * bx;
        outArr[i + 2] = aw * bz + ax * by - ay * bx + az * bw;
        outArr[i + 3] = aw * bw - ax * bx - ay * by - az * bz;
      }
      (got.retocats ??= []).push(target.getName());
    }
    tMax = Math.max(tMax, inp[inp.length - 1] - inp[0]);
    if (path === 'translation' && inp.length > 1) {
      const n = inp.length, l = (n - 1) * 3;
      const dx = outArr[l] - outArr[0], dz = outArr[l + 2] - outArr[2];
      const d = Math.hypot(dx, dz);
      if (/root/i.test(target.getName()) && (!best || d > best.d)) best = { d, node: target.getName(), arr: outArr, dur: inp[n - 1] - inp[0] };
      if (/foot|ankle/i.test(target.getName())) {
        // recorregut horitzontal del peu dins del cicle (per als cicles «en lloc»)
        let mn = [1e9, 1e9], mx = [-1e9, -1e9];
        for (let i = 0; i < outArr.length; i += 3) {
          mn = [Math.min(mn[0], outArr[i]), Math.min(mn[1], outArr[i + 2])];
          mx = [Math.max(mx[0], outArr[i]), Math.max(mx[1], outArr[i + 2])];
        }
        const amp = Math.hypot(mx[0] - mn[0], mx[1] - mn[1]);
        foot = Math.max(foot, amp);
        // Els Dummy_*_Foot_IK pengen de l'arrel: el seu moviment és el del peu respecte al cos. Un clip pot
        // portar més d'un cicle (els del goblin en porten dos): es compten els pas endavant del peu
        // (creuaments ascendents de la mitjana a l'eix de més recorregut).
        if (/Foot_IK/i.test(target.getName()) && amp > footIK) {
          footIK = amp;
          const ax = (mx[0] - mn[0]) >= (mx[1] - mn[1]) ? 0 : 2;
          const v = []; for (let i = ax; i < outArr.length; i += 3) v.push(outArr[i]);
          const mean = v.reduce((a, b) => a + b, 0) / v.length, hys = amp * 0.15;
          let n = 0, below = v[0] < mean - hys;
          for (const x of v) { if (below && x > mean + hys) { n++; below = false; } else if (!below && x < mean - hys) below = true; }
          cycles = Math.max(1, n);
        }
      }
    }
    items.push({ e, inp, outArr });
  }
  let speed = best && best.dur > 0 ? best.d / best.dur : 0;
  // cicle en lloc: cada peu fa una gambada (recorregut) mentre toca a terra (~mig cicle)
  const stride = footIK > 0 ? footIK : foot;
  const strideSpeed = tMax > 0 ? stride * 2 * cycles / tMax : 0;
  if (speed < 0.1 && strideSpeed > 0) speed = strideSpeed;
  if (c.inPlace && best && best.d > 0.05) {
    const arr = best.arr; const x0 = arr[0], z0 = arr[2];
    for (let i = 0; i < arr.length; i += 3) { arr[i] = x0; arr[i + 2] = z0; }
  }
  // Bucle net: la clau de tancament que LSLib no exporta (o la correcció si el clip no tanca).
  let loop = null;
  if (isLoopClip(c.clip)) {
    const lt = items.map((it, i) => ({ name: String(i), kind: it.e.path === 'rotation' ? 'quat' : 'vec', times: it.inp, values: it.outArr }))
      .filter(t => items[+t.name].e.path !== 'weights');
    const before = seamReport(lt);
    const res = closeLoop(lt, { period: c.period ?? null });
    for (const t of res.tracks) { items[+t.name].inp = Float32Array.from(t.times); items[+t.name].outArr = Float32Array.from(t.values); }
    const after = seamReport(res.tracks);
    const nameOf = k => k ? { ...k, name: items[+k.name].e.target.getName() + '.' + items[+k.name].e.path } : null;
    tMax = res.period;
    loop = { mode: res.mode, period: +res.period.toFixed(4), periodSource: res.inferred ? 'deduit' : 'bg3', fixed: res.fixed.length,
      ok: after.ok, before: nameOf(before.worst), after: nameOf(after.worst) };
  }
  for (const { e, inp, outArr } of items) {
    const ia = base.createAccessor().setType('SCALAR').setArray(inp).setBuffer(buf);
    const oa = base.createAccessor().setType(e.type).setArray(outArr).setBuffer(buf);
    const ns = base.createAnimationSampler().setInput(ia).setOutput(oa).setInterpolation(e.interp);
    out.addSampler(ns);
    out.addChannel(base.createAnimationChannel().setTargetNode(e.target).setTargetPath(e.path).setSampler(ns));
  }
  summary.push({ clip: c.clip, dur: +tMax.toFixed(3), rootBone: best?.node ?? null,
    disp: best ? +best.d.toFixed(3) : 0, foot: +stride.toFixed(3), cycles, speed: +speed.toFixed(3), inPlace: !!c.inPlace, missing, ...(got.retocats ? { retoc: got.retocats } : {}),
    curves: got.curves, ...(loop ? { loop } : {}) });
}
await io.write(spec.out, base);
console.log(JSON.stringify(summary));
