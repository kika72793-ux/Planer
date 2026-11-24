import type { Punkt } from '@/geometria/odcinki';
import { obwiednia } from '@/geometria/wielokat';
import { kondygnacjaMebla, noweIdMebla } from '@/projekt/meble';
import { obrysLokalny } from '@/projekt/obrys';
import type { Dom, Mebel, Operacja, Projekt } from '@/projekt/schemat';
import type { KategoriaMebla, PozycjaMebla } from '@/wnetrza/katalogMebli';
import type { FunkcjaPomieszczenia } from '@/wnetrza/funkcje';
import { pomieszczeniaKondygnacji } from '@/wnetrza/pomieszczenia';
import { przyciagnijMebel } from '@/wnetrza/przyciaganieMebli';
import { TOLERANCJA_PRZYCIAGANIA_MEBLA_MM } from '@/widok2d/meble2d';
import { punktWPokoju } from './pomieszczeniaPanel';

/**
 * Logika palety i panelu mebla (E15-02d, ADR-040) bez Reacta: wyłącznik, filtrowanie palety,
 * operacja wstawienia (środek aktywnego pokoju + przyciąganie) i powielenia.
 */

/** Wyłącznik bez wdrożenia: `false` — brak palety i panelu mebli (pliki z meblami nadal się wczytują). */
export const MEBLE_WLACZONE = true;

export const NAZWA_KATEGORII: Readonly<Record<KategoriaMebla, string>> = {
  kuchnia: 'Kuchnia',
  lazienka: 'Łazienka',
  sypialnia: 'Sypialnia',
  salon: 'Salon',
  jadalnia: 'Jadalnia',
  przedpokoj: 'Przedpokój',
  biuro: 'Biuro',
};

const bezDiakrytykow = (t: string) =>
  t.toLowerCase().replace(/ł/g, 'l').normalize('NFD').replace(/[̀-ͯ]/g, '');

/** Pozycje palety: bez wycofanych, wg kategorii, funkcji pokoju (gdy podana) i wyszukiwania w nazwie. */
export function filtrujPozycje(
  pozycje: readonly PozycjaMebla[],
  filtr: {
    kategoria: KategoriaMebla | null;
    funkcja: FunkcjaPomieszczenia | null;
    tekst: string;
  },
): PozycjaMebla[] {
  const fraza = bezDiakrytykow(filtr.tekst.trim());
  return pozycje.filter(
    (p) =>
      !p.wycofana &&
      (filtr.kategoria === null || p.kategoria === filtr.kategoria) &&
      (filtr.funkcja === null || p.pomieszczenia.includes(filtr.funkcja)) &&
      (fraza === '' || bezDiakrytykow(p.nazwa).includes(fraza)),
  );
}

/**
 * Środek miejsca wstawienia (układ lokalny domu): pokój o kluczu `kluczPokoju`, a gdy go brak —
 * największy pokój kondygnacji; bez pokoi — środek obwiedni obrysu domu.
 */
export function srodekWstawienia(
  projekt: Projekt,
  dom: Dom,
  floorId: string,
  kluczPokoju: string | null,
): Punkt {
  const { pomieszczenia } = pomieszczeniaKondygnacji(projekt, dom.id, floorId);
  const pokoj = pomieszczenia.find((p) => p.klucz === kluczPokoju) ?? pomieszczenia[0];
  if (pokoj) return punktWPokoju(pokoj.wielokat, pokoj.otwory);
  const { min, max } = obwiednia(obrysLokalny(dom));
  return [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2];
}

/** Operacja wstawienia pozycji katalogu: środek pokoju, potem przyciągnięcie do ścian i mebli. */
export function operacjaWstawMebel(
  projekt: Projekt,
  dom: Dom,
  floorId: string,
  poz: PozycjaMebla,
  kluczPokoju: string | null,
): { op: Operacja; mebel: Mebel } {
  const [cx, cy] = srodekWstawienia(projekt, dom, floorId, kluczPokoju);
  const [w, d, h] = poz.wymiary;
  const kandydat: Mebel = {
    id: noweIdMebla(dom),
    catalogId: poz.id,
    pos: [Math.round(cx - w / 2), Math.round(cy - d / 2)],
    rot: 0,
    size: [w, d, h],
  };
  const p = przyciagnijMebel(
    { projekt, domId: dom.id, floorId },
    kandydat,
    TOLERANCJA_PRZYCIAGANIA_MEBLA_MM,
  );
  const mebel: Mebel = { ...kandydat, pos: p.pos, rot: p.rot };
  return { op: { type: 'setFurniture', objectId: dom.id, floorId, furniture: mebel }, mebel };
}

/** Przesunięcie kopii względem oryginału (mm, układ lokalny domu). */
export const PRZESUNIECIE_KOPII_MM = 300;

/** Kopia mebla z nowym id, przesunięta o `PRZESUNIECIE_KOPII_MM`. */
export function operacjaPowielMebel(
  dom: Dom,
  floorId: string,
  mebel: Mebel,
): { op: Operacja; mebel: Mebel } {
  const kopia: Mebel = {
    ...mebel,
    id: noweIdMebla(dom),
    pos: [mebel.pos[0] + PRZESUNIECIE_KOPII_MM, mebel.pos[1] + PRZESUNIECIE_KOPII_MM],
  };
  return {
    op: { type: 'setFurniture', objectId: dom.id, floorId, furniture: kopia },
    mebel: kopia,
  };
}

/** Id kondygnacji domu `domId`, na której stoi mebel `mebelId` (zaznaczenie mebla z widoku 3D). */
export function kondygnacjaMeblaWProjekcie(
  projekt: Projekt,
  domId: string,
  mebelId: string,
): string | null {
  const dom = projekt.objects.find((o) => o.id === domId);
  return dom?.type === 'house' ? (kondygnacjaMebla(dom, mebelId)?.id ?? null) : null;
}
