import fc from 'fast-check';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { Dom, Pomieszczenie, Projekt } from '@/projekt/schemat';
import { pomieszczeniaKondygnacji } from '@/wnetrza/pomieszczenia';
import { przedmiarKondygnacji } from '@/wnetrza/powierzchnie';
import { wczytajTekst } from '@/zapis/plik';

const KATALOG = fileURLToPath(new URL('../../wzorcowe/', import.meta.url));

interface OczekiwanePokoj {
  punkt: [number, number];
  posadzkaMm2: number;
  sufitMm2: number;
  scianyMm2: number;
  scianyBruttoMm2: number;
  otworyMm2: number;
  obwodMm: number;
}
interface Oczekiwane {
  przedmiar: {
    domId: string;
    kondygnacje: Record<
      string,
      {
        pomieszczenia: OczekiwanePokoj[];
        posadzkaMm2: number;
        sufitMm2: number;
        scianyMm2: number;
      }
    >;
  };
}

function wzorzec(): { projekt: Projekt; oczekiwane: Oczekiwane['przedmiar'] } {
  const w = wczytajTekst(readFileSync(`${KATALOG}przedmiar-pietrowy.planer.json`, 'utf8'));
  if (!w.ok) throw new Error('wzorzec się nie wczytał');
  const o = JSON.parse(
    readFileSync(`${KATALOG}przedmiar-pietrowy.oczekiwane.json`, 'utf8'),
  ) as Oczekiwane;
  return { projekt: w.wartosc.projekt, oczekiwane: o.przedmiar };
}

describe('wzorzec piętrowy — ręczny przedmiar co do mm²', () => {
  const { projekt, oczekiwane } = wzorzec();
  for (const [floorId, oczek] of Object.entries(oczekiwane.kondygnacje)) {
    it(`kondygnacja ${floorId}`, () => {
      const w = przedmiarKondygnacji(projekt, oczekiwane.domId, floorId);
      expect(w.pomieszczenia).toHaveLength(oczek.pomieszczenia.length);
      oczek.pomieszczenia.forEach((o, i) => {
        const { punkt: _p, ...liczby } = o;
        expect(w.pomieszczenia[i], `pokój ${i}`).toMatchObject(liczby);
      });
      expect([w.posadzkaMm2, w.sufitMm2, w.scianyMm2]).toEqual([
        oczek.posadzkaMm2,
        oczek.sufitMm2,
        oczek.scianyMm2,
      ]);
    });
  }

  it('wszystko w liczbach całkowitych, wykończenia domyślne bez ostrzeżeń', () => {
    for (const floorId of Object.keys(oczekiwane.kondygnacje)) {
      for (const p of przedmiarKondygnacji(projekt, 'dom-1', floorId).pomieszczenia) {
        for (const x of [
          p.posadzkaMm2,
          p.sufitMm2,
          p.scianyMm2,
          p.scianyBruttoMm2,
          p.otworyMm2,
          p.obwodMm,
        ]) {
          expect(Number.isInteger(x)).toBe(true);
        }
        expect(p.ostrzezenia).toEqual([]);
        expect(p.wykonczenia.wall.rodzaj).toBeTruthy();
      }
    }
  });

  it('materiał z nadpisania; nieznany materiał daje ostrzeżenie', () => {
    const p = structuredClone(projekt);
    const rooms: Pomieszczenie[] = [
      {
        id: 'p1',
        at: [2000, 4000],
        use: 'bathroom',
        floorFinish: { material: 'deska-dab', color: '#112233' },
        wallFinish: { material: 'nie-ma' },
      },
    ];
    ((p.objects[0] as Dom).floors[0] as { rooms: Pomieszczenie[] }).rooms = rooms;
    const l = przedmiarKondygnacji(p, 'dom-1', 'dom-1-parter').pomieszczenia.find(
      (x) => x.klucz === 'p1',
    );
    expect(l?.wykonczenia.floor).toMatchObject({ kolor: '#112233', rodzaj: 'drewno' });
    expect(l?.ostrzezenia).toHaveLength(1);
    expect(l?.wykonczenia.ceiling.pozycja?.powierzchnia).toBe('ceiling');
  });

  it('brak domu albo kondygnacji — pusty przedmiar', () => {
    const pusty = { pomieszczenia: [], posadzkaMm2: 0, sufitMm2: 0, scianyMm2: 0 };
    expect(przedmiarKondygnacji(projekt, 'nie-ma', 'dom-1-parter')).toEqual(pusty);
    expect(przedmiarKondygnacji(projekt, 'sciana-1', 'dom-1-parter')).toEqual(pusty);
    expect(przedmiarKondygnacji(projekt, 'dom-1', 'nie-ma')).toEqual(pusty);
  });

  it('ściana ukośna i niska kondygnacja: otwory przycięte do wysokości, wynik ≥ 0', () => {
    const p = structuredClone(projekt);
    const d = p.objects[0] as Dom;
    (d.floors[0] as { height: number }).height = 1800; // drzwi 2100 i okno do 2400 sięgają ponad ścianę
    const w = przedmiarKondygnacji(p, 'dom-1', 'dom-1-parter');
    for (const x of w.pomieszczenia) {
      expect(x.scianyMm2).toBeGreaterThanOrEqual(0);
      // otwór = długość na obwodzie × (1800 − z0) dla przyciętej wysokości
      expect(x.otworyMm2).toBeLessThanOrEqual(x.scianyBruttoMm2);
    }
    const lewy = w.pomieszczenia.find((x) => x.posadzkaMm2 === 25_560_000);
    // drzwi zewn. 1000 × 1800 + okno 1000 × (1800 − 900) + drzwi działowe 900 × 1800
    expect(lewy?.otworyMm2).toBe(1000 * 1800 + 1000 * 900 + 900 * 1800);
  });

  it('dom obrócony o 90° daje ten sam przedmiar (zaokrąglenia ≤ obwód × wysokość × 1 mm)', () => {
    const p = structuredClone(projekt);
    const d = p.objects[0] as Dom;
    const sciana = p.objects[1];
    d.rot = 9000;
    if (sciana?.type === 'partition') {
      // lokalne (4000, 0)→(4000, 8000) po obrocie o 90° wokół pos (5000, 10000).
      sciana.points = [
        [5000, 14000],
        [-3000, 14000],
      ];
    }
    const a = przedmiarKondygnacji(projekt, 'dom-1', 'dom-1-pietro');
    const b = przedmiarKondygnacji(p, 'dom-1', 'dom-1-pietro');
    expect(b.pomieszczenia.map((x) => x.posadzkaMm2)).toEqual(
      a.pomieszczenia.map((x) => x.posadzkaMm2),
    );
    expect(b.scianyMm2).toBe(a.scianyMm2);
    const parter = przedmiarKondygnacji(p, 'dom-1', 'dom-1-parter');
    expect(parter.pomieszczenia.map((x) => x.scianyMm2).sort()).toEqual([48_260_000, 58_260_000]);
  });
});

describe('gałęzie brzegowe', () => {
  const { projekt } = wzorzec();

  it('otwór bez wysokości i parapetu dostaje wymiary domyślne (okno 1200 × 1500 od 900)', () => {
    const p = structuredClone(projekt);
    const d = p.objects[0] as Dom;
    d.walls = [
      {
        side: 1,
        openings: [{ id: 'okno-x', kind: 'window', at: 3000, width: 1200, floor: 'dom-1-pietro' }],
      },
    ];
    const w = przedmiarKondygnacji(p, 'dom-1', 'dom-1-pietro');
    expect(w.pomieszczenia[0]?.otworyMm2).toBe(1200 * 1500);
    // drzwi domyślne 900 × 2100 od 0
    d.walls = [
      {
        side: 1,
        openings: [{ id: 'drzwi-x', kind: 'door', at: 3000, width: 900, floor: 'dom-1-pietro' }],
      },
    ];
    expect(przedmiarKondygnacji(p, 'dom-1', 'dom-1-pietro').pomieszczenia[0]?.otworyMm2).toBe(
      900 * 2100,
    );
  });

  it('drzwi na drugim odcinku łamanej ściany działowej; otwór poza obwodem pokoju nie jest odejmowany', () => {
    const p = structuredClone(projekt);
    const sciana = p.objects[1];
    if (sciana?.type !== 'partition') throw new Error('brak ściany');
    // lokalnie: (4000,0) → (4000,4000) → (8000,4000); drzwi na drugim odcinku (at 5000, szer. 900).
    sciana.points = [
      [9000, 10000],
      [9000, 14000],
      [13000, 14000],
    ];
    sciana.doors = [{ id: 'drzwi-w1', at: 5000, width: 900 }];
    const w = przedmiarKondygnacji(p, 'dom-1', 'dom-1-parter');
    // Ściana nie dzieli już domu (kończy się w pokoju) — jeden pokój; drzwi leżą na pasie ściany,
    // który jest otworem pokoju, więc trafiają na jego obwód.
    expect(w.pomieszczenia).toHaveLength(1);
    for (const x of w.pomieszczenia) expect(x.scianyMm2).toBeGreaterThan(0);
  });
});

describe('właściwości', () => {
  const { projekt } = wzorzec();
  it('powierzchnie ≥ 0, suma posadzek = suma pól pokoi, otwór schodów zmniejsza sufit o pole w pokoju', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 500, max: 4000 }),
        fc.integer({ min: 500, max: 5000 }),
        fc.integer({ min: 4, max: 20 }),
        fc.integer({ min: 600, max: 1200 }),
        (x, y, risers, width) => {
          const p = structuredClone(projekt);
          const d = p.objects[0] as Dom;
          const parter = d.floors[0];
          if (parter) {
            parter.stairs = [
              { id: 'schody-1', pos: [x, y], rot: 0, kind: 'straight', width, risers, going: 280 },
            ];
          }
          const przedmiar = przedmiarKondygnacji(p, 'dom-1', 'dom-1-parter');
          const pokoje = pomieszczeniaKondygnacji(p, 'dom-1', 'dom-1-parter').pomieszczenia;
          expect(przedmiar.posadzkaMm2).toBe(pokoje.reduce((s, q) => s + q.poleMm2, 0));
          const otwor = (risers - 1) * 280 * width;
          for (const q of przedmiar.pomieszczenia) {
            for (const v of [q.posadzkaMm2, q.sufitMm2, q.scianyMm2])
              expect(v).toBeGreaterThanOrEqual(0);
            expect(q.sufitMm2).toBeLessThanOrEqual(q.posadzkaMm2);
          }
          // Suma ubytku sufitu = pole otworu, o ile cały leży w pokojach (nie w pasie ściany/poza domem).
          const ubytek = przedmiar.posadzkaMm2 - przedmiar.sufitMm2;
          expect(ubytek).toBeLessThanOrEqual(otwor);
          const wPokoju =
            x >= 4050 && x + (risers - 1) * 280 <= 9600 && y >= 400 && y + width <= 7600;
          if (wPokoju) expect(ubytek).toBe(otwor);
        },
      ),
      { numRuns: 80 },
    );
  });

  it('posadzka piętra = metraż pokoju − otwór w stropie pod nią (E14-00b); metraż pokoju bez zmian', () => {
    const piętro = przedmiarKondygnacji(projekt, 'dom-1', 'dom-1-pietro');
    const pokoj = pomieszczeniaKondygnacji(projekt, 'dom-1', 'dom-1-pietro').pomieszczenia[0];
    const otwor = 15 * 280 * 900; // schody proste parteru: 15 stopni × 280, szerokość 900
    expect(pokoj?.poleMm2).toBe(66_240_000);
    expect(piętro.pomieszczenia[0]?.posadzkaMm2).toBe(66_240_000 - otwor);
    expect(piętro.pomieszczenia[0]?.posadzkaMm2).toBe(62_460_000);
    expect((piętro.pomieszczenia[0]?.posadzkaMm2 ?? 0) + otwor).toBe(pokoj?.poleMm2);
    expect(piętro.sufitMm2).toBe(66_240_000); // sufit piętra bez zmian (brak schodów na piętrze)
  });

  it('dom bez schodów: posadzka = metraż pokoju na każdej kondygnacji (jak przed zmianą)', () => {
    const p = structuredClone(projekt);
    for (const f of (p.objects[0] as Dom).floors) f.stairs = [];
    for (const f of (p.objects[0] as Dom).floors) {
      const przedmiar = przedmiarKondygnacji(p, 'dom-1', f.id);
      const pokoje = pomieszczeniaKondygnacji(p, 'dom-1', f.id).pomieszczenia;
      expect(przedmiar.posadzkaMm2).toBe(pokoje.reduce((s, q) => s + q.poleMm2, 0));
      expect(przedmiar.sufitMm2).toBe(przedmiar.posadzkaMm2);
    }
  });

  it('właściwość: ubytek posadzki piętra = ubytek sufitu parteru = pole otworu, gdy cały leży w pokoju', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 500, max: 4000 }),
        fc.integer({ min: 500, max: 5000 }),
        fc.integer({ min: 4, max: 20 }),
        fc.integer({ min: 600, max: 1200 }),
        (x, y, risers, width) => {
          const p = structuredClone(projekt);
          const parter = (p.objects[0] as Dom).floors[0];
          if (parter) {
            parter.stairs = [
              { id: 'schody-1', pos: [x, y], rot: 0, kind: 'straight', width, risers, going: 280 },
            ];
          }
          const gora = przedmiarKondygnacji(p, 'dom-1', 'dom-1-pietro');
          const pole = pomieszczeniaKondygnacji(p, 'dom-1', 'dom-1-pietro').pomieszczenia.reduce(
            (s, q) => s + q.poleMm2,
            0,
          );
          const otwor = (risers - 1) * 280 * width;
          const ubytek = pole - gora.posadzkaMm2;
          expect(ubytek).toBeGreaterThanOrEqual(0);
          expect(ubytek).toBeLessThanOrEqual(otwor);
          if (x >= 400 && x + (risers - 1) * 280 <= 9600 && y >= 400 && y + width <= 7600) {
            expect(ubytek).toBe(otwor);
          }
          // parter: posadzka bez zmian (nic pod nim)
          expect(przedmiarKondygnacji(p, 'dom-1', 'dom-1-parter').posadzkaMm2).toBe(
            pomieszczeniaKondygnacji(p, 'dom-1', 'dom-1-parter').pomieszczenia.reduce(
              (s, q) => s + q.poleMm2,
              0,
            ),
          );
        },
      ),
      { numRuns: 60 },
    );
  });
});
