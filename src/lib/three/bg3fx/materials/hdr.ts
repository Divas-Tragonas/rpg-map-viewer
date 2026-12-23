/**
 * Passada HDR dels efectes (v6.95 ronda 2, docs/3d-bg3-lsfx.md §7.1).
 *
 * El joc barreja els efectes en un buffer HDR lineal amb l'escena i en fa el tonemapping UN sol cop (ACES,
 * `PPToneMap_ApplyLUT`) [V asm]. Aquí:
 *  1. Els objectes amb material d'efecte (`mat.userData.bg3fx`) es passen a la capa FX_LAYER a cada fotograma
 *     (`FxHdr.tag`): la passada de l'escena no els pinta i la profunditat de l'escena no els inclou.
 *  2. L'escena es pinta en HDR (HalfFloat) amb la seva profunditat en una textura.
 *  3. Els efectes es pinten a un target HDR propi `fxRT`: rgb = color premultiplicat acumulat, a = transmitància
 *     (comença a 1; AlphaBlend la multiplica per 1−α, l'additiu no la toca). Cada fragment llegeix la profunditat de
 *     l'escena: s'amaga darrere dels personatges i del terra (prova de profunditat al shader) i, si el material té
 *     distància de «Depth Difference Blend», s'esvaeix en tocar-los (partícules toves) [V t30 dels PS del joc].
 *  4. Composició lineal: escena × T + efectes, i el tonemapping del renderitzador (ACES) + sRGB al final.
 * Quan no hi ha cap efecte visible no es fa res de tot això (pintat directe, com sempre).
 */
import * as THREE from 'three';
import type { FxPostState } from '../player';

/** capa dels objectes d'efecte (només la passada d'efectes la mira) */
export const FX_LAYER = 29;
/** 1 = els materials escriuen HDR lineal al target d'efectes; 0 = pintat directe al llenç (tonemapping per fragment) */
export const FX_HDR: THREE.IUniform<number> = { value: 0 };
/** profunditat de l'escena (DepthTexture) per a la passada d'efectes; null fora de la passada */
export const FX_DEPTH: THREE.IUniform<THREE.Texture | null> = { value: null };
/** (near, far, 1/amplada, 1/alçada) del target d'efectes */
export const FX_DEPTH_INFO: THREE.IUniform<THREE.Vector4> = { value: new THREE.Vector4(0.1, 100, 1, 1) };
/** 1 si FX_DEPTH és vàlida */
export const FX_DEPTH_ON: THREE.IUniform<number> = { value: 0 };

const COMPOSITE_VS = /* glsl */`
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const COMPOSITE_FS = /* glsl */`
uniform sampler2D tScene;
uniform sampler2D tFx;
uniform sampler2D tDepth;
uniform float uHasDepth;
uniform mat4 uInvVP;
// postprocés dels components PostProcess (player.ts fxPostProcess)
uniform vec4 uDarkC;      // rgb color, a opacitat
uniform vec3 uDarkP;      // centre (món)
uniform vec2 uDarkF;      // falloff [ple, s'acaba] (m)
uniform float uDarkS;     // 1 = «Screen Aligned»: distància al centre en el pla de la pantalla (cilindre de la vista)
uniform vec3 uCamPos;
uniform vec4 uRad;        // xy centre a la pantalla, z força (escala × opacitat), w 1 si n'hi ha
uniform vec3 uRadP;       // centre (món)
uniform vec2 uRadR;       // abast [mín, màx] (m)
uniform vec3 uGrade;      // to (graus), saturació, lluminositat
uniform float uChroma;    // aberració cromàtica (intensitat × opacitat)
varying vec2 vUv;
vec3 worldAt(vec2 uv) {
  vec4 p = uInvVP * vec4(uv * 2.0 - 1.0, texture2D(tDepth, uv).x * 2.0 - 1.0, 1.0);
  return p.xyz / p.w;
}
vec3 sceneAt(vec2 uv) {
  vec3 sc = texture2D(tScene, uv).rgb;
  vec4 fx = texture2D(tFx, uv);
  if (uDarkC.a > 0.0 && (uHasDepth > 0.5 || uDarkS > 0.5)) {
    // «Darken Environment»: l'entorn (no els efectes) va cap al color, ple fins a falloff.x i res a falloff.y [I fort].
    // Screen Aligned (ronda 3): la distància es mesura en el pla perpendicular a la vista que passa pel centre, així
    // que el fons i el cel també s'hi enfosqueixen, suau, sense el disc que feia la distància 3D sobre el terra [I]
    float d;
    if (uDarkS > 0.5) {
      vec4 fp = uInvVP * vec4(uv * 2.0 - 1.0, 1.0, 1.0);
      vec3 rd = normalize(fp.xyz / fp.w - uCamPos);
      vec3 oc = uDarkP - uCamPos;
      float t = dot(oc, oc) / max(dot(rd, oc), 1e-4);
      d = distance(uCamPos + rd * t, uDarkP);
    } else d = distance(worldAt(uv), uDarkP);
    float k = uDarkC.a * (1.0 - smoothstep(uDarkF.x, max(uDarkF.y, uDarkF.x + 1e-3), d));
    sc = mix(sc, uDarkC.rgb, k);
  }
  return sc * fx.a + fx.rgb;
}
void main() {
  vec2 uv = vUv;
  vec3 c;
  if (uChroma > 0.0) {
    vec2 o = (uv - 0.5) * uChroma * 0.01;
    c = vec3(sceneAt(uv + o).r, sceneAt(uv).g, sceneAt(uv - o).b);
  } else c = sceneAt(uv);
  if (uRad.w > 0.5 && uRad.z > 0.0) {
    // «Radial Blur»: mostres cap al centre; només dins l'abast (m) del centre [I]
    float k = uRad.z;
    if (uHasDepth > 0.5) k *= 1.0 - smoothstep(uRadR.x, max(uRadR.y, uRadR.x + 1e-3), distance(worldAt(uv), uRadP));
    if (k > 0.0) {
      // ronda 3: 24 mostres amb un desplaçament diferent a cada píxel (soroll de gradient entrellaçat): amb 8 mostres
      // fixes cada espurna es copiava 8 cops i sortien rengleres de ratlletes. Pes decreixent cap al centre [I].
      float j = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
      vec3 acc = c; float wsum = 1.0;
      for (int i = 0; i < 24; i++) {
        float f = (float(i) + j) / 24.0;
        float w = 1.0 - 0.5 * f;
        acc += sceneAt(mix(uv, uRad.xy, k * f)) * w; wsum += w;
      }
      c = acc / wsum;
    }
  }
  if (uGrade != vec3(0.0, 1.0, 0.0)) {
    // «Color Grading»: to (rotació YIQ, graus), saturació (×), lluminositat (× (1 + l)) [I]
    float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
    c = mix(vec3(l), c, uGrade.y);
    float h = radians(uGrade.x), ch = cos(h), sh = sin(h);
    vec3 yiq = mat3(0.299, 0.596, 0.211, 0.587, -0.274, -0.523, 0.114, -0.322, 0.312) * c;
    yiq.yz = vec2(yiq.y * ch - yiq.z * sh, yiq.y * sh + yiq.z * ch);
    c = mat3(1.0, 1.0, 1.0, 0.956, -0.272, -1.106, 0.621, -0.647, 1.703) * yiq;
    c *= max(0.0, 1.0 + uGrade.z);
  }
  gl_FragColor = vec4(max(c, 0.0), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export class FxHdr {
  /** target dels efectes: color premultiplicat + transmitància */
  readonly fxRT = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: true, stencilBuffer: false });
  /** target de l'escena (només Scene3D: `renderScene`); el demo fa servir el de three (outputBufferType) */
  private sceneRT: THREE.WebGLRenderTarget | null = null;
  private tagged = new Set<THREE.Object3D>();
  private quad: THREE.Mesh;
  private ortho = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private mat: THREE.ShaderMaterial;
  /** hi ha efectes visibles aquest fotograma (després de `tag`) */
  active = false;
  /** mostres MSAA del target de l'escena (Scene3D) */
  samples = 4;
  private clear = new THREE.Color();

  constructor() {
    this.mat = new THREE.ShaderMaterial({
      name: 'bg3fx:composite',
      uniforms: {
        tScene: { value: null }, tFx: { value: this.fxRT.texture }, tDepth: { value: null }, uHasDepth: { value: 0 },
        uInvVP: { value: new THREE.Matrix4() }, uDarkC: { value: new THREE.Vector4() }, uDarkP: { value: new THREE.Vector3() },
        uDarkF: { value: new THREE.Vector2() }, uDarkS: { value: 0 }, uCamPos: { value: new THREE.Vector3() }, uRad: { value: new THREE.Vector4() }, uRadP: { value: new THREE.Vector3() },
        uRadR: { value: new THREE.Vector2() }, uGrade: { value: new THREE.Vector3(0, 1, 0) }, uChroma: { value: 0 },
      },
      vertexShader: COMPOSITE_VS, fragmentShader: COMPOSITE_FS,
      depthTest: false, depthWrite: false, toneMapped: true,
    });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mat);
    this.quad.frustumCulled = false;
  }

  /**
   * Passa els objectes d'efecte a FX_LAYER (i torna els que ja no en són a la capa original). Torna si n'hi ha cap de
   * visible. Recorre l'escena visible (pocs mil·lisegons dècims fins i tot amb un mapa 3D carregat).
   */
  tag(scene: THREE.Object3D): boolean {
    for (const o of this.tagged) {
      if (!isFx(o) || !o.parent) { o.layers.mask = (o.userData.bg3fxLayers as number | undefined) ?? 1; delete o.userData.bg3fxLayers; this.tagged.delete(o); }
    }
    let any = false;
    scene.traverseVisible(o => {
      if (!isFx(o)) return;
      any = true;
      if (!this.tagged.has(o)) { o.userData.bg3fxLayers = o.layers.mask; o.layers.set(FX_LAYER); this.tagged.add(o); }
    });
    this.active = any;
    return any;
  }

  /** Pinta els efectes a fxRT (amb la profunditat de l'escena `depth`). Mida = la del target de l'escena. */
  renderFx(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, depth: THREE.Texture | null, w: number, h: number): void {
    if (this.fxRT.width !== w || this.fxRT.height !== h) this.fxRT.setSize(w, h);
    const bg = scene.background, auto = renderer.autoClear, sh = renderer.shadowMap.autoUpdate, mask = camera.layers.mask;
    const prevRT = renderer.getRenderTarget(), ca = renderer.getClearAlpha();
    renderer.getClearColor(this.clear);
    scene.background = null;
    renderer.setRenderTarget(this.fxRT);
    renderer.setClearColor(0x000000, 1);   // rgb = 0 (res acumulat), a = 1 (transmitància)
    renderer.clear(true, true, false);
    renderer.autoClear = false;
    renderer.shadowMap.autoUpdate = false;
    camera.layers.set(FX_LAYER);
    const pc = camera as THREE.PerspectiveCamera;
    FX_DEPTH.value = depth;
    FX_DEPTH_ON.value = depth ? 1 : 0;
    FX_DEPTH_INFO.value.set(pc.near ?? 0.1, pc.far ?? 100, 1 / w, 1 / h);
    FX_HDR.value = 1;
    try {
      renderer.render(scene, camera);
    } finally {
      FX_HDR.value = 0;
      FX_DEPTH.value = null;
      FX_DEPTH_ON.value = 0;
      camera.layers.mask = mask;
      scene.background = bg;
      renderer.autoClear = auto;
      renderer.shadowMap.autoUpdate = sh;
      renderer.setClearColor(this.clear, ca);
      renderer.setRenderTarget(prevRT);
    }
  }

  /**
   * Postprocés dels efectes d'aquest fotograma: el que torna `fxPostProcess(scene)` de player.ts (B). Cal cridar-lo
   * abans de pintar; null o tot null = res.
   */
  post: FxPostState | null = null;

  /** escena (HDR lineal) × transmitància + efectes → `target` (null = llenç: tonemapping + sRGB del renderitzador) */
  composite(renderer: THREE.WebGLRenderer, sceneTex: THREE.Texture, target: THREE.WebGLRenderTarget | null, camera: THREE.Camera, depth: THREE.Texture | null): void {
    const u = this.mat.uniforms, P = this.post;
    u.tScene.value = sceneTex;
    u.tDepth.value = depth;
    u.uHasDepth.value = depth ? 1 : 0;
    (u.uInvVP.value as THREE.Matrix4).multiplyMatrices(camera.matrixWorld, camera.projectionMatrixInverse);
    const dc = u.uDarkC.value as THREE.Vector4;
    if (P?.darken) {
      dc.set(P.darken.color[0], P.darken.color[1], P.darken.color[2], P.darken.opacity);
      (u.uDarkP.value as THREE.Vector3).copy(P.darken.center);
      (u.uDarkF.value as THREE.Vector2).set(P.darken.falloff[0], P.darken.falloff[1]);
      u.uDarkS.value = P.darken.screenAligned ? 1 : 0;
      (u.uCamPos.value as THREE.Vector3).setFromMatrixPosition(camera.matrixWorld);
    } else dc.set(0, 0, 0, 0);
    const rd = u.uRad.value as THREE.Vector4;
    if (P?.radialBlur) {
      const sc = P.radialBlur.center.clone().project(camera);
      rd.set(sc.x * 0.5 + 0.5, sc.y * 0.5 + 0.5, P.radialBlur.scale * P.radialBlur.opacity, 1);
      (u.uRadP.value as THREE.Vector3).copy(P.radialBlur.center);
      (u.uRadR.value as THREE.Vector2).set(P.radialBlur.range[0], P.radialBlur.range[1]);
    } else rd.set(0.5, 0.5, 0, 0);
    (u.uGrade.value as THREE.Vector3).set(P?.grading?.hue ?? 0, P?.grading?.saturation ?? 1, P?.grading?.lightness ?? 0);
    u.uChroma.value = P?.chromatic ? P.chromatic.intensity * P.chromatic.opacity : 0;
    renderer.setRenderTarget(target);
    renderer.render(this.quad, this.ortho);
  }

  /** cal la passada d'efectes aquest fotograma (efectes visibles o postprocés) — després de `tag` */
  needed(): boolean { return this.active || this.hasPost(); }

  private hasPost(): boolean {
    const P = this.post;
    return !!P && !!(P.darken || P.radialBlur || P.grading || P.chromatic);
  }

  /**
   * Scene3D: pintat de l'escena. Sense efectes, directe al llenç (com sempre). Amb efectes: escena → sceneRT (HDR,
   * MSAA, profunditat), efectes → fxRT, composició al llenç.
   */
  renderScene(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera): void {
    if (!this.tag(scene) && !this.hasPost()) { renderer.render(scene, camera); return; }
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    const w = Math.max(1, size.x), h = Math.max(1, size.y);
    if (!this.sceneRT) {
      this.sceneRT = new THREE.WebGLRenderTarget(w, h, {
        type: THREE.HalfFloatType, samples: this.samples, depthBuffer: true, stencilBuffer: false,
        depthTexture: new THREE.DepthTexture(w, h), resolveDepthBuffer: true,
      });
    } else if (this.sceneRT.width !== w || this.sceneRT.height !== h) this.sceneRT.setSize(w, h);
    renderer.setRenderTarget(this.sceneRT);
    renderer.render(scene, camera);
    this.renderFx(renderer, scene, camera, this.sceneRT.depthTexture, w, h);
    this.composite(renderer, this.sceneRT.texture, null, camera, this.sceneRT.depthTexture);
  }

  /**
   * Demo (`WebGLRenderer({ outputBufferType: HalfFloatType })`): efecte per a `renderer.setEffects([…])`. three pinta
   * l'escena en HDR amb MSAA i ens dona la profunditat; aquí s'hi afegeixen els efectes i el tonemapping és el de three.
   * A cada fotograma, abans de `renderer.render`: `fxHdr.tag(scene); fxHdr.post = fxPostProcess(scene); effect.enabled = fxHdr.needed()`.
   */
  outputEffect(scene: THREE.Scene, camera: THREE.Camera) {
    let depth: THREE.Texture | null = null;
    return {
      enabled: true, needsSwap: true, needsDepthTexture: true,
      setDepthTexture: (t: THREE.Texture) => { depth = t; },
      setSize: () => { /* fxRT es redimensiona en pintar */ },
      render: (renderer: THREE.WebGLRenderer, write: THREE.WebGLRenderTarget, read: THREE.WebGLRenderTarget) => {
        this.renderFx(renderer, scene, camera, depth, read.width, read.height);
        this.composite(renderer, read.texture, write, camera, depth);
      },
    };
  }

  dispose(): void {
    for (const o of this.tagged) o.layers.mask = (o.userData.bg3fxLayers as number | undefined) ?? 1;
    this.tagged.clear();
    this.fxRT.dispose();
    this.sceneRT?.depthTexture?.dispose();
    this.sceneRT?.dispose();
    this.mat.dispose();
    this.quad.geometry.dispose();
  }
}

function isFx(o: THREE.Object3D): boolean {
  const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
  if (!m) return false;
  return Array.isArray(m) ? m.some(x => x.userData.bg3fx) : !!m.userData?.bg3fx;
}
