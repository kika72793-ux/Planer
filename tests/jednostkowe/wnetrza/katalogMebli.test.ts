import { beforeAll, describe, expect, it } from 'vitest';
import { RODZAJE } from '@/scena3d/grafika/powierzchnie';
import {
  BUDZET_TROJKATOW,
  KATEGORIE_MEBLI,
  ErgonomiaMebliSchemat,
  KatalogMebliSchemat,
  obwiedniaElementu,
  odstepErgonomii,
  pozycjaMebla,
  pozycjeDlaFunkcji,
  pozycjeKategorii,
  trojkatyMebla,
  wczytajErgonomieMebli,
  wczytajKatalogMebli,
  type ErgonomiaMebli,
  type KatalogMebli,
} from '@/wnetrza/katalogMebli';

let katalog: KatalogMebli;
let ergonomia: ErgonomiaMebli;
beforeAll(async () => {
  katalog = await wczytajKatalogMebli(() => import('@dane/meble/katalog.json'));
  ergonomia = await wczytajErgonomieMebli(() => import('@dane/meble/ergonomia.json'));
});

const MARKI =
  /\b(ikea|bosch|siemens|samsung|lg|whirlpool|electrolux|amica|bonami|vox|black red white|brw|agata|duravit|roca|geberit|kler|hansgrohe)\b/i;

describe('katalog mebli — dane', () => {
  it('ma ~40 pozycji, unikalne id i wszystkie kategorie', () => {
    expect(katalog.pozycje.length).toBeGreaterThanOrEqual(38);
    expect(new Set(katalog.pozycje.map((p) => p.id)).size).toBe(katalog.pozycje.length);
    for (const k of KATEGORIE_MEBLI) expect(pozycjeKategorii(katalog, k).length).toBeGreaterThan(0);
  });

  it('bryła mieści się w wymiarach (±1 mm) i nie jest pusta', () => {
    for (const p of katalog.pozycje) {
      const maks = [0, 0, 0];
      const wym: readonly number[] = p.wymiary;
      for (const e of p.bryla) {
        const { min, max } = obwiedniaElementu(e);
        min.forEach((v) => expect(v, p.id).toBeGreaterThanOrEqual(-1));
        max.forEach((v, i) => (maks[i] = Math.max(maks[i] ?? 0, v)));
      }
      maks.forEach((v, i) => {
        expect(v, `${p.id} oś ${i}`).toBeLessThanOrEqual((wym[i] ?? 0) + 1);
        expect(v, `${p.id} oś ${i} wypełnia`).toBeGreaterThanOrEqual((wym[i] ?? 0) - 1);
      });
    }
  });

  it('mieści się w budżecie trójkątów', () => {
    for (const p of katalog.pozycje)
      expect(trojkatyMebla(p), p.id).toBeLessThanOrEqual(BUDZET_TROJKATOW);
  });

  it('nazwy bez marek', () => {
    for (const p of katalog.pozycje) expect(p.nazwa, p.id).not.toMatch(MARKI);
  });

  it('strefy wskazują istniejące klucze ergonomii, a ergonomia nie jest zweryfikowana', () => {
    for (const p of katalog.pozycje) {
      for (const klucz of Object.values(p.strefy ?? {})) {
        expect(odstepErgonomii(ergonomia, klucz), `${p.id}: ${klucz}`).toBeGreaterThan(0);
      }
    }
    expect(ergonomia.pozycje.every((e) => !e.zweryfikowane)).toBe(true);
  });

  it('każdy rodzaj PBR istnieje w scenie', () => {
    const rodzaje = new Set<string>(RODZAJE.map((r) => r.nazwa));
    const brak = new Set<string>();
    for (const p of katalog.pozycje)
      for (const e of p.bryla) if (!rodzaje.has(e.rodzaj)) brak.add(e.rodzaj);
    expect([...brak]).toEqual([]);
  });
});

describe('katalog mebli — funkcje', () => {
  it('wyszukuje po id, funkcji i pomija wycofane', () => {
    expect(pozycjaMebla(katalog, 'lodowka')?.kategoria).toBe('kuchnia');
    expect(pozycjaMebla(katalog, 'nie-ma')).toBeUndefined();
    expect(pozycjeDlaFunkcji(katalog, 'bathroom').some((p) => p.id === 'wanna-170')).toBe(true);
    const z = { ...katalog, pozycje: katalog.pozycje.map((p) => ({ ...p, wycofana: true })) };
    expect(pozycjeKategorii(z, 'kuchnia')).toEqual([]);
    expect(pozycjeDlaFunkcji(z, 'kitchen')).toEqual([]);
  });

  it('odstęp ergonomii: klucz brak / nieznany', () => {
    expect(odstepErgonomii(ergonomia, undefined)).toBeUndefined();
    expect(odstepErgonomii(ergonomia, 'xyz')).toBeUndefined();
    expect(odstepErgonomii(ergonomia, 'przejscie')).toBe(600);
  });

  it('obwiednia walca na każdej osi', () => {
    const baza = {
      rodzaj: 'metal',
      kolor: '#000000',
      promien: 10,
      segmenty: 8,
      srodek: [50, 60] as [number, number],
      od: 0,
      do: 100,
    };
    expect(obwiedniaElementu({ ksztalt: 'walec', os: 'x', ...baza })).toEqual({
      min: [0, 40, 50],
      max: [100, 60, 70],
    });
    expect(obwiedniaElementu({ ksztalt: 'walec', os: 'y', ...baza }).max).toEqual([60, 100, 70]);
    expect(obwiedniaElementu({ ksztalt: 'walec', os: 'z', ...baza }).max).toEqual([60, 70, 100]);
  });
});

describe('schemat katalogu mebli', () => {
  const baza = katalog0();
  function katalog0() {
    return {
      opis: 'x',
      pozycje: [
        {
          id: 'a',
          nazwa: 'A',
          kategoria: 'salon',
          pomieszczenia: ['living'],
          wymiary: [100, 100, 100],
          bryla: [
            {
              ksztalt: 'prostopadloscian',
              od: [0, 0, 0],
              do: [100, 100, 100],
              rodzaj: 'drewno',
              kolor: '#aaaaaa',
            },
          ],
          kolorDomyslny: '#aaaaaa',
          rolaKoloru: 'korpus',
          przyscienny: true,
          kolizje: true,
          przeszkoda: true,
          grupa: 'meble',
          licencja: 'własna — proceduralna',
        },
      ],
    };
  }
  type Surowy = ReturnType<typeof katalog0>;
  const klon = (): Surowy => structuredClone(baza);
  const poz = (k: Surowy) => k.pozycje[0] as Surowy['pozycje'][number];

  it('przyjmuje poprawny wpis', () => {
    expect(KatalogMebliSchemat.safeParse(klon()).success).toBe(true);
  });
  it('odrzuca duplikat id', () => {
    const k = klon();
    k.pozycje.push(structuredClone(poz(k)));
    expect(KatalogMebliSchemat.safeParse(k).success).toBe(false);
  });
  it('odrzuca bryłę poza wymiarami', () => {
    const k = klon();
    Object.assign(poz(k).bryla[0] ?? {}, { do: [100, 100, 200] });
    expect(KatalogMebliSchemat.safeParse(k).success).toBe(false);
  });
  it('odrzuca element z kolorem i kolorowaną jednocześnie', () => {
    const k = klon();
    Object.assign(poz(k).bryla[0] ?? {}, { kolorowana: true });
    expect(KatalogMebliSchemat.safeParse(k).success).toBe(false);
  });
  it('odrzuca przekroczenie budżetu trójkątów', () => {
    const k = klon();
    poz(k).bryla = Array.from({ length: 34 }, () => structuredClone(poz(baza).bryla[0])) as never;
    expect(KatalogMebliSchemat.safeParse(k).success).toBe(false);
  });
});

describe('schemat ergonomii i ładowanie', () => {
  it('odrzuca powtórzony klucz i zweryfikowane: true', () => {
    const e = structuredClone(ergonomia);
    e.pozycje.push(structuredClone(e.pozycje[0] as (typeof e.pozycje)[number]));
    expect(ErgonomiaMebliSchemat.safeParse(e).success).toBe(false);
    const z = structuredClone(ergonomia);
    Object.assign(z.pozycje[0] ?? {}, { zweryfikowane: true });
    expect(ErgonomiaMebliSchemat.safeParse(z).success).toBe(false);
  });

  it('wczytaj* odrzuca nieprawidłowe dane i przepuszcza błąd źródła', async () => {
    await expect(wczytajKatalogMebli(() => Promise.resolve({ default: {} }))).rejects.toThrow();
    await expect(wczytajErgonomieMebli(() => Promise.resolve({ default: [] }))).rejects.toThrow();
    await expect(wczytajKatalogMebli(() => Promise.reject(new Error('sieć')))).rejects.toThrow(
      'sieć',
    );
  });

  it('odrzuca element bez koloru i bez kolorowana oraz odwrócony zakres', () => {
    const p = structuredClone(katalog.pozycje[0] as (typeof katalog.pozycje)[number]);
    const el = { ksztalt: 'prostopadloscian', od: [0, 0, 0], do: [10, 10, 10], rodzaj: 'drewno' };
    p.bryla = [el as never];
    expect(KatalogMebliSchemat.safeParse({ opis: 'x', pozycje: [p] }).success).toBe(false);
    p.bryla = [{ ...el, kolor: '#000000', od: [10, 0, 0], do: [0, 10, 10] } as never];
    expect(KatalogMebliSchemat.safeParse({ opis: 'x', pozycje: [p] }).success).toBe(false);
  });
});
