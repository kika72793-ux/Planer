import { describe, expect, it, vi } from 'vitest';
import { KOMUNIKAT_NIEDOSTEPNA, pobierzDzialke } from '@/uslugi/uldk';

const dzialka = {
  teryt: '141201_1.0001.1',
  geometriaWkt: 'POLYGON((1 1,2 2,3 3,1 1))',
  srid: 2180,
  numer: '1',
  obreb: 'o',
  gmina: 'g',
  powiat: 'p',
  wojewodztwo: 'w',
};
const json = (o: unknown) => vi.fn(async (_u: string) => new Response(JSON.stringify(o)));

describe('klient /api/uldk', () => {
  it('zwraca działkę w EPSG:2180 i buduje zapytania', async () => {
    const f = json({ ok: true, dzialka });
    const w = await pobierzDzialke({ rodzaj: 'id', id: 'a/b' }, f);
    expect(w.ok && w.wartosc.srid).toBe(2180);
    expect(f.mock.calls[0]?.[0]).toBe('/api/uldk?zapytanie=id&id=a%2Fb');
    await pobierzDzialke({ rodzaj: 'nr', obreb: 'o', nr: '1' }, f);
    await pobierzDzialke({ rodzaj: 'xy', x: 5, y: 6 }, f);
    expect(f.mock.calls[2]?.[0]).toBe('/api/uldk?zapytanie=xy&x=5&y=6');
  });
  it('błędy usługi i odpowiedzi → ręczne rysowanie', async () => {
    const niedostepne = [
      json({ ok: false, blad: { kod: 'usluga-niedostepna', komunikat: 'x' } }),
      json({ zly: 1 }),
      json({ ok: false, blad: { kod: 'inny', komunikat: 'x' } }),
      vi.fn().mockRejectedValue(new Error('sieć')),
    ];
    for (const f of niedostepne) {
      const w = await pobierzDzialke({ rodzaj: 'id', id: 'x' }, f);
      expect(!w.ok && w.blad).toEqual({
        kod: 'usluga-niedostepna',
        komunikat: KOMUNIKAT_NIEDOSTEPNA,
        proponujReczne: true,
      });
    }
  });
  it('przekazuje pozostałe kody', async () => {
    const w = await pobierzDzialke(
      { rodzaj: 'id', id: 'x' },
      json({ ok: false, blad: { kod: 'limit', komunikat: 'Za dużo' } }),
    );
    expect(!w.ok && w.blad).toEqual({ kod: 'limit', komunikat: 'Za dużo', proponujReczne: false });
  });
  it('limit z Retry-After podaje czas ponowienia', async () => {
    const f = vi.fn(
      async (_u: string) =>
        new Response(JSON.stringify({ ok: false, blad: { kod: 'limit', komunikat: 'Za dużo' } }), {
          status: 429,
          headers: { 'Retry-After': '30' },
        }),
    );
    const w = await pobierzDzialke({ rodzaj: 'id', id: 'x' }, f);
    expect(!w.ok && w.blad.ponowZaSekund).toBe(30);
  });
  it('własny limit czasu przerywa zapytanie i proponuje ręczne rysowanie', async () => {
    const wolny = (_u: string, sygnal: AbortSignal) =>
      new Promise<Response>((_, odrzuc) =>
        sygnal.addEventListener('abort', () => odrzuc(new Error('przerwano'))),
      );
    const w = await pobierzDzialke({ rodzaj: 'id', id: 'x' }, wolny, '/api/uldk', 20);
    expect(!w.ok && w.blad.kod).toBe('usluga-niedostepna');
    expect(!w.ok && w.blad.proponujReczne).toBe(true);
  });
  it('przerwanie z zewnątrz nie jest błędem usługi', async () => {
    const wolny = (_u: string, sygnal: AbortSignal) =>
      new Promise<Response>((_, odrzuc) =>
        sygnal.addEventListener('abort', () => odrzuc(new Error('przerwano'))),
      );
    const k = new AbortController();
    const obietnica = pobierzDzialke({ rodzaj: 'id', id: 'x' }, wolny, '/api/uldk', 5000, k.signal);
    k.abort();
    const w = await obietnica;
    expect(!w.ok && w.blad.kod).toBe('przerwano');
    expect(!w.ok && w.blad.proponujReczne).toBe(false);
  });
});
