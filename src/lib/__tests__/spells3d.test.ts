/** Les màgies que pinta l'escena 3D no es dibuixen també a la capa 2D, que es projecta a terra. */
import { describe, expect, it, vi } from 'vitest';
import { renderSpells } from '@/lib/render/spells';
import type { FrameContext } from '@/lib/render/types';
import type { Spell } from '@/types';

/** un context 2D que només compta el que li demanen */
function llenc() {
  let n = 0;
  const ctx = new Proxy({}, { get: () => () => { n++; }, set: () => true }) as unknown as CanvasRenderingContext2D;
  return { ctx, cops: () => n };
}
const ona = (fa: number): Spell => ({ id: 'a', type: 'ripple', points: [{ x: 10, y: 10 }], startTime: performance.now() - fa * 1000 });
const fc = (sp: Spell, spellIn3D?: FrameContext['spellIn3D']) => ({
  rActiveSpells: { current: [sp] }, setActiveSpells: vi.fn(), sc: 1, rGridSize: { current: 50 }, spellIn3D,
}) as unknown as FrameContext;

describe('renderSpells amb el mode 3D', () => {
  it('no dibuixa la que pinta l’escena; les altres, sí', () => {
    for (const [in3d, dibuixa] of [[undefined, true], [() => false, true], [() => true, false]] as const) {
      const l = llenc();
      renderSpells(l.ctx, fc(ona(0.2), in3d), 'air');
      expect(l.cops() > 0).toBe(dibuixa);
    }
  });
  it('caduca igual', () => {
    const f = fc(ona(60), () => true);
    renderSpells(llenc().ctx, f, 'air');
    expect(f.rActiveSpells.current).toEqual([]);
    expect(f.setActiveSpells).toHaveBeenCalledWith([]);
  });
});
