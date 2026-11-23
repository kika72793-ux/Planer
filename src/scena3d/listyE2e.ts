import { proceduraDomu } from '@/budowa/harmonogram';
import { wczytajIndeksList, wczytajWszystkieListy, type ZrodlaList } from '@/budowa/listy';
import { punktyEtapu, type WidokList } from '@/budowa/postepList';
import type { Proces } from '@/budowa/proces';
import type { Projekt } from '@/projekt/schemat';

/**
 * Tylko build e2e (E22-08b): widok list do trybu „wg list” haka `ustawDzienBudowy`. W aplikacji widok
 * budowy liczy interfejs (`src/app`) i podaje go scenie propem `widokBudowy`; scena sama nie czyta list.
 * Źródła list jak w `src/app/daneList.ts` (osobne kawałki, nic nie wchodzi do startu).
 */
const ZRODLA_PO_ID: ZrodlaList = {
  finanse: () => import('@dane/budowa/listy/finanse.json'),
  'dzialka-formalnosci': () => import('@dane/budowa/listy/dzialka-formalnosci.json'),
  projekt: () => import('@dane/budowa/listy/projekt.json'),
  'pozwolenie-zgloszenie': () => import('@dane/budowa/listy/pozwolenie-zgloszenie.json'),
  przylacza: () => import('@dane/budowa/listy/przylacza.json'),
  'stan-zero': () => import('@dane/budowa/listy/stan-zero.json'),
  'stan-surowy-otwarty': () => import('@dane/budowa/listy/stan-surowy-otwarty.json'),
  dach: () => import('@dane/budowa/listy/dach.json'),
  'stan-surowy-zamkniety': () => import('@dane/budowa/listy/stan-surowy-zamkniety.json'),
  instalacje: () => import('@dane/budowa/listy/instalacje.json'),
  'tynki-wylewki': () => import('@dane/budowa/listy/tynki-wylewki.json'),
  elewacja: () => import('@dane/budowa/listy/elewacja.json'),
  wykonczenie: () => import('@dane/budowa/listy/wykonczenie.json'),
  zagospodarowanie: () => import('@dane/budowa/listy/zagospodarowanie.json'),
  odbior: () => import('@dane/budowa/listy/odbior.json'),
  'przeprowadzka-meble': () => import('@dane/budowa/listy/przeprowadzka-meble.json'),
  'po-budowie': () => import('@dane/budowa/listy/po-budowie.json'),
};

export async function widokListE2e(projekt: Projekt, proces: Proces): Promise<WidokList> {
  const indeks = await wczytajIndeksList(() => import('@dane/budowa/listy/indeks.json'));
  if (!indeks.ok) throw new Error(indeks.blad.join('; '));
  const listy = await wczytajWszystkieListy(indeks.wartosc, ZRODLA_PO_ID);
  if (!listy.ok) throw new Error(listy.blad.join('; '));
  return punktyEtapu(listy.wartosc, projekt, proceduraDomu(projekt), proces);
}
