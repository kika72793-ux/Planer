import { describe, expect, it } from 'vitest';
import { poziomZDanych, wczytajUslugi, wczytajZrodla, zrodloPoId } from '@/gis/uslugi';
import { jsonZRepo, surowaUsluga } from './pomocnicze-gis';

type Surowa = ReturnType<typeof surowaUsluga>;

function zmien(f: (u: Surowa) => void): unknown {
  const u = surowaUsluga();
  f(u);
  return u;
}
function bledy(dane: unknown): string {
  const w = wczytajUslugi(dane);
  if (w.ok) throw new Error('oczekiwano błędu');
  return w.blad.join(' | ');
}

describe('dane/gis/uslugi.json', () => {
  it('przechodzi schemat; zweryfikowane z proweniencją (E11-08: prawdziwe capabilities)', () => {
    const w = wczytajUslugi(surowaUsluga());
    expect(w.ok).toBe(true);
    if (w.ok) {
      expect(w.wartosc.zweryfikowane).toBe(true);
      expect(w.wartosc.zrodlo?.dostep).toBe('2026-11-13');
      expect(w.wartosc.zrodlo?.url.startsWith('https://mapy.geoportal.gov.pl/')).toBe(true);
      expect(w.wartosc.poziomy).toHaveLength(17);
      expect(w.wartosc.warstwa).toBe('ORTOFOTOMAPA');
      expect(w.wartosc.format).toBe('image/jpeg');
      expect(w.wartosc.poziomy.every((p) => p.kafelPx[0] === 512 && p.kafelPx[1] === 512)).toBe(
        true,
      );
    }
  });

  it('zweryfikowane wymaga proweniencji (data dostępu i adres https)', () => {
    expect(
      bledy(
        zmien((u) => {
          delete (u as { zrodlo?: unknown }).zrodlo;
        }),
      ),
    ).toContain('proweniencj');
    expect(
      bledy(
        zmien((u) => {
          (u as { zrodlo?: unknown }).zrodlo = {
            dostep: '2026-11-13',
            url: 'http://mapy.geoportal.gov.pl/',
          };
        }),
      ),
    ).toBeTruthy();
    expect(
      bledy(
        zmien((u) => {
          (u as { zrodlo?: unknown }).zrodlo = {
            dostep: '13.11.2026',
            url: 'https://mapy.geoportal.gov.pl/',
          };
        }),
      ),
    ).toBeTruthy();
    expect(wczytajUslugi({ ...surowaUsluga(), zweryfikowane: false, zrodlo: undefined }).ok).toBe(
      true,
    );
  });

  it('rozmiar piksela = ScaleDenominator × 0,28 mm (dokładnie, także z ułamkiem)', () => {
    const w = wczytajUslugi(surowaUsluga());
    if (!w.ok) throw new Error('dane');
    expect(w.wartosc.poziomy[14]?.mmNaPx).toBeCloseTo(264.5838625, 6); // 944,94236607 × 0,28
    expect(w.wartosc.poziomy[10]?.mmNaPx).toBeCloseTo(6614.59656, 4); // 23623,55915179 × 0,28
    const k = w.wartosc.poziomy[14];
    expect(k?.szerokoscKaflaMm.licznik).toBe(94_494_236_607n * 28n * 512n);
    expect(k?.szerokoscKaflaMm.mianownik).toBe(100n * 100_000_000n);
  });

  it('odrzuca zamienioną kolejność osi (pułapka TopLeftCorner)', () => {
    expect(
      bledy(
        zmien((u) => {
          u.orto.poziomy[3] = {
            ...u.orto.poziomy[3],
            lewyGornyRogPolnocWschod: ['100000.0', '850000.0'],
          };
        }),
      ),
    ).toContain('Poziom 3');
  });

  it('odrzuca macierz niepokrywającą Polski (za mała szerokość / wysokość)', () => {
    expect(
      bledy(
        zmien((u) => {
          u.orto.poziomy[13] = { ...u.orto.poziomy[13], szerokoscMacierzy: 100 };
        }),
      ),
    ).toContain('Poziom 13');
    expect(
      bledy(
        zmien((u) => {
          u.orto.poziomy[13] = { ...u.orto.poziomy[13], wysokoscMacierzy: 100 };
        }),
      ),
    ).toContain('Poziom 13');
  });

  it('odrzuca zły identyfikator, nierosnącą dokładność i nieznane klucze', () => {
    expect(
      bledy(
        zmien((u) => {
          u.orto.poziomy[2] = { ...u.orto.poziomy[2], id: 'EPSG:2180:7' };
        }),
      ),
    ).toContain('EPSG:2180:2');
    expect(
      bledy(
        zmien((u) => {
          u.orto.poziomy[4] = { ...u.orto.poziomy[4], skalaMianownik: '8000000' };
        }),
      ),
    ).toContain('skala musi maleć');
    expect(
      bledy(
        zmien((u) => {
          (u as unknown as Record<string, unknown>).dodatkowe = 1;
        }),
      ),
    ).toBeTruthy();
    expect(
      bledy(
        zmien((u) => {
          u.orto.poziomy[0] = { ...u.orto.poziomy[0], skalaMianownik: '8e6' };
        }),
      ),
    ).toBeTruthy();
    expect(
      bledy(
        zmien((u) => {
          u.orto.poziomy[0] = {
            ...u.orto.poziomy[0],
            lewyGornyRogPolnocWschod: ['950000.0004', '50000.0'],
          };
        }),
      ),
    ).toBeTruthy();
    expect(
      bledy(
        zmien((u) => {
          u.orto.poziomy = [];
        }),
      ),
    ).toBeTruthy();
    expect(
      bledy(
        zmien((u) => {
          u.orto.format = 'text/html';
        }),
      ),
    ).toBeTruthy();
    expect(
      bledy(
        zmien((u) => {
          u.wersja = 2;
        }),
      ),
    ).toBeTruthy();
  });

  it('poziomZDanych: rozmiary dokładne; niepoprawny róg to błąd (obrona poza schematem)', () => {
    const p = surowaUsluga().orto.poziomy[13] as Parameters<typeof poziomZDanych>[0];
    const dobry = poziomZDanych(p);
    expect(dobry.ok && dobry.wartosc.lewyWschodMm).toBe(100_000_000);
    expect(dobry.ok && dobry.wartosc.gornyPolnocMm).toBe(850_000_000);
    const zly = poziomZDanych({ ...p, lewyGornyRogPolnocWschod: ['x', '1'] });
    expect(zly.ok).toBe(false);
  });

  it('nie jest obiektem z danymi: null, tekst, tablica', () => {
    for (const x of [null, 'x', [], 5]) expect(wczytajUslugi(x).ok).toBe(false);
  });

  it('klucze prototypu w danych: odrzucone, nie sięgają do Object.prototype', () => {
    const wrogie = JSON.parse(
      '{"__proto__": {"wersja": 1}, "constructor": 1, "toString": 2}',
    ) as unknown;
    expect(wczytajUslugi(wrogie).ok).toBe(false);
    expect(wczytajZrodla(wrogie).ok).toBe(false);
  });
});

describe('dane/gis/zrodla.json', () => {
  const surowe = jsonZRepo('dane/gis/zrodla.json') as {
    zrodla: Record<string, unknown>[];
  } & Record<string, unknown>;
  const zrodlo = (zmiana: Record<string, unknown>, indeks = 0) => ({
    ...surowe,
    zrodla: surowe.zrodla.map((z, i) => (i === indeks ? { ...z, ...zmiana } : z)),
  });

  it('przechodzi schemat; atrybucja z miejscem na datę', () => {
    const w = wczytajZrodla(surowe);
    expect(w.ok).toBe(true);
    if (!w.ok) return;
    for (const id of ['orto', 'nmt', 'kimpzp', 'uldk']) {
      const z = zrodloPoId(w.wartosc, id);
      expect(z?.atrybucja).toContain('{dataPobrania}');
      expect(z?.urlWarunkow.every((u) => u.startsWith('https://'))).toBe(true);
    }
    expect(w.wartosc.zastrzezeniaPdf.terenOrientacyjny).toContain('orientacyjne');
  });

  it('klucze constructor, __proto__, toString → brak', () => {
    const w = wczytajZrodla(surowe);
    if (!w.ok) throw new Error('dane');
    for (const k of ['constructor', '__proto__', 'toString', 'hasOwnProperty']) {
      expect(zrodloPoId(w.wartosc, k)).toBeUndefined();
    }
  });

  it('odrzuca adres bez https, atrybucję bez daty, pusty tekst, powtórzone id i brak źródeł', () => {
    expect(wczytajZrodla(zrodlo({ urlWarunkow: ['http://www.gov.pl/web/gugik'] })).ok).toBe(false);
    expect(wczytajZrodla(zrodlo({ atrybucja: 'GUGiK' })).ok).toBe(false);
    expect(wczytajZrodla(zrodlo({ id: 'Zły Id' })).ok).toBe(false);
    expect(wczytajZrodla(zrodlo({ dostep: '12.11.2026' })).ok).toBe(false);
    expect(wczytajZrodla(zrodlo({ id: 'nmt' })).ok).toBe(false);
    expect(wczytajZrodla({ ...surowe, zrodla: [] }).ok).toBe(false);
    expect(wczytajZrodla({ ...surowe, dodatkowe: 1 }).ok).toBe(false);
  });

  it('„zweryfikowane” wymaga cytatu ze źródła', () => {
    const w = wczytajZrodla(zrodlo({ zweryfikowane: true, cytaty: [] }, 3));
    expect(w.ok).toBe(false);
    if (!w.ok) expect(w.blad.join(' ')).toContain('cytat');
    expect(wczytajZrodla(zrodlo({ zweryfikowane: true, cytaty: undefined }, 3)).ok).toBe(false);
  });
});
