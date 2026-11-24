import { pole } from '@/geometria/wielokat';
import type { Wielokat } from '@/geometria/wielokat';
import { odlegloscDoPokazania, odlegloscOdBoku } from '@/projekt/odleglosci';
import { maPolozenie, NAZWA_TYPU } from '@/projekt/obiekty';
import type { Obiekt } from '@/projekt/schemat';
import type { OcenaProjektu } from '@/reguly/ocena';
import { formatujM, formatujPole } from '@/wspolne/jednostki';

const liczba = (n: number, jedna: string, kilka: string, wiele: string): string => {
  const d = n % 10;
  const dd = n % 100;
  const forma = n === 1 ? jedna : d >= 2 && d <= 4 && (dd < 12 || dd > 14) ? kilka : wiele;
  return `${n} ${forma}`;
};

/**
 * Tekstowe streszczenie rzutu dla czytnika ekranu (E23-04a, WCAG 1.1.1): pole działki, liczba
 * obiektów, zaznaczony obiekt z wymiarami i najmniejszą odległością od granicy, liczba niezgodności.
 * Czysta funkcja; wywoływana tylko przy zmianie danych.
 */
export function streszczenieRzutu(
  granica: Wielokat,
  obiekty: readonly Obiekt[],
  zaznaczony: string | null,
  ocena: OcenaProjektu | null,
): string {
  const czesci = [
    `Działka o powierzchni ${formatujPole(pole(granica))}, ${liczba(granica.length, 'bok', 'boki', 'boków')}.`,
    `Na rzucie: ${liczba(obiekty.length, 'obiekt', 'obiekty', 'obiektów')}.`,
  ];
  const o = zaznaczony ? obiekty.find((x) => x.id === zaznaczony) : undefined;
  if (o) {
    let opis = `Zaznaczony: ${NAZWA_TYPU[o.type]}`;
    if (maPolozenie(o)) {
      opis += `, ${formatujM(o.size[0])} na ${formatujM(o.size[1])}`;
    }
    let min: number | null = null;
    for (let i = 0; i < granica.length; i++) {
      const w = odlegloscOdBoku(o, granica, i);
      if (w && (min === null || w.odleglosc < min)) min = w.odleglosc;
    }
    if (min !== null) {
      opis += `, najmniejsza odległość od granicy ${formatujM(odlegloscDoPokazania(min))}`;
    }
    czesci.push(`${opis}.`);
  } else {
    czesci.push('Nic nie jest zaznaczone.');
  }
  if (ocena) {
    const n = ocena.wyniki.filter((w) => w.status === 'nie-spelnia').length;
    czesci.push(n === 0 ? 'Brak niezgodności z przepisami.' : `Niezgodności z przepisami: ${n}.`);
  }
  return czesci.join(' ');
}
