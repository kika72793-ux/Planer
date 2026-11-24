import { parterKondygnacji } from '@/projekt/kondygnacje';
import { DOMYSLNY_OTWOR, type RodzajOtworu } from '@/projekt/otwory';
import { scianyDomu } from '@/projekt/sciany';
import type { Dom } from '@/projekt/schemat';
import { formatujM, type Mm } from '@/wspolne/jednostki';

/**
 * Oznaczenia i tabela stolarki domu (E23-09a, UX p. 27): okna O1, O2…, drzwi D1, D2… —
 * numeracja ciągła w całym domu (kondygnacje od najniższej, ściany po numerze boku, otwory
 * po odległości od początku ściany), więc oznaczenie jest jednoznaczne na każdym arkuszu.
 * Czyste dane z projektu; wymiary w mm całkowitych.
 */

export interface PozycjaStolarki {
  /** „O1”, „D1”… */
  oznaczenie: string;
  rodzaj: RodzajOtworu;
  /** Identyfikator otworu w projekcie i numer boku ściany. */
  idOtworu: string;
  bok: number;
  szerokosc: Mm;
  /** Wysokość otworu; bez zapisanej — domyślna dla rodzaju (`DOMYSLNY_OTWOR`). */
  wysokosc: Mm;
  floorId: string;
  /** Nazwa kondygnacji (np. „Parter”). */
  kondygnacja: string;
}

export const NAZWA_RODZAJU_STOLARKI: Readonly<Record<RodzajOtworu, string>> = {
  window: 'Okno',
  door: 'Drzwi',
};
const PREFIKS: Readonly<Record<RodzajOtworu, string>> = { window: 'O', door: 'D' };

/** Wszystkie okna i drzwi domu z oznaczeniami, w kolejności: kondygnacja, bok, położenie. */
export function tabelaStolarki(dom: Dom): PozycjaStolarki[] {
  const parter = parterKondygnacji(dom)?.id;
  const sciany = scianyDomu(dom);
  const liczniki: Record<RodzajOtworu, number> = { window: 0, door: 0 };
  const wynik: PozycjaStolarki[] = [];
  for (const f of dom.floors) {
    for (const s of sciany) {
      for (const x of s.otwory) {
        if ((x.otwor.floor ?? parter) !== f.id) continue;
        const rodzaj = x.otwor.kind;
        liczniki[rodzaj] += 1;
        wynik.push({
          oznaczenie: `${PREFIKS[rodzaj]}${liczniki[rodzaj]}`,
          rodzaj,
          idOtworu: x.otwor.id,
          bok: s.bok,
          szerokosc: x.otwor.width,
          wysokosc: x.otwor.height ?? DOMYSLNY_OTWOR[rodzaj].height ?? 0,
          floorId: f.id,
          kondygnacja: f.name,
        });
      }
    }
  }
  return wynik;
}

/** „1,20 × 1,50 m” — szerokość × wysokość otworu. */
export const wymiarStolarki = (p: Pick<PozycjaStolarki, 'szerokosc' | 'wysokosc'>): string =>
  `${formatujM(p.szerokosc).replace(' m', '')} × ${formatujM(p.wysokosc)}`;
