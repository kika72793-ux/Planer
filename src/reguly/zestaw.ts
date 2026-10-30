import { z } from 'zod';
import type { Mm } from '@/wspolne/jednostki';
import { porazka, sukces, type Wynik } from '@/wspolne/wynik';
import {
  schematNadpisania,
  schematZestawu,
  type Nadpisanie,
  type Prog,
  type Regula,
  type Zestaw,
} from './schemat';

/** Wynik sprawdzenia reguły (E4-05 i dalej): zawsze z podstawą prawną. */
export interface WynikReguly {
  status: 'spelnia' | 'nie-spelnia' | 'wymaga-sprawdzenia';
  regulaId: string;
  podstawa: string;
  odleglosc?: Mm;
  wymagane?: Mm;
}

function opiszBledy(blad: z.ZodError): string[] {
  return blad.issues.map((i) => `${i.path.join('.') || '(zestaw)'}: ${i.message}`);
}

/** Wczytanie i walidacja zestawu (surowy JSON z `reguly/`). */
export function wczytajZestaw(surowe: unknown): Wynik<Zestaw, string[]> {
  const wynik = schematZestawu.safeParse(surowe);
  return wynik.success ? sukces(wynik.data) : porazka(opiszBledy(wynik.error));
}

/** Wersje reguł obowiązujące w danym dniu (`RRRR-MM-DD`); najwyżej jedna na klucz. */
export function regulyNaDzien(zestaw: Zestaw, dzien: string): Regula[] {
  if (!z.iso.date().safeParse(dzien).success) {
    throw new Error(`Niepoprawna data: ${dzien}`);
  }
  return zestaw.reguly.filter(
    (r) => r.obowiazujeOd <= dzien && (r.obowiazujeDo === null || dzien <= r.obowiazujeDo),
  );
}

/** Dane zestawu dla interfejsu: wersja, „stan prawny na” i kompletność. */
export interface InformacjaOZestawie {
  id: string;
  nazwa: string;
  wersja: string;
  stanPrawnyNa: string | null;
  /** Fałsz, gdy brak reguł, są reguły do uzupełnienia albo niezweryfikowane. */
  kompletny: boolean;
  liczbaRegul: number;
  liczbaNiezweryfikowanych: number;
  doUzupelnienia: string[];
}

export function informacjaOZestawie(zestaw: Zestaw): InformacjaOZestawie {
  const liczbaNiezweryfikowanych = zestaw.reguly.filter(
    (r) => r.weryfikacja.status === 'niezweryfikowana',
  ).length;
  return {
    id: zestaw.id,
    nazwa: zestaw.nazwa,
    wersja: zestaw.wersja,
    stanPrawnyNa: zestaw.stanPrawnyNa,
    kompletny:
      zestaw.reguly.length > 0 &&
      zestaw.doUzupelnienia.length === 0 &&
      liczbaNiezweryfikowanych === 0 &&
      zestaw.stanPrawnyNa !== null,
    liczbaRegul: zestaw.reguly.length,
    liczbaNiezweryfikowanych,
    doUzupelnienia: zestaw.doUzupelnienia.map((d) => d.klucz),
  };
}

/** Podstawa prawna do komunikatu, np. „§ 12 ust. 1 pkt 2 lit. a (Dz.U. 2000 poz. 1)”. */
export function opisPodstawy(regula: Regula): string {
  const j = regula.jednostka;
  const czesci = [j.paragraf === undefined ? `art. ${j.artykul}` : `§ ${j.paragraf}`];
  if (j.ustep !== undefined) czesci.push(`ust. ${j.ustep}`);
  if (j.punkt !== undefined) czesci.push(`pkt ${j.punkt}`);
  if (j.litera !== undefined) czesci.push(`lit. ${j.litera}`);
  const a = regula.akt;
  return `${czesci.join(' ')} (${a.publikator} ${a.rok} poz. ${a.pozycja})`;
}

/** Próg po nadpisaniu: pierwotna wartość i źródło (MPZP/WZ) zostają widoczne. */
export type ProgZastosowany = Prog & {
  nadpisanie?: { zrodlo: Nadpisanie['zrodlo']; pierwotnaWartosc: number };
};
export type RegulaZastosowana = Omit<Regula, 'progi'> & { progi: ProgZastosowany[] };

/**
 * Nadpisania progów z MPZP/WZ dla jednego projektu (zapis w projekcie — E4-08, ADR-029).
 * Nadpisanie nieznanego progu albo w innej jednostce to błąd danych.
 */
export function zastosujNadpisania(
  reguly: readonly Regula[],
  surowe: unknown,
): Wynik<RegulaZastosowana[], string[]> {
  const parsowane = z.array(schematNadpisania).safeParse(surowe);
  if (!parsowane.success) return porazka(opiszBledy(parsowane.error));
  const bledy: string[] = [];
  const wynik: RegulaZastosowana[] = reguly.map((r) => ({ ...r, progi: [...r.progi] }));
  for (const n of parsowane.data) {
    const regula = wynik.find((r) => r.klucz === n.klucz);
    const indeks = regula?.progi.findIndex((p) => p.nazwa === n.prog) ?? -1;
    const prog = regula?.progi[indeks];
    if (regula === undefined || prog === undefined) {
      bledy.push(`Nieznany próg „${n.klucz}/${n.prog}”.`);
    } else if (prog.jednostka !== n.jednostka) {
      bledy.push(`Próg „${n.klucz}/${n.prog}” jest w ${prog.jednostka}, nie w ${n.jednostka}.`);
    } else {
      const pierwotnaWartosc = prog.nadpisanie?.pierwotnaWartosc ?? prog.wartosc;
      regula.progi[indeks] = {
        ...prog,
        wartosc: n.wartosc,
        nadpisanie: { zrodlo: n.zrodlo, pierwotnaWartosc },
      };
    }
  }
  return bledy.length > 0 ? porazka(bledy) : sukces(wynik);
}
