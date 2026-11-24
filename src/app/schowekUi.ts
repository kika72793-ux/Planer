import type { Magazyn } from '@/projekt/magazyn';
import { MAKS_OPERACJI_ZBIORCZEJ, type Obiekt, type Operacja } from '@/projekt/schemat';
import type { TypObiektu } from '@/projekt/obiekty';
import type { Punkt } from '@/geometria/odcinki';
import { opisBledu } from './bledy';
import type { Komunikat } from './plikProjektu';
import {
  operacjaUsunWiele,
  operacjaWklej,
  operacjaZPalety,
  PRZESUNIECIE_WKLEJENIA,
} from '@/projekt/schowek';

export type Schowek = { obiekty: Obiekt[]; wklejen: number };

/** Co operacje schowka potrzebują od `App` (stan widoku i magazyn). */
export interface KontekstSchowka {
  magazyn: Magazyn;
  ustawKomunikat: (k: Komunikat) => void;
  ustawPanelOtwarty: (otwarty: boolean) => void;
  /** Zdejmuje komunikat błędu (po udanej zmianie). */
  czyscBlad: () => void;
  ustawSchowek: (s: Schowek) => void;
  zaznaczWiele: (ids: string[]) => void;
  /** Zaznaczenie jednego obiektu (`zaznacz` z `App`). */
  zaznacz: (id: string) => void;
  /** Czyści zaznaczenie. */
  wyczysc: () => void;
}

/**
 * Operacje schowka (wklej, powiel, usuń, paleta) — leniwy kawałek poza JS startowym (E9-11b);
 * obiekty czytamy z magazynu w chwili wykonania, nie z renderu.
 */
const obiektyTeraz = (k: KontekstSchowka) => k.magazyn.getState().historia.projekt.objects;

/**
 * Zbiorcza zmiana projektu; odrzucenie (także zbyt duża operacja) pokazuje powód w panelu,
 * jak w polach wymiarów.
 */
function wykonajZbiorczo(k: KontekstSchowka, op: Operacja): boolean {
  const blad = (tresc: string) => {
    k.ustawKomunikat({ rodzaj: 'blad', tresc });
    k.ustawPanelOtwarty(true);
    return false;
  };
  if (op.type === 'batch' && op.ops.length > MAKS_OPERACJI_ZBIORCZEJ) {
    return blad(
      `Za dużo obiektów naraz (${op.ops.length}); jedna zmiana obejmuje najwyżej ${MAKS_OPERACJI_ZBIORCZEJ}. Zaznacz mniej obiektów.`,
    );
  }
  const wynik = k.magazyn.getState().sprobuj(op);
  if (!wynik.ok) return blad(`Nie wykonano zmiany: ${opisBledu(wynik.blad)}`);
  k.czyscBlad();
  return true;
}

export function wklej(k: KontekstSchowka, z: Schowek): void {
  const n = z.wklejen + 1;
  const wynik = operacjaWklej(z.obiekty, obiektyTeraz(k), [
    PRZESUNIECIE_WKLEJENIA[0] * n,
    PRZESUNIECIE_WKLEJENIA[1] * n,
  ]);
  if (wynik && wykonajZbiorczo(k, wynik.op)) {
    k.ustawSchowek({ ...z, wklejen: n });
    k.zaznaczWiele(wynik.ids);
  }
}

export function powiel(k: KontekstSchowka, zaznaczone: readonly Obiekt[]): void {
  const wynik = operacjaWklej(zaznaczone, obiektyTeraz(k));
  if (wynik && wykonajZbiorczo(k, wynik.op)) k.zaznaczWiele(wynik.ids);
}

/** Obrót o 90° (menu kontekstowe rzutu, E20-01c) — jedna operacja; obiekty bez położenia pomija. */
export function obroc(k: KontekstSchowka, id: string): void {
  const o = obiektyTeraz(k).find((x) => x.id === id);
  if (o && 'rot' in o) wykonajZbiorczo(k, { type: 'rotate', id, rot: (o.rot + 9000) % 36000 });
}

export function usun(k: KontekstSchowka, ids: readonly string[]): void {
  const op = operacjaUsunWiele(ids);
  if (op && wykonajZbiorczo(k, op)) k.wyczysc();
}

/** Dodanie z palety; `naKondygnacje` dopasowuje operację do aktywnej kondygnacji. */
export function zPalety(
  k: KontekstSchowka,
  typ: TypObiektu,
  srodek: Punkt,
  naKondygnacje: (op: Operacja, obiekty: readonly Obiekt[]) => Operacja,
): void {
  const obiekty = obiektyTeraz(k);
  const { op, id } = operacjaZPalety(obiekty, typ, srodek);
  if (k.magazyn.getState().wykonaj(naKondygnacje(op, obiekty))) k.zaznacz(id);
}
