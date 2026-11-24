import type { Punkt } from '@/geometria/odcinki';
import type { ObiektTypu } from '@/projekt/obiekty';
import type { Mm } from '@/wspolne/jednostki';
import { setneNaStopnie } from '@/wspolne/jednostki';
import { KOLORY_LINIOWE } from './materialy';
import { graniastoslup, okrag, type BudowniczySiatki } from './siatka';

/**
 * Instalacje podziemne widoczne na powierzchni (ADR-023): szambo / oczyszczalnia (pokrywa
 * i włazy) oraz studnia (kręg). Okręgi mają wierzchołki na okręgu w kątach k · 360° / N od
 * osi +x działki (N podzielne przez 4), więc obwiednia w rzucie to dokładnie kwadrat koła
 * niezależnie od `rot`.
 */

export const WYSOKOSC_POKRYWY_SZAMBA: Mm = 120;
export const WYSOKOSC_WLAZU: Mm = 170;
export const MAKS_SREDNICA_WLAZU: Mm = 600;
export const WYSOKOSC_KREGU_KOPANEJ: Mm = 800;
export const WYSOKOSC_OBUDOWY_WIERCONEJ: Mm = 300;
export const BOKI_OKREGU_INSTALACJI = 24;
export const BOKI_WLAZU = 12;

/** Faza okręgu w układzie lokalnym obiektu, by w układzie działki pierwszy wierzchołek był na +x. */
export const fazaOkregu = (rot: number): number => (-setneNaStopnie(rot) * Math.PI) / 180;

/** Środki włazów w układzie lokalnym: `tank` — jeden w środku, `treatment` — w 1/3 i 2/3 osi x. */
export function srodkiWlazow(o: ObiektTypu<'septic'>): Punkt[] {
  const [w, d] = o.size;
  if (o.kind === 'tank') return [[w / 2, d / 2]];
  return [
    [w / 3, d / 2],
    [(2 * w) / 3, d / 2],
  ];
}

/**
 * Średnica włazu (mm): 600, ale nie więcej niż 0,6 krótszego boku; przy `treatment` także
 * nie więcej niż 0,9 odstępu środków (w / 3), żeby dwa włazy nie nachodziły na siebie.
 */
export const srednicaWlazu = (o: ObiektTypu<'septic'>): Mm => {
  const ograniczenie = Math.min(MAKS_SREDNICA_WLAZU, 0.6 * Math.min(o.size[0], o.size[1]));
  return o.kind === 'treatment' ? Math.min(ograniczenie, (0.9 * o.size[0]) / 3) : ograniczenie;
};

/** Szambo: pokrywa (prostokąt rzutu albo 24-kąt) do 120 mm i włazy — walce 12-kątne do 170 mm. */
export function dodajSzambo(bld: BudowniczySiatki, o: ObiektTypu<'septic'>): void {
  const [w, d] = o.size;
  const faza = fazaOkregu(o.rot);
  const rogi: Punkt[] =
    o.shape === 'circle'
      ? okrag([w / 2, d / 2], w / 2, BOKI_OKREGU_INSTALACJI, faza)
      : [
          [0, 0],
          [w, 0],
          [w, d],
          [0, d],
        ];
  graniastoslup(bld, 'pokrywa', KOLORY_LINIOWE.beton, rogi, 0, WYSOKOSC_POKRYWY_SZAMBA, {
    gora: true,
  });
  const promien = srednicaWlazu(o) / 2;
  for (const srodek of srodkiWlazow(o)) {
    graniastoslup(
      bld,
      'wlazy',
      KOLORY_LINIOWE.wlaz,
      okrag(srodek, promien, BOKI_WLAZU, faza),
      WYSOKOSC_POKRYWY_SZAMBA,
      WYSOKOSC_WLAZU,
      { gora: true },
    );
  }
}

/** Studnia: pełny walec 24-kątny z pokrywą; kopana do 800 mm, wiercona (obudowa głowicy) do 300. */
export function dodajStudnie(bld: BudowniczySiatki, o: ObiektTypu<'well'>): void {
  const [w, d] = o.size;
  const wysokosc = o.kind === 'dug' ? WYSOKOSC_KREGU_KOPANEJ : WYSOKOSC_OBUDOWY_WIERCONEJ;
  graniastoslup(
    bld,
    'krag',
    KOLORY_LINIOWE.beton,
    okrag([w / 2, d / 2], w / 2, BOKI_OKREGU_INSTALACJI, fazaOkregu(o.rot)),
    0,
    wysokosc,
    { gora: true },
  );
}
