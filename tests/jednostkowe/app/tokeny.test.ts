import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { WYGLAD } from '@/widok2d/obiekty2d';
import { WYPELNIENIA_POKOI } from '@/widok2d/pomieszczenia2d';

/**
 * Tokeny kolorów (E9-11a) czytane wprost z `src/app/style.css`: jasne z bloku `@theme`, ciemne
 * z dwóch bloków (media query systemu i ręczny wybór). Kontrast WCAG 2.x AA: tekst ≥ 4,5:1,
 * elementy interfejsu (fokus, ramki zaznaczenia) ≥ 3:1. Od E9-11b także rzut 2D (tokeny
 * `rzut-*`: napisy na płótnie i wypełnieniach, linie ≥ 3:1 wg WCAG 1.4.11) i nakładki sceny 3D
 * (półprzezroczysta powierzchnia nad jasnym niebem i nad ciemną nocą).
 */
const CSS = readFileSync(new URL('../../../src/app/style.css', import.meta.url), 'utf8');

type Tokeny = Record<string, string>;

/** Treść bloku zaczynającego się od `naglowek {` (z zagnieżdżonymi nawiasami). */
function blok(naglowek: string): string {
  const start = CSS.indexOf(naglowek);
  if (start < 0) throw new Error(`Brak bloku „${naglowek}” w style.css`);
  const otwarcie = CSS.indexOf('{', start);
  let glebokosc = 0;
  for (let i = otwarcie; i < CSS.length; i++) {
    if (CSS[i] === '{') glebokosc++;
    if (CSS[i] === '}' && --glebokosc === 0) return CSS.slice(otwarcie + 1, i);
  }
  throw new Error(`Niezamknięty blok „${naglowek}”`);
}

function kolory(tresc: string): Tokeny {
  const wynik: Tokeny = {};
  for (const m of tresc.matchAll(/--color-([a-z0-9-]+):\s*(#[0-9a-fA-F]{6})\s*;/g)) {
    wynik[m[1] as string] = (m[2] as string).toLowerCase();
  }
  return wynik;
}

const JASNE = kolory(blok('@theme'));
const CIEMNE_SYSTEM = kolory(blok(':root:not([data-motyw=')); // wewnątrz @media (prefers-color-scheme)
const CIEMNE_RECZNE = kolory(blok(":root[data-motyw='ciemny']"));

const jasnosc = (hex: string) => {
  const kanaly = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return (
    0.2126 * (kanaly[0] as number) + 0.7152 * (kanaly[1] as number) + 0.0722 * (kanaly[2] as number)
  );
};
const kontrast = (a: string, b: string) => {
  const [jasniejszy, ciemniejszy] = [jasnosc(a), jasnosc(b)].sort((x, y) => y - x) as [
    number,
    number,
  ];
  return (jasniejszy + 0.05) / (ciemniejszy + 0.05);
};

/** [pierwszy plan, tło, minimalny kontrast, po co]. */
const PARY: readonly (readonly [string, string, number])[] = [
  // Tekst na tłach strony i kart.
  ...['tlo', 'powierzchnia', 'powierzchnia-2'].flatMap((t) => [
    ['tekst', t, 4.5] as const,
    ['tekst-slaby', t, 4.5] as const,
  ]),
  // Przycisk główny i włączony przełącznik (akcent-tekst na akcencie, także po najechaniu).
  ['akcent-tekst', 'akcent', 4.5],
  ['akcent-tekst', 'akcent-hover', 4.5],
  // Linki i ikony w kolorze akcentu na tle strony i karty; tekst na lekkim tle akcentu.
  ['akcent', 'tlo', 4.5],
  ['akcent', 'powierzchnia', 4.5],
  ['tekst', 'akcent-tlo', 4.5],
  // Komunikaty stanów: tekst na stronie, na karcie i na własnym tle.
  ...['sukces', 'ostrzezenie', 'blad', 'info'].flatMap((s) => [
    [s, 'tlo', 4.5] as const,
    [s, 'powierzchnia', 4.5] as const,
    [s, `${s}-tlo`, 4.5] as const,
  ]),
  ['tekst', 'blad-tlo', 4.5],
  ['tekst', 'info-tlo', 4.5],
  // Przycisk niebezpieczny: tło w kolorze błędu, napis w kolorze powierzchni.
  ['powierzchnia', 'blad', 4.5],
  // Wymiary ręczne: tekst na karcie i na własnym tle.
  ['wymiar', 'powierzchnia', 4.5],
  ['wymiar', 'wymiar-tlo', 4.5],
  // Elementy interfejsu (WCAG 1.4.11): fokus i ramka zaznaczenia na tle strony i karty.
  ['fokus', 'tlo', 3],
  ['fokus', 'powierzchnia', 3],
  ['fokus', 'powierzchnia-2', 3],
  ['zaznaczenie', 'powierzchnia', 3],
];

describe('tokeny kolorów (style.css)', () => {
  it('ciemny motyw przesłania każdy kolor motywu jasnego', () => {
    expect(Object.keys(JASNE).length).toBeGreaterThan(20);
    expect(Object.keys(CIEMNE_RECZNE).sort()).toEqual(Object.keys(JASNE).sort());
  });

  it('wartości ciemne wg systemu i z ręcznego wyboru są identyczne', () => {
    expect(CIEMNE_SYSTEM).toEqual(CIEMNE_RECZNE);
  });

  it('akcent „działkowy” jest zielony w obu motywach (kanał G dominuje)', () => {
    for (const t of [JASNE, CIEMNE_RECZNE]) {
      const [r, g, b] = [1, 3, 5].map((i) => parseInt((t['akcent'] as string).slice(i, i + 2), 16));
      expect(g).toBeGreaterThan(r as number);
      expect(g).toBeGreaterThan(b as number);
    }
  });

  describe.each([
    ['jasny', JASNE],
    ['ciemny', CIEMNE_RECZNE],
  ] as const)('kontrast WCAG AA — motyw %s', (_nazwa, tokeny) => {
    it.each(PARY)('%s na %s ≥ %s : 1', (pierwszy, tlo, minimum) => {
      const a = tokeny[pierwszy];
      const b = tokeny[tlo];
      expect(a, `brak tokenu ${pierwszy}`).toBeDefined();
      expect(b, `brak tokenu ${tlo}`).toBeDefined();
      expect(kontrast(a as string, b as string)).toBeGreaterThanOrEqual(minimum);
    });
  });

  it('w ciemnym motywie tło strony jest ciemne, w jasnym jasne', () => {
    expect(jasnosc(CIEMNE_RECZNE['tlo'] as string)).toBeLessThan(0.05);
    expect(jasnosc(JASNE['tlo'] as string)).toBeGreaterThan(0.9);
  });
});

// ---------------------------------------------------------------------------------------------
// E9-11b: rzut 2D i nakładki sceny 3D na tokenach.
// ---------------------------------------------------------------------------------------------

const KANALY = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const NaHex = (k: number[]) =>
  `#${k.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
/** Kolor `pierwszy` o krycciu `alfa` położony na `tlo` (jak `fill-x/70` w Tailwindzie). */
const zloz = (pierwszy: string, alfa: number, tlo: string) => {
  const [a, b] = [KANALY(pierwszy), KANALY(tlo)] as [number[], number[]];
  return NaHex(a.map((v, i) => v * alfa + (b[i] as number) * (1 - alfa)));
};

/** Krycie wypełnienia działki i stref zakazu na rzucie (Rzut.tsx, NakladkaZgodnosci.tsx). */
const KRYCIE_DZIALKI = 0.7;
const KRYCIE_STREFY = 0.15;
/** Krycie powierzchni nakładek sceny 3D (`bg-powierzchnia/90`) i zasłony „Przygotowuję scenę…”. */
const KRYCIE_NAKLADKI = 0.9;
const KRYCIE_ZASLONY = 0.8;
/** Skrajne tła pod nakładkami: noc (czerń) i jasne niebo (biel) — każde inne jest pomiędzy. */
const NOC = '#000000';
const NIEBO = '#ffffff';

const ZRODLA_WIDOKU2D = [
  'obiekty2d.ts',
  'Rzut.tsx',
  'NakladkaZgodnosci.tsx',
  'pomieszczenia2d.ts',
  'WarstwaSchodow.tsx',
  'WarstwaMebli.tsx',
  'LiniaWymiaru.tsx',
  'WymiaryZaznaczonego.tsx',
  'PodgladRysowania.tsx',
].map((n) => readFileSync(new URL(`../../../src/widok2d/${n}`, import.meta.url), 'utf8'));

/** Wypełnienia obiektów wg typu: nazwa tokenu z klasy `fill-<token>` (ogrodzenie ma `fill-none`). */
const OBIEKTY = Object.entries(WYGLAD).map(([typ, w]) => ({
  typ,
  wypelnienie: w.wypelnienie === 'fill-none' ? null : w.wypelnienie.replace(/^fill-/, ''),
  obrys: w.obrys.replace(/^stroke-/, ''),
}));

describe.each([
  ['jasny', JASNE],
  ['ciemny', CIEMNE_RECZNE],
] as const)('rzut 2D — kontrast, motyw %s', (_nazwa, t) => {
  const kol = (token: string) => {
    const wartosc = t[token];
    expect(wartosc, `brak tokenu ${token}`).toBeDefined();
    return wartosc as string;
  };
  const tlo = kol('rzut-tlo');
  const dzialka = zloz(kol('rzut-dzialka'), KRYCIE_DZIALKI, tlo);
  /** Tła, na których leżą napisy bez wypełnienia obiektu: płótno, działka i obwódka. */
  const tlaNapisow = [
    ['płótno', tlo],
    ['działka', dzialka],
    ['obwódka', kol('rzut-etykieta-obwodka')],
  ] as const;

  it.each([
    'rzut-etykieta',
    'rzut-etykieta-slaby',
    'rzut-do-granicy-tekst',
    'rzut-do-obiektu-tekst',
    'rzut-zaznaczenie-tekst',
    'wymiar',
  ])('napis %s ≥ 4,5 : 1 na płótnie, działce i obwódce', (token) => {
    for (const [nazwa, tlo2] of tlaNapisow) {
      expect(kontrast(kol(token), tlo2), `${token} na tle: ${nazwa}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('etykiety zgodności (błąd, ostrzeżenie) ≥ 4,5 : 1, także na strefie zakazu', () => {
    const strefa = zloz(kol('blad'), KRYCIE_STREFY, dzialka);
    for (const token of ['blad', 'ostrzezenie']) {
      for (const [nazwa, tlo2] of [...tlaNapisow, ['strefa zakazu', strefa]] as const) {
        expect(kontrast(kol(token), tlo2), `${token} na tle: ${nazwa}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it.each(OBIEKTY.filter((o) => o.wypelnienie !== null))(
    'nazwa obiektu „$typ” (rzut-etykieta) ≥ 4,5 : 1 na jego wypełnieniu',
    ({ wypelnienie }) => {
      expect(kontrast(kol('rzut-etykieta'), kol(wypelnienie as string))).toBeGreaterThanOrEqual(
        4.5,
      );
    },
  );

  // E13-02c: pomieszczenia wypełnione wg funkcji — nazwa i metraż (rzut-etykieta) czytelne
  // na każdym wypełnieniu, a ramka zaznaczonego pokoju widoczna (≥ 3 : 1, WCAG 1.4.11).
  it.each(Object.values(WYPELNIENIA_POKOI).map((k) => k.replace(/^fill-/, '')))(
    'pokój %s: etykieta ≥ 4,5 : 1, ramka zaznaczenia ≥ 3 : 1',
    (token) => {
      expect(kontrast(kol('rzut-etykieta'), kol(token))).toBeGreaterThanOrEqual(4.5);
      expect(kontrast(kol('zaznaczenie'), kol(token))).toBeGreaterThanOrEqual(3);
    },
  );

  // E13-03c: linie schodów (obrys, linia ruchu, strzałka) ≥ 3 : 1 na własnym wypełnieniu,
  // na domu i na każdym wypełnieniu pokoju, nad którym leżą.
  it('schody: obrys ≥ 3 : 1 na wypełnieniu schodów, domu i pokojach', () => {
    const obrys = kol('rzut-schody-obrys');
    const tla = [
      'rzut-schody',
      'rzut-dom',
      ...Object.values(WYPELNIENIA_POKOI).map((k) => k.replace(/^fill-/, '')),
    ];
    for (const token of tla) {
      expect(kontrast(obrys, kol(token)), token).toBeGreaterThanOrEqual(3);
    }
  });

  // E15-02c: meble — obrys i front ≥ 3 : 1 na wypełnieniu mebla, czerwony obrys ostrzeżenia
  // i strefa dostępu ≥ 3 : 1 na wypełnieniu mebla, domu i pokojach, nad którymi leżą.
  it.each(['rzut-mebel-obrys', 'rzut-mebel-blad', 'rzut-mebel-strefa'])(
    'meble: %s ≥ 3 : 1 na meblu, domu i pokojach',
    (token) => {
      const tla = [
        'rzut-mebel',
        'rzut-dom',
        ...Object.values(WYPELNIENIA_POKOI).map((k) => k.replace(/^fill-/, '')),
      ];
      for (const tlo of tla) expect(kontrast(kol(token), kol(tlo)), tlo).toBeGreaterThanOrEqual(3);
    },
  );

  it('meble: zaznaczenie ≥ 3 : 1 na wypełnieniu mebla, a ostrzeżenie odróżnia się od obrysu', () => {
    expect(kontrast(kol('zaznaczenie'), kol('rzut-mebel'))).toBeGreaterThanOrEqual(3);
    expect(kol('rzut-mebel-blad')).not.toBe(kol('rzut-mebel-obrys'));
  });

  it('litera szamba i oczyszczalni (obrys na wypełnieniu) ≥ 4,5 : 1', () => {
    expect(kontrast(kol('rzut-szambo-obrys'), kol('rzut-szambo'))).toBeGreaterThanOrEqual(4.5);
  });

  it.each([
    'rzut-granica',
    'rzut-linia-wymiaru',
    'rzut-do-granicy',
    'rzut-do-obiektu',
    'zaznaczenie',
    'wymiar',
    'rzut-droga',
    'rzut-okno',
    'rzut-drzwi',
    'blad',
    'ostrzezenie',
  ])('linia %s ≥ 3 : 1 na płótnie i na działce (WCAG 1.4.11)', (token) => {
    expect(kontrast(kol(token), tlo), `${token} na płótnie`).toBeGreaterThanOrEqual(3);
    expect(kontrast(kol(token), dzialka), `${token} na działce`).toBeGreaterThanOrEqual(3);
  });

  it.each(OBIEKTY)('obrys obiektu „$typ” ≥ 3 : 1 na płótnie i na działce', ({ obrys }) => {
    expect(kontrast(kol(obrys), tlo)).toBeGreaterThanOrEqual(3);
    expect(kontrast(kol(obrys), dzialka)).toBeGreaterThanOrEqual(3);
  });

  it('okna i drzwi widać na wypełnieniu domu (≥ 3 : 1), pień na koronie drzewa', () => {
    for (const token of ['rzut-okno', 'rzut-drzwi']) {
      expect(kontrast(kol(token), kol('rzut-dom')), token).toBeGreaterThanOrEqual(3);
    }
    expect(kontrast(kol('rzut-pien'), kol('rzut-drzewo'))).toBeGreaterThanOrEqual(3);
  });

  it('siatka jest widoczna, ale słabsza od linii wymiarów; główna mocniejsza od zwykłej', () => {
    const k = (a: string, b: string) => kontrast(kol(a), kol(b));
    expect(k('rzut-siatka', 'rzut-tlo')).toBeGreaterThan(1.05);
    expect(k('rzut-siatka-glowna', 'rzut-tlo')).toBeGreaterThan(k('rzut-siatka', 'rzut-tlo'));
    expect(k('rzut-linia-wymiaru', 'rzut-tlo')).toBeGreaterThan(
      k('rzut-siatka-glowna', 'rzut-tlo'),
    );
  });

  it('każdy typ obiektu ma wypełnienie różne od płótna (ogrodzenie — tylko obrys)', () => {
    for (const o of OBIEKTY) {
      if (o.wypelnienie) expect(kol(o.wypelnienie).toLowerCase()).not.toBe(tlo.toLowerCase());
    }
  });
});

describe('rzut 2D — motyw ciemny nie jest „jasnym arkuszem”', () => {
  it('płótno jest ciemne, napisy jasne; w jasnym — odwrotnie', () => {
    expect(jasnosc(CIEMNE_RECZNE['rzut-tlo'] as string)).toBeLessThan(0.05);
    expect(jasnosc(CIEMNE_RECZNE['rzut-etykieta'] as string)).toBeGreaterThan(0.8);
    expect(jasnosc(JASNE['rzut-tlo'] as string)).toBeGreaterThan(0.9);
    expect(jasnosc(JASNE['rzut-etykieta'] as string)).toBeLessThan(0.05);
  });

  it('wypełnienia wszystkich obiektów w ciemnym motywie są ciemne, a obrysy jasne', () => {
    for (const o of OBIEKTY) {
      if (o.wypelnienie) {
        expect(jasnosc(CIEMNE_RECZNE[o.wypelnienie] as string), o.typ).toBeLessThan(0.15);
      }
      expect(jasnosc(CIEMNE_RECZNE[o.obrys] as string), o.typ).toBeGreaterThan(0.3);
    }
  });
});

describe('rzut 2D — kolory tylko z tokenów', () => {
  const zrodla = ZRODLA_WIDOKU2D.join('\n');

  it('każda klasa `…-rzut-*` w widok2d/ wskazuje istniejący token', () => {
    const uzyte = new Set(
      [...zrodla.matchAll(/\b(?:fill|stroke|bg|text|border|outline|ring)-(rzut-[a-z-]+)/g)].map(
        (m) => m[1] as string,
      ),
    );
    expect(uzyte.size).toBeGreaterThan(20);
    for (const token of uzyte) expect(JASNE, `brak tokenu ${token}`).toHaveProperty(token);
  });

  it('żaden token `rzut-*` nie jest martwy (każdy jest użyty w widok2d/)', () => {
    for (const token of Object.keys(JASNE).filter((k) => k.startsWith('rzut-'))) {
      expect(zrodla, `token ${token} nieużyty`).toMatch(
        new RegExp(`(?:fill|stroke|bg|text|border|outline|ring)-${token}(?![a-z-])`),
      );
    }
  });

  /** Klasy kolorów z palety Tailwinda i `white`/`black` — wyjątek: pliki PDF (kolory druku). */
  const PALETA =
    /\b(?:fill|stroke|bg|text|border|outline|ring|accent|shadow|from|via|to|divide|decoration)-(?:(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3}|white|black)\b/;
  const PDF = ['eksportPdf.ts', 'pdf.ts', 'raportZgodnosci.ts'];
  const plikiWidoku = (katalog: string, koncowka: RegExp) =>
    readdirSync(new URL(`../../../src/${katalog}/`, import.meta.url))
      .filter((n) => koncowka.test(n) && !PDF.includes(n))
      .map((n) => ({
        n: `${katalog}/${n}`,
        tresc: readFileSync(new URL(`../../../src/${katalog}/${n}`, import.meta.url), 'utf8'),
      }));

  it.each([...plikiWidoku('widok2d', /\.tsx?$/), ...plikiWidoku('scena3d', /\.tsx$/)])(
    '$n: bez klas kolorów z palety Tailwinda (tylko tokeny)',
    ({ tresc }) => {
      expect(tresc.match(PALETA)).toBeNull();
    },
  );

  it('style.css nie zawiera już `arkusz-jasny` (rzut i scena idą za motywem)', () => {
    expect(CSS).not.toContain('arkusz-jasny');
  });
});

describe.each([
  ['jasny', JASNE],
  ['ciemny', CIEMNE_RECZNE],
] as const)('nakładki sceny 3D — kontrast, motyw %s', (_nazwa, t) => {
  const kol = (token: string) => t[token] as string;

  it.each([
    ['noc', NOC],
    ['jasne niebo', NIEBO],
  ])('tekst na półprzezroczystej powierzchni nad tłem: %s ≥ 4,5 : 1', (_opis, scena) => {
    const powierzchnia = zloz(kol('powierzchnia'), KRYCIE_NAKLADKI, scena);
    for (const token of ['tekst', 'tekst-slaby']) {
      expect(kontrast(kol(token), powierzchnia), token).toBeGreaterThanOrEqual(4.5);
    }
  });

  it.each([
    ['noc', NOC],
    ['jasne niebo', NIEBO],
  ])('tekst na zasłonie „Przygotowuję scenę…” nad tłem: %s ≥ 4,5 : 1', (_opis, scena) => {
    expect(kontrast(kol('tekst'), zloz(kol('tlo'), KRYCIE_ZASLONY, scena))).toBeGreaterThanOrEqual(
      4.5,
    );
  });

  it('tekst komunikatu na pełnym tle (błąd WebGL) ≥ 4,5 : 1', () => {
    expect(kontrast(kol('tekst'), kol('powierzchnia-2'))).toBeGreaterThanOrEqual(4.5);
  });

  it('przycisk po najechaniu i zaznaczona opcja listy: tekst na powierzchnia-2 ≥ 4,5 : 1', () => {
    expect(kontrast(kol('tekst'), kol('powierzchnia-2'))).toBeGreaterThanOrEqual(4.5);
    expect(kontrast(kol('akcent'), kol('powierzchnia-2'))).toBeGreaterThanOrEqual(4.5);
  });
});
