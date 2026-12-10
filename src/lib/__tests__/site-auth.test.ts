import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSessionToken, isPublicPath, safeNext, verifySessionToken } from '@/lib/site-auth';

afterEach(() => vi.unstubAllEnvs());

describe('contrasenya de la web', () => {
  it('només la pantalla de jugador i la porta són públiques', () => {
    expect(isPublicPath('/player')).toBe(true);
    expect(isPublicPath('/login')).toBe(true);
    expect(isPublicPath('/')).toBe(false);
    expect(isPublicPath('/admin')).toBe(false);
    expect(isPublicPath('/playerx')).toBe(false);
  });
  it('després d’entrar només es va a camins interns', () => {
    expect(safeNext('/admin')).toBe('/admin');
    expect(safeNext('//dolent.com')).toBe('/');
    expect(safeNext('/\\dolent.com')).toBe('/');
    expect(safeNext('https://dolent.com')).toBe('/');
    expect(safeNext(null)).toBe('/');
  });
  it('la cookie val amb la mateixa contrasenya i deixa de valer si canvia', async () => {
    vi.stubEnv('SITE_PASSWORD', 'drac');
    vi.stubEnv('SITE_SECRET', 'secret');
    const token = await createSessionToken();
    expect(await verifySessionToken(token)).toBe(true);
    expect(await verifySessionToken(token.replace(/.$/, c => (c === 'A' ? 'B' : 'A')))).toBe(false);
    vi.stubEnv('SITE_PASSWORD', 'altra');
    expect(await verifySessionToken(token)).toBe(false);
  });
  it('una cookie caducada no val', async () => {
    vi.stubEnv('SITE_PASSWORD', 'drac');
    const token = await createSessionToken();
    expect(await verifySessionToken(token, Date.now() + 400 * 86400_000)).toBe(false);
  });
});
