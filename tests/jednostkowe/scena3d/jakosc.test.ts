import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { KATEGORIA, type TypObiektu } from '@/projekt/obiekty';
import {
  czyRendererProgramowy,
  dprPoziomu,
  blokadaPowrotuMs,
  bezOdbic,
  efektyPoziomu,
  cienieOgraniczone,
  kaskadyPoziomu,
  nastepnyPoziom,
  NAJNIZSZY_POZIOM,
  opisGpu,
  poZejsciu,
  powrotZablokowany,
  PUSTA_HISTORIA,
  type HistoriaZejsc,
  poziomJakosci,
  POZIOMY_JAKOSCI,
  profilJakosci,
  PROGI_ADAPTACJI,
  PROMIEN_MIEKKI,
  promienCieniPoziomu,
  rzucaCien,
  statystykiAdaptacji,
  type StatystykiAdaptacji,
  trybCieni,
  wymuszenieEfektow,
} from '@/scena3d/jakosc';
import { PomiarKlatek } from '@/scena3d/pomiar';

const TYPY = Object.keys(KATEGORIA) as TypObiektu[];
const st = (probki: number, p95Dol: number | null, p95Gora = p95Dol): StatystykiAdaptacji => ({
  probki,
  p95Dol,
  p95Gora,
});

describe('poziomy jakości', () => {
  it('tabela z ADR-025', () => {
    expect(POZIOMY_JAKOSCI.map((p) => [p.dprMaks, p.rozmiarCieni])).toEqual([
      [2, 2048],
      [1.5, 1024],
      [1.25, 1024],
      [1, 512],
      [1, null],
    ]);
  });
  it('DPR = min(maks. poziomu, urządzenia)', () => {
    expect(dprPoziomu(0, 2.75)).toBe(2);
    expect(dprPoziomu(1, 2.75)).toBe(1.5);
    expect(dprPoziomu(3, 2.75)).toBe(1);
    expect(dprPoziomu(0, 1)).toBe(1);
  });
  it('cień: poziom 0 wszystkie, 1–3 budynki i zadaszenia, 4 nikt', () => {
    expect(TYPY.filter((t) => rzucaCien(t, 0))).toEqual(TYPY);
    const budynki = TYPY.filter((t) => ['budynek', 'zadaszenie'].includes(KATEGORIA[t]));
    for (const p of [1, 2, 3]) expect(TYPY.filter((t) => rzucaCien(t, p))).toEqual(budynki);
    expect(budynki).toHaveLength(5);
    expect(TYPY.some((t) => rzucaCien(t, 4))).toBe(false);
  });
});

describe('cienie kaskadowe i miękkie krawędzie (E9-03c)', () => {
  it('tabela: kaskady 3, 2, 1, 1, 1; miękkie krawędzie tylko na poziomach 0–2', () => {
    expect(POZIOMY_JAKOSCI.map((p) => [p.kaskady, p.miekkie])).toEqual([
      [3, true],
      [2, true],
      [1, true],
      [1, false],
      [1, false],
    ]);
  });
  it('każdy niższy poziom ma nie więcej kaskad i nie bardziej miękkie cienie (adaptacja w dół tylko je zdejmuje)', () => {
    for (let p = 1; p <= NAJNIZSZY_POZIOM; p++) {
      expect(poziomJakosci(p).kaskady, `kaskady na poziomie ${p}`).toBeLessThanOrEqual(
        poziomJakosci(p - 1).kaskady,
      );
      expect(Number(poziomJakosci(p).miekkie), `miękkie na poziomie ${p}`).toBeLessThanOrEqual(
        Number(poziomJakosci(p - 1).miekkie),
      );
    }
  });
  it('kaskadyPoziomu: komputer 3 / 2 / 1 / 1, poziom bez cieni 0', () => {
    expect([0, 1, 2, 3, 4].map((p) => kaskadyPoziomu(p, false))).toEqual([3, 2, 1, 1, 0]);
  });
  it('urządzenie ograniczone ma pojedynczą mapę (tam, gdzie są cienie)', () => {
    expect([0, 1, 2, 3, 4].map((p) => kaskadyPoziomu(p, true))).toEqual([1, 1, 1, 1, 0]);
  });
  it('ograniczone: renderowanie programowe w trybie Auto; wybór ręczny znosi ograniczenie; telefon nie jest ograniczony', () => {
    expect(cienieOgraniczone({ programowy: true, reczny: false })).toBe(true);
    expect(cienieOgraniczone({ programowy: true, reczny: true })).toBe(false);
    expect(cienieOgraniczone({ programowy: false, reczny: false })).toBe(false);
    expect(cienieOgraniczone({ programowy: false, reczny: true })).toBe(false);
    // Telefon i tablet w trybie Auto: jedna mapa (ADR-038); wybór ręczny znosi ograniczenie.
    expect(cienieOgraniczone({ programowy: false, reczny: false, dotyk: true })).toBe(true);
    expect(cienieOgraniczone({ programowy: false, reczny: true, dotyk: true })).toBe(false);
  });
  it('trybCieni: 0 → brak, 1 → pojedyncza, 2–3 → kaskadowe', () => {
    expect([0, 1, 2, 3].map(trybCieni)).toEqual(['brak', 'pojedyncza', 'kaskadowe', 'kaskadowe']);
  });
  it('promień PCF: poziomy 0–2 miękkie (≥ 3 także na telefonie), 3–4 jak z profilu', () => {
    const telefon = profilJakosci(true);
    const komputer = profilJakosci(false);
    expect(PROMIEN_MIEKKI).toBe(3);
    expect([0, 1, 2, 3, 4].map((p) => promienCieniPoziomu(p, telefon))).toEqual([3, 3, 3, 1, 1]);
    expect([0, 1, 2, 3, 4].map((p) => promienCieniPoziomu(p, komputer))).toEqual([3, 3, 3, 3, 3]);
  });
  it('profil większy niż próg miękkości zostaje (miękkość to dolna granica)', () => {
    expect(promienCieniPoziomu(0, { poziomStartowy: 0, promienCieni: 5 })).toBe(5);
  });
});

describe('efekty obrazu (E9-03)', () => {
  it('tabela: AO i bloom tylko na górze, FXAA/SMAA tylko w łańcuchu, poziomy 2–4 bez łańcucha', () => {
    expect(POZIOMY_JAKOSCI.map((p) => [p.ao, p.bloom, p.aa])).toEqual([
      ['pelna', true, 'smaa'],
      ['polowa', false, 'fxaa'],
      ['brak', false, 'msaa'],
      ['brak', false, 'msaa'],
      ['brak', false, 'msaa'],
    ]);
  });
  it('SSR i SSGI (E9-03d, ADR-038): tylko na poziomie Ultra', () => {
    expect(POZIOMY_JAKOSCI.map((p) => [p.ssr, p.ssgi])).toEqual([
      [true, true],
      [false, false],
      [false, false],
      [false, false],
      [false, false],
    ]);
  });
  it('SSGI daje okluzję, więc poziom z SSGI ma też AO (zastępuje GTAO, nie dubluje go)', () => {
    for (const p of POZIOMY_JAKOSCI) {
      if (p.ssgi) expect(p.ao).not.toBe('brak');
    }
  });
  it('każdy poziom ma nie więcej efektów niż poprzedni (adaptacja w dół tylko je zdejmuje)', () => {
    const ranga = { brak: 0, polowa: 1, pelna: 2 } as const;
    for (let p = 1; p <= NAJNIZSZY_POZIOM; p++) {
      const wyzszy = poziomJakosci(p - 1);
      const nizszy = poziomJakosci(p);
      expect(ranga[nizszy.ao], `AO na poziomie ${p}`).toBeLessThanOrEqual(ranga[wyzszy.ao]);
      expect(Number(nizszy.bloom), `bloom na poziomie ${p}`).toBeLessThanOrEqual(
        Number(wyzszy.bloom),
      );
      expect(Number(nizszy.ssr), `SSR na poziomie ${p}`).toBeLessThanOrEqual(Number(wyzszy.ssr));
      expect(Number(nizszy.ssgi), `SSGI na poziomie ${p}`).toBeLessThanOrEqual(Number(wyzszy.ssgi));
    }
  });
  it('komputer: łańcuch na poziomach 0–1, bez niego na 2–4 (bezpośredni render, MSAA)', () => {
    expect([0, 1, 2, 3, 4].map((p) => efektyPoziomu(p, false).lancuch)).toEqual([
      true,
      true,
      false,
      false,
      false,
    ]);
    expect(efektyPoziomu(0, false)).toEqual({
      ao: 'pelna',
      bloom: true,
      aa: 'smaa',
      ssr: true,
      ssgi: true,
      lancuch: true,
    });
    expect(efektyPoziomu(1, false)).toEqual({
      ao: 'polowa',
      bloom: false,
      aa: 'fxaa',
      ssr: false,
      ssgi: false,
      lancuch: true,
    });
    for (const p of [2, 3, 4]) {
      expect(efektyPoziomu(p, false)).toEqual({
        ao: 'brak',
        bloom: false,
        aa: 'msaa',
        ssr: false,
        ssgi: false,
        lancuch: false,
      });
    }
  });
  it('urządzenie ograniczone (telefon, render programowy): nigdy AO, bloomu, SSR, SSGI ani łańcucha', () => {
    for (let p = 0; p <= NAJNIZSZY_POZIOM; p++) {
      expect(efektyPoziomu(p, true), `poziom ${p}`).toEqual({
        ao: 'brak',
        bloom: false,
        aa: 'msaa',
        ssr: false,
        ssgi: false,
        lancuch: false,
      });
    }
    // Poziom startowy telefonu ma AO w tabeli, ale telefon go nie dostaje.
    const start = profilJakosci(true).poziomStartowy;
    expect(poziomJakosci(start).ao).not.toBe('brak');
    expect(efektyPoziomu(start, true).ao).toBe('brak');
  });
  it('spójność: łańcuch ⇔ AO, bloom, SSR lub SSGI; antyaliasing sprzętowy dokładnie wtedy, gdy łańcucha nie ma', () => {
    for (const ograniczone of [false, true]) {
      for (let p = -1; p <= NAJNIZSZY_POZIOM + 1; p++) {
        const e = efektyPoziomu(p, ograniczone);
        expect(e.lancuch).toBe(e.ao !== 'brak' || e.bloom || e.ssr || e.ssgi);
        expect(e.aa === 'msaa').toBe(!e.lancuch);
        if (e.ssgi) expect(e.ao).not.toBe('brak');
      }
    }
  });
  it('bez odbić (awaria łańcucha z SSR / SSGI): te same AO, bloom i antyaliasing, bez SSR i SSGI', () => {
    expect(bezOdbic(efektyPoziomu(0, false))).toEqual({
      ao: 'pelna',
      bloom: true,
      aa: 'smaa',
      ssr: false,
      ssgi: false,
      lancuch: true,
    });
    // Poziom 1 nie ma odbić — nic się nie zmienia; bez AO i bloomu łańcucha nie ma (MSAA wprost).
    expect(bezOdbic(efektyPoziomu(1, false))).toEqual(efektyPoziomu(1, false));
    expect(
      bezOdbic({ ao: 'brak', bloom: false, aa: 'smaa', ssr: true, ssgi: true, lancuch: true }),
    ).toEqual({ ao: 'brak', bloom: false, aa: 'msaa', ssr: false, ssgi: false, lancuch: false });
  });
  it('poziom spoza zakresu i ułamek → jak najbliższy dozwolony', () => {
    expect(efektyPoziomu(-2, false)).toEqual(efektyPoziomu(0, false));
    expect(efektyPoziomu(1.9, false)).toEqual(efektyPoziomu(1, false));
    expect(efektyPoziomu(40, false)).toEqual(efektyPoziomu(NAJNIZSZY_POZIOM, false));
  });
  it('renderowanie programowe rozpoznane po opisie GPU', () => {
    for (const opis of [
      'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)',
      'llvmpipe (LLVM 15.0.7, 256 bits)',
      'Mesa softpipe',
      'Microsoft Basic Render Driver',
      'Google SwiftShader',
    ]) {
      expect(czyRendererProgramowy(opis), opis).toBe(true);
    }
    for (const opis of [
      '',
      'ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Direct3D11 vs_5_0 ps_5_0, D3D11)',
      'ANGLE (Apple, ANGLE Metal Renderer: Apple M2, Unspecified Version)',
      'Adreno (TM) 730',
      'Mali-G710',
    ]) {
      expect(czyRendererProgramowy(opis), opis).toBe(false);
    }
  });
  it('opis GPU z backendu WebGL: odmaskowany, zwykły, bez informacji, WebGPU i wyjątek', () => {
    const kontekst = (zRozszerzeniem: boolean, blad = false) => ({
      backend: {
        gl: {
          RENDERER: 7937,
          getExtension: (n: string) =>
            zRozszerzeniem && n === 'WEBGL_debug_renderer_info'
              ? { UNMASKED_RENDERER_WEBGL: 37446 }
              : null,
          getParameter: (p: number) => {
            if (blad) throw new Error('utrata kontekstu');
            return p === 37446 ? 'ANGLE (Google, SwiftShader driver)' : 'WebKit WebGL';
          },
        },
      },
    });
    expect(opisGpu(kontekst(true))).toBe('ANGLE (Google, SwiftShader driver)');
    expect(opisGpu(kontekst(false))).toBe('WebKit WebGL');
    expect(opisGpu(kontekst(true, true))).toBe('');
    expect(opisGpu({ backend: { isWebGPUBackend: true } })).toBe('');
    expect(opisGpu({})).toBe('');
    expect(czyRendererProgramowy(opisGpu(kontekst(true)))).toBe(true);
    expect(czyRendererProgramowy(opisGpu(kontekst(false)))).toBe(false);
  });
  it('?efekty=1 wymusza, ?efekty=0 wyłącza, reszta — decyduje urządzenie', () => {
    expect(wymuszenieEfektow('?efekty=1')).toBe(true);
    expect(wymuszenieEfektow('?diagnostyka=1&efekty=1')).toBe(true);
    expect(wymuszenieEfektow('?efekty=0')).toBe(false);
    for (const q of ['', '?', '?efekty=', '?efekty=2', '?efekty=tak', '?efekty=1x', '?inne=1']) {
      expect(wymuszenieEfektow(q), q).toBeNull();
    }
  });
});

describe('nastepnyPoziom', () => {
  const baza = { poziom: 1, start: 1, odOstatniejZmianyMs: 3000 };
  it('w dół przy wolnych klatkach (po progach próbek i czasu)', () => {
    expect(nastepnyPoziom({ ...baza, statystyki: st(30, 40) })).toBe(2);
    expect(nastepnyPoziom({ ...baza, statystyki: st(29, 40) })).toBe(1);
    expect(nastepnyPoziom({ ...baza, statystyki: st(30, 33.3) })).toBe(1);
    expect(nastepnyPoziom({ ...baza, odOstatniejZmianyMs: 1999, statystyki: st(100, 40) })).toBe(1);
  });
  it('nie schodzi poniżej poziomu 4', () => {
    expect(nastepnyPoziom({ ...baza, poziom: 4, statystyki: st(100, 80) })).toBe(4);
  });
  it('w górę tylko poniżej startu, po 180 próbkach i 5 s', () => {
    const b = { poziom: 3, start: 1, odOstatniejZmianyMs: 5000 };
    expect(nastepnyPoziom({ ...b, statystyki: st(180, 16) })).toBe(2);
    expect(nastepnyPoziom({ ...b, statystyki: st(179, 16) })).toBe(3);
    expect(nastepnyPoziom({ ...b, statystyki: st(180, 20) })).toBe(3);
    expect(nastepnyPoziom({ ...b, odOstatniejZmianyMs: 4999, statystyki: st(180, 16) })).toBe(3);
    expect(nastepnyPoziom({ ...b, poziom: 1, statystyki: st(500, 10) })).toBe(1);
  });
  it('bez próbek poziom stoi', () => {
    expect(nastepnyPoziom({ ...baza, statystyki: st(0, null) })).toBe(1);
  });
});

describe('poziomy jakości: granice (E3-05)', () => {
  it('profil startowy: telefon poziom 1 i promień 1, komputer poziom 0 i promień 3', () => {
    expect(profilJakosci(true)).toEqual({ poziomStartowy: 1, promienCieni: 1 });
    expect(profilJakosci(false)).toEqual({ poziomStartowy: 0, promienCieni: 3 });
  });
  it('poziom spoza zakresu i ułamek → najbliższy dozwolony', () => {
    expect(poziomJakosci(-3)).toBe(POZIOMY_JAKOSCI[0]);
    expect(poziomJakosci(1.9)).toBe(POZIOMY_JAKOSCI[1]);
    expect(poziomJakosci(99)).toBe(POZIOMY_JAKOSCI[NAJNIZSZY_POZIOM]);
    expect(NAJNIZSZY_POZIOM).toBe(4);
  });
  it('kto rzuca cień: wszystkie / budynki / nikt', () => {
    expect(POZIOMY_JAKOSCI.map((p) => p.rzucaja)).toEqual([
      'wszystkie',
      'budynki',
      'budynki',
      'budynki',
      'nikt',
    ]);
  });
  it('dprPoziomu: DPR urządzenia 1 / 2,75 / 0,8 na wszystkich poziomach, nieprawidłowy → 1', () => {
    expect([0, 1, 2, 3, 4].map((p) => dprPoziomu(p, 1))).toEqual([1, 1, 1, 1, 1]);
    expect([0, 1, 2, 3, 4].map((p) => dprPoziomu(p, 2.75))).toEqual([2, 1.5, 1.25, 1, 1]);
    // Dolnego ograniczenia nie ma w jakosc.ts (ADR-025: poniżej 1 nie schodzimy w Scena3D).
    expect([0, 1, 2, 3, 4].map((p) => dprPoziomu(p, 0.8))).toEqual([0.8, 0.8, 0.8, 0.8, 0.8]);
    for (const zly of [0, -2, NaN, Infinity]) expect(dprPoziomu(0, zly)).toBe(1);
  });
  it('własność: DPR ≤ min(maks. poziomu, urządzenia), dodatni i nierosnący z poziomem', () => {
    fc.assert(
      fc.property(fc.double({ min: 0.1, max: 6, noNaN: true }), (dpr) => {
        let poprzedni = Infinity;
        for (let p = 0; p <= 4; p++) {
          const d = dprPoziomu(p, dpr);
          expect(d).toBeGreaterThan(0);
          expect(d).toBeLessThanOrEqual(Math.min(POZIOMY_JAKOSCI[p]?.dprMaks ?? 0, dpr));
          expect(d).toBeLessThanOrEqual(poprzedni);
          poprzedni = d;
        }
      }),
    );
  });
});

describe('nastepnyPoziom: wartości graniczne (E3-05)', () => {
  const dol = { poziom: 1, start: 1, odOstatniejZmianyMs: 2000 };
  const gora = { poziom: 3, start: 1, odOstatniejZmianyMs: 5000 };
  it('progi stałe z ADR-025', () => {
    expect(PROGI_ADAPTACJI).toMatchObject({
      dolMinProbek: 30,
      dolOknoProbek: 120,
      dolMinCzasMs: 2000,
      goraMinProbek: 180,
      goraOknoProbek: 180,
      goraP95Ms: 20,
      goraMinCzasMs: 5000,
    });
    expect(PROGI_ADAPTACJI.dolP95Ms).toBeCloseTo(33.3333, 3);
  });
  it('w dół: 29 / 30 próbek, p95 33,3 / 33,4 ms, 1999 / 2000 ms', () => {
    expect(nastepnyPoziom({ ...dol, statystyki: st(29, 50) })).toBe(1);
    expect(nastepnyPoziom({ ...dol, statystyki: st(30, 50) })).toBe(2);
    expect(nastepnyPoziom({ ...dol, statystyki: st(30, 33.3) })).toBe(1);
    expect(nastepnyPoziom({ ...dol, statystyki: st(30, 33.4) })).toBe(2);
    expect(nastepnyPoziom({ ...dol, statystyki: st(30, 1000 / 30) })).toBe(1); // dokładnie 30 kl./s
    expect(nastepnyPoziom({ ...dol, odOstatniejZmianyMs: 1999, statystyki: st(30, 50) })).toBe(1);
    expect(nastepnyPoziom({ ...dol, odOstatniejZmianyMs: 2000, statystyki: st(30, 50) })).toBe(2);
  });
  it('w dół: brak p95 mimo próbek nie schodzi; poziom 3 → 4; poziom 4 stoi', () => {
    expect(nastepnyPoziom({ ...dol, statystyki: st(500, null, 50) })).toBe(1);
    expect(nastepnyPoziom({ ...dol, poziom: 3, statystyki: st(30, 50) })).toBe(4);
    expect(nastepnyPoziom({ ...dol, poziom: 4, statystyki: st(30, 50) })).toBe(4);
  });
  it('w górę: 179 / 180 próbek, p95 19,9 / 20 ms, 4999 / 5000 ms', () => {
    expect(nastepnyPoziom({ ...gora, statystyki: st(179, 10) })).toBe(3);
    expect(nastepnyPoziom({ ...gora, statystyki: st(180, 10) })).toBe(2);
    expect(nastepnyPoziom({ ...gora, statystyki: st(180, 19.9) })).toBe(2);
    expect(nastepnyPoziom({ ...gora, statystyki: st(180, 20) })).toBe(3);
    expect(nastepnyPoziom({ ...gora, odOstatniejZmianyMs: 4999, statystyki: st(180, 10) })).toBe(3);
    expect(nastepnyPoziom({ ...gora, odOstatniejZmianyMs: 5000, statystyki: st(180, 10) })).toBe(2);
    expect(nastepnyPoziom({ ...gora, statystyki: st(500, 10, null) })).toBe(3);
  });
  it('w górę nie wyżej niż poziom startowy (start 0 pozwala na 0, start 1 nie)', () => {
    expect(
      nastepnyPoziom({ poziom: 1, start: 0, odOstatniejZmianyMs: 9999, statystyki: st(999, 5) }),
    ).toBe(0);
    expect(
      nastepnyPoziom({ poziom: 0, start: 0, odOstatniejZmianyMs: 9999, statystyki: st(999, 5) }),
    ).toBe(0);
    expect(
      nastepnyPoziom({ poziom: 1, start: 1, odOstatniejZmianyMs: 9999, statystyki: st(999, 5) }),
    ).toBe(1);
    expect(
      nastepnyPoziom({ poziom: 4, start: 1, odOstatniejZmianyMs: 9999, statystyki: st(999, 5) }),
    ).toBe(3);
  });
  it('gdy spełnione oba warunki (okna 120 i 180 różnią się), pierwszeństwo ma zejście w dół', () => {
    expect(
      nastepnyPoziom({
        poziom: 2,
        start: 1,
        odOstatniejZmianyMs: 9999,
        statystyki: st(500, 40, 10),
      }),
    ).toBe(3);
  });
  it('własność: wynik różni się o ≤ 1, zostaje w 0…4 i nigdy nie przekracza startu w górę', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 4 }),
        fc.integer({ min: 0, max: 4 }),
        fc.integer({ min: 0, max: 400 }),
        fc.option(fc.double({ min: 0, max: 100, noNaN: true }), { nil: null }),
        fc.option(fc.double({ min: 0, max: 100, noNaN: true }), { nil: null }),
        fc.integer({ min: 0, max: 20_000 }),
        (poziom, start, probki, p95Dol, p95Gora, ms) => {
          const w = nastepnyPoziom({
            poziom,
            start,
            statystyki: { probki, p95Dol, p95Gora },
            odOstatniejZmianyMs: ms,
          });
          expect(Math.abs(w - poziom)).toBeLessThanOrEqual(1);
          expect(w).toBeGreaterThanOrEqual(0);
          expect(w).toBeLessThanOrEqual(4);
          if (w < poziom) expect(w).toBeGreaterThanOrEqual(start);
        },
      ),
    );
  });
});

describe('statystykiAdaptacji i adaptacja w czasie (E3-05)', () => {
  it('okna: p95Dol z ostatnich 120 próbek, p95Gora z ostatnich 180', () => {
    const p = new PomiarKlatek();
    for (let i = 0; i < 180; i++) p.dodaj(50);
    for (let i = 0; i < 120; i++) p.dodaj(10);
    expect(statystykiAdaptacji(p)).toEqual({ probki: 300, p95Dol: 10, p95Gora: 50 });
    expect(statystykiAdaptacji(new PomiarKlatek())).toEqual({
      probki: 0,
      p95Dol: null,
      p95Gora: null,
    });
  });
  it('ciąg wolnych klatek (50 ms) schodzi o jeden poziom na okres 2 s, aż do poziomu 4', () => {
    const p = new PomiarKlatek();
    let poziom = 0;
    let odZmiany = 0;
    const zmiany: number[] = [];
    for (let t = 50; t <= 12_000; t += 50) {
      p.dodaj(50);
      odZmiany += 50;
      const nowy = nastepnyPoziom({
        poziom,
        start: 0,
        statystyki: statystykiAdaptacji(p),
        odOstatniejZmianyMs: odZmiany,
      });
      if (nowy !== poziom) {
        zmiany.push(t);
        poziom = nowy;
        p.zeruj();
        odZmiany = 0;
      }
    }
    expect(zmiany).toEqual([2000, 4000, 6000, 8000]);
    expect(poziom).toBe(4);
  });
  it('szybkie klatki (10 ms) wracają o jeden poziom na 5 s, do startu i nie wyżej', () => {
    const p = new PomiarKlatek();
    let poziom = 4;
    let odZmiany = 0;
    const zmiany: number[] = [];
    for (let t = 10; t <= 20_000; t += 10) {
      p.dodaj(10);
      odZmiany += 10;
      const nowy = nastepnyPoziom({
        poziom,
        start: 1,
        statystyki: statystykiAdaptacji(p),
        odOstatniejZmianyMs: odZmiany,
      });
      if (nowy !== poziom) {
        zmiany.push(t);
        poziom = nowy;
        p.zeruj();
        odZmiany = 0;
      }
    }
    expect(zmiany).toEqual([5000, 10_000, 15_000]);
    expect(poziom).toBe(1);
  });
});

describe('adaptacja: brak oscylacji poziomów (blokada powrotu)', () => {
  /**
   * Klatki naprzemienne: poziom ≥ `k` ma klatkę 18 ms (p95 < 20), poziom k−1 i niższe — 35 ms
   * (p95 > 33,3). Bez blokady adaptacja skakałaby co ~7 s. Symulacja jak w `AdaptacjaJakosci`:
   * sprawdzenie co 250 ms, zerowanie pomiaru po każdej zmianie, historia zejść.
   */
  function symuluj(czasS: number, k: number, startPoziom = k - 1) {
    const pomiar = new PomiarKlatek();
    let poziom = startPoziom;
    let historia: HistoriaZejsc = PUSTA_HISTORIA;
    let ostatniaZmiana = 0;
    let nastepneSprawdzenie = 250;
    const zmiany: number[] = [];
    let t = 0;
    while (t < czasS * 1000) {
      const klatka = poziom >= k ? 18 : 35;
      t += klatka;
      pomiar.dodaj(klatka);
      if (t < nastepneSprawdzenie) continue;
      nastepneSprawdzenie = t + 250;
      const nowy = nastepnyPoziom({
        poziom,
        start: 1,
        statystyki: statystykiAdaptacji(pomiar),
        odOstatniejZmianyMs: t - ostatniaZmiana,
        historia,
        terazMs: t,
      });
      if (nowy === poziom) continue;
      if (nowy > poziom) historia = poZejsciu(historia, poziom, t);
      zmiany.push(t);
      poziom = nowy;
      pomiar.zeruj();
      ostatniaZmiana = t;
    }
    return { zmiany, poziom };
  }

  it('bez blokady poziomy oscylowałyby co kilka sekund (sprawdzenie symulacji)', () => {
    // Ten sam przebieg z pustą historią w każdym kroku: wiele zmian w 60 s.
    const pomiar = new PomiarKlatek();
    let poziom = 1;
    let ostatnia = 0;
    let n = 0;
    for (let t = 0; t < 60_000; t += 10) {
      const klatka = poziom >= 2 ? 18 : 35;
      for (let i = 0; i < klatka / 10; i++) pomiar.dodaj(klatka);
      const nowy = nastepnyPoziom({
        poziom,
        start: 1,
        statystyki: statystykiAdaptacji(pomiar),
        odOstatniejZmianyMs: t - ostatnia,
      });
      if (nowy !== poziom) {
        n++;
        poziom = nowy;
        pomiar.zeruj();
        ostatnia = t;
      }
    }
    expect(n).toBeGreaterThan(4);
  });

  it('w żadnym oknie 60 s po zmianie nie ma więcej niż 2 zmian, a w 10 min najwyżej 5', () => {
    const { zmiany, poziom } = symuluj(600, 2);
    expect(zmiany.length).toBeGreaterThanOrEqual(1);
    expect(zmiany.length).toBeLessThanOrEqual(5);
    for (const od of zmiany) {
      const wOknie = zmiany.filter((c) => c >= od && c < od + 60_000).length;
      expect(wOknie, `okno od ${od} ms`).toBeLessThanOrEqual(2);
    }
    // Po trzecim zejściu z poziomu 1 poziom 2 zostaje do końca spaceru.
    expect(poziom).toBe(2);
    expect(zmiany.filter((c) => c > 300_000)).toEqual([]);
  });

  it('blokada: 60 s, 120 s, potem do końca spaceru; nowa historia (nowy spacer) ją zdejmuje', () => {
    expect([0, 1, 2, 3, 9].map(blokadaPowrotuMs)).toEqual([0, 60_000, 120_000, Infinity, Infinity]);
    let h = poZejsciu(PUSTA_HISTORIA, 1, 1000);
    expect(powrotZablokowany(h, 1, 60_999)).toBe(true);
    expect(powrotZablokowany(h, 1, 61_000)).toBe(false);
    expect(powrotZablokowany(h, 0, 1001)).toBe(false);
    h = poZejsciu(poZejsciu(h, 1, 70_000), 1, 90_000);
    expect(powrotZablokowany(h, 1, 1e12)).toBe(true);
    expect(powrotZablokowany(PUSTA_HISTORIA, 1, 0)).toBe(false);
  });

  it('powrót w górę bez wcześniejszego zejścia nie jest blokowany', () => {
    const wejscie = { poziom: 3, start: 1, odOstatniejZmianyMs: 5000, statystyki: st(180, 16) };
    expect(nastepnyPoziom(wejscie)).toBe(2);
    expect(
      nastepnyPoziom({ ...wejscie, historia: poZejsciu(PUSTA_HISTORIA, 2, 0), terazMs: 5000 }),
    ).toBe(3);
  });
});
