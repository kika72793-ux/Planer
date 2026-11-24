import { describe, expect, it } from 'vitest';
import {
  formatujProcent,
  nazwaKierunku,
  opisStanu,
  pobierzGeoportal,
  type WejscieGeoportalu,
} from '@/app/geoportalPobieranie';
import { KOMUNIKAT_NIEDOSTEPNA, utworzKlienta, type PobierzGis } from '@/gis/klient';
import { utworzMagazynWPamieci, utworzPamiec } from '@/gis/pamiec';
import { wczytajUslugi } from '@/gis/uslugi';
import uslugiDane from '@dane/gis/uslugi.json';

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);
const macierz = (() => {
  const m = wczytajUslugi(uslugiDane);
  if (!m.ok) throw new Error('dane usług');
  return m.wartosc;
})();
// Działka 20 × 30 m w EPSG:2180 (500000, 400000); teren rośnie o 10 % na wschód.
const SITE = {
  boundary: [
    [0, 0],
    [20_000, 0],
    [20_000, 30_000],
    [0, 30_000],
  ] as const,
  origin2180: [500_000_000, 400_000_000] as const,
  north: 0,
};
const OBRYS = [
  [2000, 2000],
  [8000, 2000],
  [8000, 8000],
  [2000, 8000],
] as const;

const jsonOdp = (x: unknown): Response =>
  new Response(JSON.stringify(x), { headers: { 'Content-Type': 'application/json' } });

function nmtOdp(url: string): Response {
  const q = new URL(url, 'http://x').searchParams;
  const e0 = Math.round(Number(q.get('e0')) * 1000);
  const n0 = Math.round(Number(q.get('n0')) * 1000);
  const krok = Math.round(Number(q.get('krok')) * 1000);
  const k = Number(q.get('kolumny'));
  const w = Number(q.get('wiersze'));
  const h: number[] = [];
  for (let j = 0; j < w; j++)
    for (let i = 0; i < k; i++) h.push(150_000 + (e0 + i * krok - 500_000_000) / 10);
  return jsonOdp({
    ok: true,
    siatka: {
      e0Mm: e0,
      n0Mm: n0,
      krokMm: krok,
      kolumny: k,
      wiersze: w,
      h,
      uklad: 'PL-EVRF2007-NH',
    },
  });
}

function srodowisko(
  odp: (url: string) => Response | Promise<Response> = (u) =>
    u.includes('usluga=orto')
      ? new Response(JPEG, { headers: { 'Content-Type': 'image/jpeg' } })
      : nmtOdp(u),
  opcje: { online?: boolean } = {},
) {
  const adresy: string[] = [];
  const magazyn = utworzMagazynWPamieci();
  const pamiec = utworzPamiec(magazyn);
  const pobierz: PobierzGis = async (url) => {
    adresy.push(url);
    return odp(url);
  };
  const klient = utworzKlienta({ pobierz, pamiec, czyOnline: () => opcje.online ?? true });
  const wejscie = (zmiana: Partial<WejscieGeoportalu> = {}): WejscieGeoportalu => ({
    site: SITE,
    obrys: OBRYS,
    klient,
    macierz,
    zlozObraz: async () => 'blob:test',
    sygnal: new AbortController().signal,
    postep: () => undefined,
    ...zmiana,
  });
  return { adresy, wejscie, magazyn };
}

describe('pobieranie zdjęcia i terenu (E11-02c)', () => {
  it('pełne pobranie: zdjęcie, warstwice i liczby terenu (płaszczyzna 10 %)', async () => {
    const s = srodowisko();
    const postepy: [number, number][] = [];
    const w = await pobierzGeoportal(s.wejscie({ postep: (a, b) => postepy.push([a, b]) }));
    expect(w.ok).toBe(true);
    if (!w.ok) return;
    const d = w.wartosc;
    expect(d.plan?.liczbaLuk).toBe(0);
    expect(d.obraz).toBe('blob:test');
    expect(d.linie?.length).toBeGreaterThan(0);
    expect(d.teren?.roznicaMm).toBe(2000);
    expect(d.teren?.sredniSetne).toBe(1000);
    expect(d.teren?.najwiekszySetne).toBe(1000);
    // teren opada na zachód (270°), działka bez zbieżności południków
    expect(d.teren?.kierunekSetne).toBe(27_000);
    // najwyższy teren pod obrysem domu: wschodnia krawędź x = 8 m → 150 000 + 800
    expect(d.teren?.posadowienieMm).toBe(150_800);
    expect(d.teren?.ostrzezeniePodDomem).toBe(false);
    expect(d.zPamieci).toBe(false);
    expect(d.komunikaty).toEqual([]);
    const ostatni = postepy.at(-1);
    expect(ostatni?.[0]).toBe(ostatni?.[1]);
    expect(s.adresy.every((a) => a.startsWith('/api/gis?'))).toBe(true);
  });

  it('drugie pobranie z pamięci: bez zapytań, „offline — pokazuję zapisane”', async () => {
    const s = srodowisko();
    await pobierzGeoportal(s.wejscie());
    const ile = s.adresy.length;
    const w = await pobierzGeoportal(s.wejscie());
    expect(s.adresy.length).toBe(ile);
    expect(w.ok && w.wartosc.zPamieci).toBe(true);
    if (!w.ok) return;
    expect(opisStanu(w.wartosc, false)).toMatch(
      /^Offline — pokazuję zapisane dane z dnia \d{4}-\d\d-\d\d$/,
    );
    expect(opisStanu(w.wartosc, true)).toMatch(/^Pobrano dnia \d{4}-\d\d-\d\d \(dane z pamięci/);
  });

  it('spadek pod domem ≥ 1 m → ostrzeżenie', async () => {
    const s = srodowisko();
    const w = await pobierzGeoportal(
      s.wejscie({
        obrys: [
          [1000, 1000],
          [12_000, 1000],
          [12_000, 8000],
          [1000, 8000],
        ],
      }),
    );
    expect(w.ok && w.wartosc.teren?.ostrzezeniePodDomem).toBe(true);
  });

  it('brak danych NMT pod domem → posadowienie niepewne', async () => {
    const w = await pobierzGeoportal(
      srodowisko().wejscie({
        obrys: [
          [200_000, 200_000],
          [206_000, 200_000],
          [206_000, 206_000],
          [200_000, 206_000],
        ],
      }),
    );
    expect(w.ok && w.wartosc.teren?.posadowienieMm).toBeNull();
    expect(w.ok && w.wartosc.teren?.posadowienieNiepewne).toBe(true);
    const z = await pobierzGeoportal(srodowisko().wejscie());
    expect(z.ok && z.wartosc.teren?.posadowienieNiepewne).toBe(false);
  });

  it('bez budynku: bez posadowienia', async () => {
    const w = await pobierzGeoportal(srodowisko().wejscie({ obrys: null }));
    expect(w.ok && w.wartosc.teren?.posadowienieMm).toBeNull();
  });

  it('503 na wszystko → porażka z komunikatem usługi', async () => {
    const s = srodowisko(() => new Response('', { status: 503 }));
    const w = await pobierzGeoportal(s.wejscie());
    expect(w.ok).toBe(false);
    if (w.ok) return;
    expect(w.blad.kod).toBe('usluga-niedostepna');
    expect(w.blad.komunikat).toBe(KOMUNIKAT_NIEDOSTEPNA);
  });

  it('429 → komunikat z czasem', async () => {
    const s = srodowisko(() => new Response('', { status: 429, headers: { 'Retry-After': '7' } }));
    const w = await pobierzGeoportal(s.wejscie());
    expect(!w.ok && w.blad.kod).toBe('limit');
    expect(!w.ok && w.blad.komunikat).toContain('7 s');
  });

  it('częściowa awaria: dwa kafle 503 → luki i komunikat, teren jest', async () => {
    let n = 0;
    const s = srodowisko((u) => {
      if (u.includes('usluga=orto')) {
        return ++n <= 2
          ? new Response('', { status: 503 })
          : new Response(JPEG, { headers: { 'Content-Type': 'image/jpeg' } });
      }
      return nmtOdp(u);
    });
    const w = await pobierzGeoportal(s.wejscie());
    expect(w.ok).toBe(true);
    if (!w.ok) return;
    expect(w.wartosc.plan?.liczbaLuk).toBe(2);
    expect(w.wartosc.komunikaty.join(' ')).toMatch(/Brakuje 2 z \d+ kafli zdjęcia/);
    expect(w.wartosc.teren).not.toBeNull();
  });

  it('teren niedostępny, zdjęcie jest → komunikat o terenie', async () => {
    const s = srodowisko((u) =>
      u.includes('usluga=orto')
        ? new Response(JPEG, { headers: { 'Content-Type': 'image/jpeg' } })
        : new Response('', { status: 503 }),
    );
    const w = await pobierzGeoportal(s.wejscie());
    expect(w.ok && w.wartosc.linie).toBeNull();
    expect(w.ok && w.wartosc.komunikaty).toContain('Nie pobrano danych o terenie.');
  });

  it('offline bez danych → porażka „offline”', async () => {
    const w = await pobierzGeoportal(srodowisko(undefined, { online: false }).wejscie());
    expect(!w.ok && w.blad.kod).toBe('offline');
  });

  it('przerwanie → „przerwano”', async () => {
    const kon = new AbortController();
    const s = srodowisko();
    const p = pobierzGeoportal(s.wejscie({ sygnal: kon.signal }));
    kon.abort();
    const w = await p;
    expect(!w.ok && w.blad.kod).toBe('przerwano');
  });

  it('działka bez położenia → porażka bez zapytań', async () => {
    const s = srodowisko();
    const w = await pobierzGeoportal(s.wejscie({ site: { boundary: SITE.boundary } }));
    expect(w.ok).toBe(false);
    expect(s.adresy).toEqual([]);
  });

  it('nie udało się złożyć obrazu → komunikat, teren zostaje', async () => {
    const w = await pobierzGeoportal(srodowisko().wejscie({ zlozObraz: async () => null }));
    expect(w.ok && w.wartosc.obraz).toBeNull();
    expect(w.ok && w.wartosc.komunikaty).toContain(
      'Nie udało się złożyć zdjęcia z pobranych kafli.',
    );
  });
});

describe('opisy liczb', () => {
  it('kierunek słowami (8 sektorów, zawinięcie)', () => {
    expect(nazwaKierunku(0)).toBe('północ');
    expect(nazwaKierunku(35_999)).toBe('północ');
    expect(nazwaKierunku(9000)).toBe('wschód');
    expect(nazwaKierunku(13_500)).toBe('południowy wschód');
    expect(nazwaKierunku(27_000)).toBe('zachód');
    expect(nazwaKierunku(31_500)).toBe('północny zachód');
    expect(nazwaKierunku(-9000)).toBe('zachód');
  });

  it('procent z setnych', () => {
    expect(formatujProcent(1050)).toBe('10,50 %');
    expect(formatujProcent(0)).toBe('0,00 %');
  });
});
