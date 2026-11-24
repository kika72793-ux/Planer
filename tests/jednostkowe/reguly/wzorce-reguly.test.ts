import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { Zestaw } from '@/reguly/schemat';
import { wczytajZestaw } from '@/reguly/zestaw';
import { wczytajTekst } from '@/zapis/plik';
import {
  porownajZestawy,
  raportMarkdown,
  wynikiProste,
  type WynikProsty,
} from '../../../scripts/raport-regul';

// Oczekiwane wyniki reguł projektów wzorcowych (E4-10) liczone na FIKCYJNYM zestawie
// (tests/fikstury/reguly/README.md) — progi zmyślone, nie są prawem. Prawdziwe zestawy są puste.
const KATALOG = fileURLToPath(new URL('../../wzorcowe/', import.meta.url));
const FIKSTURY = fileURLToPath(new URL('../../fikstury/reguly/', import.meta.url));

function zestaw(plik: string): Zestaw {
  const w = wczytajZestaw(JSON.parse(readFileSync(FIKSTURY + plik, 'utf8')));
  if (!w.ok) throw new Error(w.blad.join('\n'));
  return w.wartosc;
}
const STARY = zestaw('zestaw-fikcyjny.json');
const NOWY = zestaw('zestaw-fikcyjny-zmieniony.json');

const nazwy = readdirSync(KATALOG)
  .filter((p) => p.endsWith('.planer.json'))
  .map((p) => p.replace('.planer.json', ''));

function projekt(nazwa: string) {
  const w = wczytajTekst(readFileSync(`${KATALOG}${nazwa}.planer.json`, 'utf8'));
  if (!w.ok) throw new Error(nazwa);
  return w.wartosc.projekt;
}

/** Pole `regulyFikcyjne` jest w `.oczekiwane.json` albo (pełne projekty) w `.reguly-fikcyjne.json`. */
function oczekiwane(nazwa: string): WynikProsty[] | undefined {
  for (const przyrostek of ['oczekiwane', 'reguly-fikcyjne']) {
    const f = `${KATALOG}${nazwa}.${przyrostek}.json`;
    if (!existsSync(f)) continue;
    const tresc = JSON.parse(readFileSync(f, 'utf8')) as { regulyFikcyjne?: WynikProsty[] };
    if (tresc.regulyFikcyjne) return tresc.regulyFikcyjne;
  }
  return undefined;
}

describe('wzorce — oczekiwane wyniki reguł (zestaw FIKCYJNY)', () => {
  it('co najmniej 50 projektów wzorcowych, każdy z oczekiwanymi wynikami reguł', () => {
    expect(nazwy.length).toBeGreaterThanOrEqual(50);
    expect(nazwy.filter((n) => oczekiwane(n) === undefined)).toEqual([]);
  });

  it.each(nazwy)('%s: ocena = oczekiwane', (nazwa) => {
    expect(wynikiProste(projekt(nazwa), STARY)).toEqual(oczekiwane(nazwa));
  });

  it('progi: ściana z oknem 4099 mm nie spełnia, 4100 mm spełnia (liczone ręcznie)', () => {
    const w = oczekiwane('reguly-okno-tuz-przed-i-za-progiem') ?? [];
    const sciany = w.filter((x) => x.regulaId === 't-sciana-z-otworami');
    expect(sciany.map((x) => [x.element, x.status, x.wartosc])).toEqual([
      ['dom-1/3', 'nie-spelnia', 4099],
      ['dom-2/3', 'spelnia', 4100],
    ]);
  });
});

describe('raport zmian reguł', () => {
  const projekty = nazwy.map((nazwa) => ({ nazwa, projekt: projekt(nazwa) }));

  it('ten sam zestaw → brak zmian', () => {
    const r = porownajZestawy(projekty, STARY, STARY);
    expect(r.zmiany).toEqual([]);
    expect(r.projektyZmienione).toEqual([]);
    expect(r.liczbaProjektow).toBe(nazwy.length);
    expect(raportMarkdown(r)).toContain('Brak zmian wyników.');
  });

  it('próg ściany z otworami 4100 → 4200 zmienia dokładnie jeden wynik (dom z oknem 4100 mm)', () => {
    const r = porownajZestawy(projekty, STARY, NOWY);
    expect(r.zmiany).toHaveLength(1);
    expect(r.zmiany[0]).toMatchObject({
      projekt: 'reguly-okno-tuz-przed-i-za-progiem',
      regulaId: 't-sciana-z-otworami',
      element: 'dom-2/3',
      stary: { status: 'spelnia', wartosc: 4100 },
      nowy: { status: 'nie-spelnia', wartosc: 4100 },
    });
    expect(r.projektyZmienione).toEqual(['reguly-okno-tuz-przed-i-za-progiem']);
    const md = raportMarkdown(r);
    expect(md).toContain('zmienionych: 1 w 1 projektach');
    expect(md).toContain(
      '| reguly-okno-tuz-przed-i-za-progiem | t-sciana-z-otworami | dom-2 | dom-2/3 | spelnia (4100 mm) | nie-spelnia (4100 mm) |',
    );
  });

  it('wynik, który znika albo się pojawia, jest zmianą (z drugim obiektem w tabeli)', () => {
    const [szambo] = projekty.filter((p) => p.nazwa === 'reguly-szambo-przy-studni');
    const bezSzamba = {
      ...(szambo as (typeof projekty)[number]),
      projekt: {
        ...(szambo as (typeof projekty)[number]).projekt,
        objects: (szambo as (typeof projekty)[number]).projekt.objects.filter(
          (o) => o.id !== 'szambo-1',
        ),
      },
    };
    const r = porownajZestawy([szambo as (typeof projekty)[number]], STARY, STARY);
    expect(r.zmiany).toEqual([]);
    const dwa = [szambo as (typeof projekty)[number], bezSzamba];
    // Ten sam projekt pod dwiema nazwami: raport liczy każdy osobno i nie myli drugiego obiektu.
    expect(porownajZestawy(dwa, STARY, STARY).liczbaWynikow).toBeGreaterThan(r.liczbaWynikow);
    const ze = raportMarkdown({
      ...r,
      zmiany: [
        {
          projekt: 'p',
          regulaId: 'r',
          obiektId: 'a',
          obiektDrugiId: 'b',
          element: null,
          stary: null,
          nowy: { regulaId: 'r', obiektId: 'a', element: null, status: 'spelnia', wartosc: null },
        },
      ],
      projektyZmienione: ['p'],
    });
    expect(ze).toContain('| p | r | a / b | — | — | spelnia |');
  });
});
