/**
 * Mode 3D: diagnòstic a la pantalla (v7.17), per als dispositius sense consola (iPhone, tablet).
 * Només amb `?diag3d=1` a l'URL (pantalla del DM o de jugador): una caixa a baix de tot amb l'estat del
 * catàleg, el model que es resol per a cada token i els errors de càrrega. Sense el paràmetre no fa res.
 */
const on = typeof location !== 'undefined' && new URLSearchParams(location.search).has('diag3d');
export const diag3dOn = on;
const lines: string[] = [];
let box: HTMLDivElement | null = null;
const seen = new Map<string, string>();

export function diag3d(msg: string): void {
  if (!on || typeof document === 'undefined') return;
  const t = new Date();
  lines.push(`${String(t.getMinutes()).padStart(2, '0')}:${String(t.getSeconds()).padStart(2, '0')} ${msg}`);
  if (lines.length > 120) lines.shift();
  if (!box) {
    box = document.createElement('div');
    Object.assign(box.style, {
      position: 'fixed', left: '4px', right: '4px', bottom: '4px', maxHeight: '40vh', overflow: 'auto',
      zIndex: '2147483647', background: 'rgba(0,0,0,.85)', color: '#8f8', font: '11px/1.35 monospace',
      padding: '6px 8px', whiteSpace: 'pre-wrap', wordBreak: 'break-all', borderRadius: '6px',
    } satisfies Partial<CSSStyleDeclaration>);
    document.body.appendChild(box);
  }
  box.textContent = lines.join('\n');
  box.scrollTop = box.scrollHeight;
}

/** Com `diag3d`, però només quan canvia el valor d'aquesta clau (per a coses que es calculen a cada fotograma). */
export function diag3dOnce(key: string, msg: string): void {
  if (!on || seen.get(key) === msg) return;
  seen.set(key, msg);
  diag3d(msg);
}

export function errText(err: unknown): string {
  return err instanceof Error ? `${err.name}: ${err.message}` : String(err);
}
