import type { OpisUkladu, RodzajGarazu, RodzajUkladu } from '@/gotowce/katalog';
import type { WlasciwosciWarstwyGotowca } from '@/widok2d/WarstwaGotowca';
import { wartoscRekordu } from '@/wspolne/rekord';

/** Podgląd ustawienia przekazywany do rzutu 2D (`gotowiec` w `Rzut`): stan widoku, nie projekt. */
export type GotowiecRzutu = Omit<
  WlasciwosciWarstwyGotowca,
  'granica' | 'kondygnacja' | 'kamera' | 'rozmiar'
>;

/**
 * Logika listy „Gotowe układy” (E14-02d): filtry i etykiety. Czysta — bez Reacta; filtr działa na
 * opisach z `katalog.json`, więc nie wymaga wczytania plików układów.
 */

export const WSZYSTKIE = 'wszystkie';

export type FiltrRodzaju = RodzajUkladu | typeof WSZYSTKIE;
export type FiltrGarazu = RodzajGarazu | typeof WSZYSTKIE;
/** Najmniejsza liczba sypialni („0” — dowolna). */
export type FiltrSypialni = '0' | '1' | '2' | '3' | '4';
export type FiltrMetrazu = typeof WSZYSTKIE | 'do-100' | '100-150' | 'od-150';

export interface FiltrUkladow {
  rodzaj: FiltrRodzaju;
  sypialnie: FiltrSypialni;
  garaz: FiltrGarazu;
  metraz: FiltrMetrazu;
}

export const FILTR_POCZATKOWY: FiltrUkladow = {
  rodzaj: WSZYSTKIE,
  sypialnie: '0',
  garaz: WSZYSTKIE,
  metraz: WSZYSTKIE,
};

export const ETYKIETY_RODZAJU: Readonly<Record<RodzajUkladu, string>> = {
  parterowy: 'Parterowy',
  poddasze: 'Z poddaszem użytkowym',
  pietrowy: 'Piętrowy',
  blizniak: 'Bliźniak',
};

export const ETYKIETY_GARAZU: Readonly<Record<RodzajGarazu, string>> = {
  brak: 'Bez garażu',
  'w-bryle': 'Garaż w bryle',
  osobny: 'Garaż osobny',
};

export const ETYKIETY_METRAZU: Readonly<Record<Exclude<FiltrMetrazu, 'wszystkie'>, string>> = {
  'do-100': 'Do 100 m²',
  '100-150': '100–150 m²',
  'od-150': 'Powyżej 150 m²',
};

const MM2_W_M2 = 1_000_000;

/** Metraż w pełnych m² (orientacyjnie — zaokrąglenie tylko do wyświetlania). */
export const metrazM2 = (mm2: number): number => Math.round(mm2 / MM2_W_M2);

function wMetrazu(mm2: number, filtr: FiltrMetrazu): boolean {
  const m2 = mm2 / MM2_W_M2;
  switch (filtr) {
    case 'do-100':
      return m2 < 100;
    case '100-150':
      return m2 >= 100 && m2 < 150;
    case 'od-150':
      return m2 >= 150;
    default:
      return true;
  }
}

/** Układy spełniające wszystkie filtry (kolejność katalogu zachowana). */
export function filtrujUklady(uklady: readonly OpisUkladu[], f: FiltrUkladow): OpisUkladu[] {
  const minSypialni = Number(f.sypialnie);
  return uklady.filter(
    (u) =>
      (f.rodzaj === WSZYSTKIE || u.rodzaj === f.rodzaj) &&
      u.sypialnie >= minSypialni &&
      (f.garaz === WSZYSTKIE || u.garaz === f.garaz) &&
      wMetrazu(u.powierzchniaMm2, f.metraz),
  );
}

/** Krótki opis w karcie: rodzaj, sypialnie, metraż „orientacyjnie”, garaż. */
export function opisKarty(u: OpisUkladu): string {
  const sypialnie =
    u.sypialnie === 1
      ? '1 sypialnia'
      : u.sypialnie < 5
        ? `${u.sypialnie} sypialnie`
        : `${u.sypialnie} sypialni`;
  const czesci = [
    wartoscRekordu(ETYKIETY_RODZAJU, u.rodzaj) ?? u.rodzaj,
    sypialnie,
    `ok. ${metrazM2(u.powierzchniaMm2)} m² (orientacyjnie)`,
    wartoscRekordu(ETYKIETY_GARAZU, u.garaz) ?? u.garaz,
  ];
  return czesci.join(' · ');
}
