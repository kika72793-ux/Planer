import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { projektDemo } from '@/projekt/demo';
import { obiektDomyslny } from '@/projekt/domyslne';
import type { Obiekt, Projekt } from '@/projekt/schemat';
import { postepListy, wczytajListe } from '@/reguly/listaKontrolna';
import { proceduryObiektow, wymagaProcedury } from '@/reguly/procedury';
import type { Zestaw } from '@/reguly/schemat';
import { wczytajZestaw } from '@/reguly/zestaw';
import listaDane from '@reguly-dane/lista-kontrolna.json';
import pb from '@reguly-dane/PB-procedury.json';

// Zestaw FIKCYJNY (tests/fikstury/reguly/README.md): akt „TEST”, warunki zmyślone — nie prawo.
const SUROWY = JSON.parse(
  readFileSync(new URL('../../fikstury/reguly/procedury-fikcyjne.json', import.meta.url), 'utf8'),
) as { reguly: Record<string, unknown>[] } & Record<string, unknown>;

function zestaw(surowe: unknown = SUROWY): Zestaw {
  const w = wczytajZestaw(surowe);
  if (!w.ok) throw new Error(w.blad.join('\n'));
  return w.wartosc;
}
const FIKCYJNY = zestaw();
const DZIEN = '2026-10-30';

const z = (...obiekty: Obiekt[]): Projekt => ({ ...projektDemo(), objects: obiekty });
const dom = () => projektDemo().objects[0] as Obiekt;
const propozycja = (p: Projekt, id: string, zs: Zestaw = FIKCYJNY) => {
  const w = proceduryObiektow(p, zs, DZIEN).obiekty.find((o) => o.obiektId === id);
  if (!w) throw new Error(`brak ${id}`);
  return w;
};

describe('proceduryObiektow (E4-09)', () => {
  it('najłagodniejsza procedura, której warunki obiekt spełnia — z podstawą i wersją', () => {
    // Dom demo 100 m² > 70 m² (fikcyjny próg) → tylko reguła ogólna: pozwolenie.
    expect(propozycja(projektDemo(), 'dom-1')).toMatchObject({
      proponowana: 'pozwolenie',
      regulaId: 't-dom-pozwolenie',
      podstawa: { opis: 'art. 1 ust. 2 pkt 3 (Dz.U. 2000 poz. 9999)' },
      zestaw: { id: 'TEST-PROCEDURY', wersja: '9.9.8', stanPrawnyNa: '2026-01-01' },
      wymagaSprawdzenia: false,
    });
    const maly = { ...dom(), size: [8000, 8000] as [number, number] };
    expect(propozycja(z(maly), 'dom-1')).toMatchObject({
      proponowana: 'zgloszenie',
      regulaId: 't-dom-zgloszenie',
    });
  });

  it('licznik obiektów na powierzchnię działki', () => {
    const wiata = (i: number) => obiektDomyslny('carport', `wiata-${i}`, [i * 3500, 30000]);
    const cztery = proceduryObiektow(z(wiata(0), wiata(1), wiata(2), wiata(3)), FIKCYJNY, DZIEN);
    // ⌊1000,48 m² / 500 m²⌋ · 2 = 4.
    expect(cztery.liczniki).toEqual([
      { regulaId: 't-wiata-bez', typy: ['carport'], liczba: 4, limit: 4, spelnia: true },
    ]);
    expect(cztery.obiekty.every((o) => o.proponowana === 'bez-formalnosci')).toBe(true);
    const piec = proceduryObiektow(
      z(wiata(0), wiata(1), wiata(2), wiata(3), wiata(4)),
      FIKCYJNY,
      DZIEN,
    );
    expect(piec.liczniki[0]).toMatchObject({ liczba: 5, spelnia: false });
    expect(piec.obiekty[0]).toMatchObject({
      proponowana: null,
      ostrzezenia: ['nie-ustalono', 'brak-wyboru'],
    });
  });

  it('warunki: rodzaj obiektu, odległość od granicy, wysokość, rozpiętość', () => {
    const szambo = obiektDomyslny('septic', 'szambo-1', [3000, 3000]);
    expect(propozycja(z(szambo), 'szambo-1').proponowana).toBe('zgloszenie');
    expect(propozycja(z({ ...szambo, pos: [1000, 3000] }), 'szambo-1').proponowana).toBeNull();
    expect(propozycja(z({ ...szambo, kind: 'treatment' }), 'szambo-1').proponowana).toBeNull();
    const plot = obiektDomyslny('fence', 'plot-1', [0, 1000]);
    expect(propozycja(z(plot), 'plot-1').proponowana).toBe('bez-formalnosci');
    expect(propozycja(z({ ...plot, height: 2400 }), 'plot-1').proponowana).toBeNull();
    // Taras nie ma wysokości — warunek wysokości nie do sprawdzenia → reguła nie pasuje.
    const taras = obiektDomyslny('terrace', 'taras-1', [3000, 30000]);
    expect(propozycja(z(taras), 'taras-1').proponowana).toBeNull();
    const altana = obiektDomyslny('gazebo', 'altana-1', [3000, 30000]);
    expect(propozycja(z(altana), 'altana-1')).toMatchObject({
      proponowana: 'bez-formalnosci',
      wymagaSprawdzenia: true,
    });
    expect(propozycja(z({ ...altana, size: [3200, 3200] }), 'altana-1').proponowana).toBeNull();
  });

  it('ostrzeżenia: brak wyboru, wybór łagodniejszy niż proponowany', () => {
    expect(propozycja(projektDemo(), 'dom-1').ostrzezenia).toEqual(['brak-wyboru']);
    const lagodny = { ...projektDemo(), procedures: { 'dom-1': 'notification' as const } };
    expect(propozycja(lagodny, 'dom-1')).toMatchObject({
      wybrana: 'zgloszenie',
      ostrzezenia: ['wybor-lagodniejszy'],
    });
    const surowy = { ...projektDemo(), procedures: { 'dom-1': 'permit' as const } };
    expect(propozycja(surowy, 'dom-1').ostrzezenia).toEqual([]);
  });

  it('zieleń nie wymaga procedury', () => {
    const drzewo = obiektDomyslny('tree', 'drzewo-1', [3000, 30000]);
    expect(wymagaProcedury(drzewo)).toBe(false);
    expect(proceduryObiektow(z(drzewo), FIKCYJNY, DZIEN).obiekty).toEqual([]);
  });

  it('pusty zestaw PB-procedury: „nie ustalono” dla każdego obiektu, zestaw niekompletny', () => {
    const w = proceduryObiektow(projektDemo(), zestaw(pb), DZIEN);
    expect(w).toMatchObject({ liczbaRegul: 0, liczniki: [], zestaw: { kompletny: false } });
    expect(w.obiekty).toEqual([
      expect.objectContaining({
        proponowana: null,
        podstawa: null,
        ostrzezenia: ['nie-ustalono', 'brak-wyboru'],
        zestaw: { id: 'PB-PROCEDURY', wersja: '0.1.0', stanPrawnyNa: null },
      }),
    ]);
  });

  it('schemat: limit liczby wymaga obu progów; procedura z listy', () => {
    const regula = SUROWY.reguly[2] as Record<string, unknown>;
    const bez = (zmien: Record<string, unknown>) => {
      const w = wczytajZestaw({ ...SUROWY, reguly: [{ ...regula, ...zmien }] });
      return w.ok ? '' : w.blad.join('\n');
    };
    expect(
      bez({ progi: [{ nazwa: 'liczba-na-powierzchnie', wartosc: 2, jednostka: 'szt' }] }),
    ).toContain('podaje się razem');
    expect(bez({ warunki: { typy: ['carport'], procedura: 'zakaz' } })).toContain('„procedura”');
    expect(bez({ warunki: { typy: ['carport'] } })).toContain('Brak warunku „procedura”');
  });
});

describe('lista kontrolna', () => {
  const w = wczytajListe(listaDane);
  if (!w.ok) throw new Error(w.blad.join());
  const lista = w.wartosc;

  it('dane przechodzą walidację; postęp z projektu (kroki spoza listy pomijane)', () => {
    expect(lista.kroki.length).toBeGreaterThan(3);
    const pierwszy = lista.kroki[0]?.id as string;
    const p = { ...projektDemo(), checklist: [pierwszy, 'nieznany-krok'] };
    const postep = postepListy(lista, p);
    expect(postep).toMatchObject({ zrobione: 1, wszystkie: lista.kroki.length });
    expect(postep.kroki[0]?.zrobiony).toBe(true);
    expect(postepListy(lista, projektDemo()).zrobione).toBe(0);
  });

  it('odrzuca powtórzony krok i podstawę bez cytatu', () => {
    const krok = { id: 'a', nazwa: 'A' };
    const zly = wczytajListe({ ...lista, kroki: [krok, krok] });
    expect(zly.ok ? '' : zly.blad.join()).toContain('Powtórzony krok');
    const bezCytatu = wczytajListe({
      ...lista,
      kroki: [
        {
          ...krok,
          podstawa: {
            akt: { publikator: 'Dz.U.', rok: 2000, pozycja: 1, tytul: 'TEST' },
            jednostka: { artykul: '1' },
            cytat: '',
          },
        },
      ],
    });
    expect(bezCytatu.ok ? '' : bezCytatu.blad.join()).toContain('cytat');
    expect(wczytajListe(null).ok).toBe(false);
  });
});
