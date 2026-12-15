'use client';
import React, { useEffect, useRef, useState } from 'react';
import { FONT_SERIF } from '@/constants';
import { PLACE_ALIGN, sceneFontPx, type SceneOpts } from '@/lib/scene';

/** Fons del text a pantalla completa (sense imatge): el mateix del Revelador de text. */
const FULL_BG = 'radial-gradient(130% 90% at 50% 0%, #1a1611 0%, #0a0806 62%)';

const BAND: Record<SceneOpts['place'], React.CSSProperties> = {
  bottom: { left: 0, right: 0, bottom: 0, height: '44%', background: 'linear-gradient(to top, rgba(0,0,0,0.82) 0%, rgba(0,0,0,0.5) 45%, rgba(0,0,0,0) 100%)' },
  top: { left: 0, right: 0, top: 0, height: '44%', background: 'linear-gradient(to bottom, rgba(0,0,0,0.82) 0%, rgba(0,0,0,0.5) 45%, rgba(0,0,0,0) 100%)' },
  center: { left: 0, right: 0, top: '28%', height: '44%', background: 'linear-gradient(to bottom, rgba(0,0,0,0) 0%, rgba(0,0,0,0.62) 28%, rgba(0,0,0,0.62) 72%, rgba(0,0,0,0) 100%)' },
};

/**
 * Fons desenfocat de les imatges que no omplen l'escenari (`contain`). Abans era un
 * `filter: blur(36px)` damunt de tota la pantalla (molt car a l'iPad, que el repetia en cada
 * fos i transformació); ara es pinta UNA vegada en un llenç petit (la imatge reduïda per passos
 * i enfosquida) i el navegador l'amplia amb suavitzat, que ja és un desenfocament.
 */
function BlurBackdrop({ url }: { url: string }) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    let dead = false;
    const im = new Image();
    im.onload = () => {
      const cv = ref.current;
      if (dead || !cv || !im.naturalWidth) return;
      const W = 96, H = 54;
      cv.width = W; cv.height = H;
      // Reducció per passos (mitja mida cada vegada) perquè no hi hagi aliàsing.
      let src: CanvasImageSource = im;
      let sw = im.naturalWidth, sh = im.naturalHeight;
      // «cover»: retall centrat amb la proporció del llenç.
      let sx = 0, sy = 0, cw = sw, ch = sh;
      if (sw / sh > W / H) { cw = sh * W / H; sx = (sw - cw) / 2; } else { ch = sw * H / W; sy = (sh - ch) / 2; }
      const first = document.createElement('canvas');
      const tw = Math.max(W, Math.round(cw / 2)), th = Math.max(H, Math.round(ch / 2));
      first.width = tw; first.height = th;
      const fx = first.getContext('2d')!;
      fx.imageSmoothingQuality = 'high';
      fx.drawImage(src, sx, sy, cw, ch, 0, 0, tw, th);
      src = first; sw = tw; sh = th;
      while (sw > W * 2) {
        const nw = Math.max(W, Math.round(sw / 2)), nh = Math.max(H, Math.round(sh / 2));
        const c = document.createElement('canvas'); c.width = nw; c.height = nh;
        const x = c.getContext('2d')!; x.imageSmoothingQuality = 'high';
        x.drawImage(src, 0, 0, sw, sh, 0, 0, nw, nh);
        src = c; sw = nw; sh = nh;
      }
      const g = cv.getContext('2d')!;
      g.imageSmoothingQuality = 'high';
      g.drawImage(src, 0, 0, sw, sh, 0, 0, W, H);
      g.fillStyle = 'rgba(8,6,4,0.8)';   // ≈ brightness(0.22)
      g.fillRect(0, 0, W, H);
    };
    im.src = url;
    return () => { dead = true; };
  }, [url]);
  return <canvas ref={ref} style={{ position: 'absolute', inset: -60, width: 'calc(100% + 120px)', height: 'calc(100% + 120px)', transform: 'scale(1.12)' }} />;
}

/**
 * Escenari de l'Escena: imatge o vídeo de fons + text. És el MATEIX per a la
 * previsualització del DM i per a la pantalla del jugador (així el DM veu el que veuran),
 * i totes les mides són proporcionals a l'escenari.
 *
 * Qui el fa servir porta el moviment: el text el pinta `RevealEngine` dins de `textRef`
 * (sense fills de React: el motor hi escriu els spans) i el transform del mèdia l'escriu
 * el bucle de cada pantalla a `mediaInnerRef`. Els dos elements de text existeixen
 * sempre (amb imatge o sense), així el motor no perd els seus spans en canviar de format.
 */
export function SceneStage({ mediaUrl, mimeType, hasMedia, opts, mediaInnerRef, boxRef, textRef, sizeRef, children }: {
  mediaUrl: string | null;
  mimeType: string | null;
  /** Hi ha mèdia a l'escena (encara que no hagi arribat): format subtítol. */
  hasMedia: boolean;
  opts: SceneOpts;
  mediaInnerRef: React.RefObject<HTMLDivElement | null>;
  boxRef: React.RefObject<HTMLDivElement | null>;
  textRef: React.RefObject<HTMLDivElement | null>;
  /** Mida actual de l'escenari, per als bucles (normalitzar el pan). */
  sizeRef?: React.RefObject<{ w: number; h: number }>;
  children?: React.ReactNode;
}) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  // Capes de mèdia: en canviar d'imatge (diapositiva) la nova entra amb un fos per sobre de
  // l'anterior, que es treu quan el fos acaba. El transform el porta només la de dalt.
  const [layers, setLayers] = useState<{ url: string; mime: string }[]>([]);
  const [lastUrl, setLastUrl] = useState<string | null>(null);
  if (mediaUrl !== lastUrl) {
    setLastUrl(mediaUrl);
    setLayers(ls => (mediaUrl ? [...ls.slice(-1), { url: mediaUrl, mime: mimeType ?? '' }] : []));
  }
  useEffect(() => {
    const el = rootRef.current; if (!el) return;
    const upd = () => {
      const s = { w: el.clientWidth, h: el.clientHeight };
      // Amagat (panell tancat) fa 0×0: es guarda l'última mida bona, perquè el pan que
      // s'envia als jugadors no es perdi mentre el panell no es veu.
      if (!(s.w > 0 && s.h > 0)) return;
      if (sizeRef) sizeRef.current = s;
      setSize(p => (p.w === s.w && p.h === s.h ? p : s));
    };
    upd();
    const ro = new ResizeObserver(upd);
    ro.observe(el);
    return () => ro.disconnect();
  }, [sizeRef]);

  const { w, h } = size;
  const cover = opts.fit === 'cover';
  const fontPx = sceneFontPx(w, opts, hasMedia, h);
  const mediaStyle: React.CSSProperties = cover
    ? { width: w, height: h, objectFit: 'cover', display: 'block', userSelect: 'none' }
    : { maxWidth: w, maxHeight: h, objectFit: 'contain', display: 'block', userSelect: 'none' };

  // Caixa del text: a pantalla completa, com el Revelador (escenari que llisca); amb
  // imatge, una caixa de subtítols amb alçada màxima.
  const box: React.CSSProperties = hasMedia
    ? {
      position: 'absolute', left: '7%', right: '7%', maxHeight: '36%', overflow: 'hidden', textAlign: 'center',
      ...(opts.place === 'bottom' ? { bottom: '7%' } : opts.place === 'top' ? { top: '7%' } : { top: '50%', transform: 'translateY(-50%)' }),
    }
    : { position: 'absolute', inset: 0, overflowY: 'auto', scrollBehavior: 'smooth', padding: `${Math.round(h * 0.15)}px 9% ${Math.round(h * 0.32)}px` };
  const text: React.CSSProperties = hasMedia
    ? {
      fontFamily: FONT_SERIF, fontSize: fontPx, lineHeight: 1.42, whiteSpace: 'pre-wrap', wordBreak: 'break-word',
      color: '#f6efe0', letterSpacing: '0.01em',
      // Una sola ombra petita: el text-shadow es pinta per CADA caràcter (un span per lletra) i el
      // de 16 px de desenfocament era el gruix del cost del text; la franja fosca ja dóna el contrast.
      textShadow: '0 1px 3px rgba(0,0,0,0.95)',
    }
    : {
      fontFamily: FONT_SERIF, fontSize: fontPx, lineHeight: 1.55, whiteSpace: 'pre-wrap', wordBreak: 'break-word',
      maxWidth: '24em', margin: '0 auto', letterSpacing: '0.005em', textAlign: PLACE_ALIGN[opts.place], color: '#ece3d0',
    };

  return (
    <div ref={rootRef} style={{ position: 'absolute', inset: 0, overflow: 'hidden', background: hasMedia ? '#080604' : FULL_BG }}>
      {hasMedia && layers.map((l, i) => {
        const top = i === layers.length - 1;
        const video = l.mime.startsWith('video/');
        return (
          <div key={l.url}
            onAnimationEnd={top && layers.length > 1 ? () => setLayers(ls => ls.slice(-1)) : undefined}
            style={{ position: 'absolute', inset: 0, overflow: 'hidden', pointerEvents: 'none', animation: top && layers.length > 1 ? 'scene-slide-in 0.9s ease-in-out both' : undefined }}>
            {!video && !cover && (
              <BlurBackdrop url={l.url} />
            )}
            <div ref={top ? mediaInnerRef : undefined} style={{ position: 'absolute', top: '50%', left: '50%', transform: 'translate(-50%, -50%)', transformOrigin: 'center center', willChange: top ? 'transform' : undefined }}>
              {video
                ? <video src={l.url} autoPlay loop muted playsInline draggable={false} style={mediaStyle} />
                : <img src={l.url} alt="" draggable={false} style={mediaStyle} />}
            </div>
          </div>
        );
      })}
      {hasMedia && opts.band && <div style={{ position: 'absolute', pointerEvents: 'none', ...BAND[opts.place] }} />}
      <div ref={boxRef} style={box}>
        <div ref={textRef} style={text} />
      </div>
      {children}
    </div>
  );
}
