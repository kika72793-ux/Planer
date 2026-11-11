import type { Punkt } from '@/geometria/odcinki';
import { najblizszePunktyOdcinkow } from '@/geometria/odcinki';
import { boki, prostokat } from '@/geometria/wielokat';
import { kondygnacjaSciany, parterKondygnacji } from '@/projekt/kondygnacje';
import { jestBudynkiem, maPolozenie, rzutObiektu } from '@/projekt/obiekty';
import { przeksztalcGrupe, type Przeksztalcenie } from '@/projekt/przeksztalcenia';
import type { Dom, Obiekt, Projekt } from '@/projekt/schemat';
import { ukladDomu } from '@/projekt/sciany';
import { geometriaSchodow } from '@/wnetrza/schody';
import { pomieszczeniaKondygnacji } from '@/wnetrza/pomieszczenia';
import type { OcenaUstawienia } from '@/gotowce/dopasowanie';
import type { RzutUkladu } from '@/gotowce/katalog';
import { PELNY_KAT, formatujM } from '@/wspolne/jednostki';
import { swiatNaEkran, type Kamera, type Rozmiar } from './kamera';
import { KROK_PRZESUNIECIA, KROK_PRZESUNIECIA_DOKLADNY } from './przeciaganie';

/**
 * Podgląd ustawienia gotowego układu w rzucie 2D (E14-02c, ADR-043): logika czysta duch-a.
 * Stan podglądu (odbicie, obrót, przesunięcie) należy do widoku — nie jest projektem i nie tworzy
 * operacji; wstawienie to operacja wysyłana przez interfejs (`operacjaWstawUklad`). Geometria
 * ducha to dokładnie `przeksztalcGrupe` (±0 mm), a odległości i kolizje podaje `ocenUstawienie`
 * — widok niczego nie liczy po swojemu. Moduł jest w kawałku leniwym (`WarstwaGotowca`).
 */

/** Stan podglądu: te trzy liczby tworzą `Przeksztalcenie` układu. */
export interface StanPodgladu {
  odbicie: boolean;
  /** Obrót przeciwnie do zegara, setne stopnia, w [0, 36000). */
  obrot: number;
  /** Przesunięcie po obrocie, mm. */
  przesuniecie: [number, number];
}

export const STAN_PODGLADU_POCZATKOWY: StanPodgladu = {
  odbicie: false,
  obrot: 0,
  przesuniecie: [0, 0],
};

/** Przyciąganie kąta uchwytu: 15°, z Shiftem 1° (setne stopnia). */
export const KROK_KATA_PODGLADU = 1500;
export const KROK_KATA_PODGLADU_DOKLADNY = 100;
/** Klawisz R obraca o 90°. */
export const OBROT_KLAWISZA_R = 9000;
/** Najmniejszy cel dotyku (px): uchwyt ma trafienie o średnicy ≥ 44 px niezależnie od skali. */
export const MIN_CEL_DOTYKU_PX = 44;
/** Odsunięcie uchwytu obrotu od obrysu ducha (px). */
export const ODSUNIECIE_UCHWYTU_PX = 32;

const katPelny = (k: number): number => (((Math.round(k) % PELNY_KAT) + PELNY_KAT) % PELNY_KAT) + 0;

export function przeksztalcenieStanu(stan: StanPodgladu): Przeksztalcenie {
  return { odbicie: stan.odbicie, obrot: stan.obrot, przesuniecie: stan.przesuniecie };
}

export function stanZPrzeksztalcenia(p: Przeksztalcenie): StanPodgladu {
  return { odbicie: p.odbicie, obrot: katPelny(p.obrot), przesuniecie: [...p.przesuniecie] };
}

/** Kąt przyciągnięty do 15° (Shift: 1°), znormalizowany do [0, 36000). */
export function przyciagnijKatPodgladu(surowy: number, dokladnie = false): number {
  const krok = dokladnie ? KROK_KATA_PODGLADU_DOKLADNY : KROK_KATA_PODGLADU;
  return katPelny(Math.round(surowy / krok) * krok);
}

/** R: obrót o 90° (cztery razy — stan początkowy). */
export function obrocOCwierc(stan: StanPodgladu): StanPodgladu {
  return { ...stan, obrot: katPelny(stan.obrot + OBROT_KLAWISZA_R) };
}

/** Odbicie układu (przycisk „Odbij” w interfejsie); dwa razy — stan początkowy. */
export function odbijPodglad(stan: StanPodgladu): StanPodgladu {
  return { ...stan, odbicie: !stan.odbicie };
}

/**
 * Obrót z uchwytu: uchwyt leży „nad” duchem (kierunek 90° + obrót), więc obrót = kąt wskaźnika
 * względem środka − 90°, przyciągnięty do 15° (Shift 1°).
 */
export function obrotZUchwytu(
  stan: StanPodgladu,
  srodek: Punkt,
  wskaznik: Punkt,
  dokladnie = false,
): StanPodgladu {
  const dx = wskaznik[0] - srodek[0];
  const dy = wskaznik[1] - srodek[1];
  if (dx === 0 && dy === 0) return stan;
  const kat = (Math.atan2(dy, dx) * (PELNY_KAT / 2)) / Math.PI;
  return { ...stan, obrot: przyciagnijKatPodgladu(kat - PELNY_KAT / 4, dokladnie) };
}

/** Przesunięcie ducha: położenie startowe + ruch wskaźnika, przyciągnięte do 5 cm (Shift 1 cm). */
export function przesunieciePodgladu(
  start: StanPodgladu,
  ruch: Punkt,
  dokladnie = false,
): StanPodgladu {
  const krok = dokladnie ? KROK_PRZESUNIECIA_DOKLADNY : KROK_PRZESUNIECIA;
  const przyciagnij = (v: number) => Math.round(v / krok) * krok + 0;
  return {
    ...start,
    przesuniecie: [
      przyciagnij(start.przesuniecie[0] + ruch[0]),
      przyciagnij(start.przesuniecie[1] + ruch[1]),
    ],
  };
}

/** Czy punkt ekranu (px) trafia w uchwyt: koło o promieniu ≥ 22 px (średnica ≥ 44 px). */
export function trafionoUchwyt(
  kamera: Kamera,
  rozmiar: Rozmiar,
  uchwyt: Punkt,
  ekran: Punkt,
): boolean {
  const [x, y] = swiatNaEkran(kamera, rozmiar, uchwyt);
  return Math.hypot(ekran[0] - x, ekran[1] - y) <= MIN_CEL_DOTYKU_PX / 2;
}

// ---------------------------------------------------------------------------------------------
// Geometria ducha
// ---------------------------------------------------------------------------------------------

export interface GeometriaDucha {
  /** Obiekty po przekształceniu — dokładnie wynik `przeksztalcGrupe`. */
  obiekty: Obiekt[];
  /** Obrysy budynków (wszystkich domów układu — para bliźniaków to dwa). */
  budynki: Punkt[][];
  sciany: Punkt[][];
  pokoje: { klucz: string; nazwa: string; wielokat: Punkt[] }[];
  /** Otwory w stropie nad schodami pokazywanej kondygnacji. */
  schody: Punkt[][];
  /** Środek obrotu (mm): środek obwiedni układu przed przekształceniem + przesunięcie. */
  srodek: Punkt;
  /** Odległość najdalszego wierzchołka budynku od środka (mm) — do ustawienia uchwytu. */
  promien: number;
}

const zaokr = (x: number): number => Math.round(x) + 0;

/** Środek obwiedni grupy (jak w `przeksztalcGrupe`: prostokąty budynków i punkty linii). */
function srodekGrupy(obiekty: readonly Obiekt[]): Punkt {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const o of obiekty) {
    const punkty = maPolozenie(o) ? prostokat(o.pos, [o.size[0], o.size[1]], o.rot) : o.points;
    for (const [x, y] of punkty) {
      minX = Math.min(minX, zaokr(x));
      maxX = Math.max(maxX, zaokr(x));
      minY = Math.min(minY, zaokr(y));
      maxY = Math.max(maxY, zaokr(y));
    }
  }
  return minX === Infinity ? [0, 0] : [(minX + maxX) / 2, (minY + maxY) / 2];
}

/**
 * Geometria ducha układu `uklad` po przekształceniu: obrysy, ściany działowe, pokoje i otwory
 * schodów. Pokazywana kondygnacja każdego domu to ta o id `kondygnacja`, a gdy dom jej nie ma
 * (albo `null`) — parter. Współrzędne w układzie działki, bez przesunięcia do (0, 0).
 */
export function geometriaDucha(
  uklad: Projekt,
  przeksztalcenie: Przeksztalcenie,
  kondygnacja: string | null = null,
): GeometriaDucha {
  const obiekty = przeksztalcGrupe(uklad.objects, przeksztalcenie);
  const projekt: Projekt = { ...uklad, objects: obiekty };
  const domy = obiekty.filter((o): o is Dom => o.type === 'house');
  const pokazane = new Map<string, string>();
  for (const d of domy) {
    const f = d.floors.find((x) => x.id === kondygnacja) ?? parterKondygnacji(d);
    if (f) pokazane.set(d.id, f.id);
  }
  const idKondygnacji = new Set(pokazane.values());
  const budynki = obiekty.filter(jestBudynkiem).map((o) => rzutObiektu(o).map((p): Punkt => p));
  const sciany = obiekty.flatMap((o) =>
    o.type === 'partition' && idKondygnacji.has(kondygnacjaSciany(o, obiekty) ?? '')
      ? [o.points.map((p): Punkt => p)]
      : [],
  );
  const pokoje: GeometriaDucha['pokoje'] = [];
  const schody: Punkt[][] = [];
  for (const dom of domy) {
    const floorId = pokazane.get(dom.id);
    const f = dom.floors.find((x) => x.id === floorId);
    if (floorId === undefined || !f) continue;
    const naDzialke = ukladDomu(dom).naDzialke;
    for (const p of pomieszczeniaKondygnacji(projekt, dom.id, floorId).pomieszczenia) {
      pokoje.push({
        klucz: `${dom.id}:${p.klucz}`,
        nazwa: p.nazwa,
        wielokat: p.wielokat.map(naDzialke),
      });
    }
    for (const s of f.stairs) {
      schody.push(geometriaSchodow(s, f.height + f.slab).otwor.map(naDzialke));
    }
  }
  const sr0 = srodekGrupy(uklad.objects);
  const srodek: Punkt = [
    sr0[0] + przeksztalcenie.przesuniecie[0],
    sr0[1] + przeksztalcenie.przesuniecie[1],
  ];
  const promien = Math.max(
    0,
    ...budynki.flatMap((b) => b.map((p) => Math.hypot(p[0] - srodek[0], p[1] - srodek[1]))),
  );
  return { obiekty, budynki, sciany, pokoje, schody, srodek, promien };
}

/**
 * Rzut układu ze wszystkimi domami (miniatura pary bliźniaków), współrzędne od (0, 0) — ten sam
 * kształt co `rzutUkladu`, ale z kondygnacją liczoną dla każdego domu (id albo parter).
 */
export function rzutWszystkichDomow(uklad: Projekt, kondygnacja: string | null = null): RzutUkladu {
  const g = geometriaDucha(uklad, { odbicie: false, obrot: 0, przesuniecie: [0, 0] }, kondygnacja);
  const wszystkie = g.budynki.flat();
  const minX = Math.min(...wszystkie.map((p) => p[0]));
  const minY = Math.min(...wszystkie.map((p) => p[1]));
  const maxX = Math.max(...wszystkie.map((p) => p[0]));
  const maxY = Math.max(...wszystkie.map((p) => p[1]));
  const bez = wszystkie.length === 0;
  const przesun = (p: Punkt): Punkt => [
    zaokr(p[0] - (bez ? 0 : minX)),
    zaokr(p[1] - (bez ? 0 : minY)),
  ];
  return {
    szerokoscMm: bez ? 0 : zaokr(maxX - minX),
    glebokoscMm: bez ? 0 : zaokr(maxY - minY),
    budynki: g.budynki.map((b) => b.map(przesun)),
    sciany: g.sciany.map((s) => s.map(przesun)),
    pokoje: g.pokoje.map((p) => ({ ...p, wielokat: p.wielokat.map(przesun) })),
    schody: g.schody.map((s) => s.map(przesun)),
  };
}

/** Położenie uchwytu obrotu (mm): nad duchem, w kierunku 90° + obrót, `px` pikseli za obrysem. */
export function polozenieUchwytu(g: GeometriaDucha, stan: StanPodgladu, kamera: Kamera): Punkt {
  const r = g.promien + ODSUNIECIE_UCHWYTU_PX / kamera.skala;
  const a = ((stan.obrot + PELNY_KAT / 4) * Math.PI) / (PELNY_KAT / 2);
  return [g.srodek[0] + r * Math.cos(a), g.srodek[1] + r * Math.sin(a)];
}

// ---------------------------------------------------------------------------------------------
// Ocena na rysunku: odległości i etykieta kolizji
// ---------------------------------------------------------------------------------------------

export interface OdlegloscDoBoku {
  bok: number;
  odlegloscMm: number;
  /** Odcinek wymiaru: od najbliższego punktu ducha do najbliższego punktu boku. */
  od: Punkt;
  do: Punkt;
  /** Napis (`formatujM`). */
  tekst: string;
}

/**
 * Odległości od boków granicy do narysowania: wartość i napis z oceny (`ocenUstawienie`), położenie
 * odcinka — najbliższa para punktów obrysów ducha i boku (`najblizszePunktyOdcinkow`).
 */
export function odleglosciDoBokow(
  ocena: OcenaUstawienia,
  budynki: readonly (readonly Punkt[])[],
  granica: readonly Punkt[],
): OdlegloscDoBoku[] {
  const najmniejsze = new Map<number, number>();
  for (const o of ocena.odleglosci) {
    const stara = najmniejsze.get(o.bok);
    if (stara === undefined || o.odlegloscMm < stara) najmniejsze.set(o.bok, o.odlegloscMm);
  }
  const bokiGranicy = boki([...granica]);
  const krawedzie = budynki.flatMap((b) => boki([...b]));
  const wynik: OdlegloscDoBoku[] = [];
  for (const [bok, odlegloscMm] of [...najmniejsze].sort((a, b) => a[0] - b[0])) {
    const odcinek = bokiGranicy[bok];
    if (!odcinek) continue;
    let najlepsza: [Punkt, Punkt] | null = null;
    let d = Infinity;
    for (const [a, b] of krawedzie) {
      const [p, q] = najblizszePunktyOdcinkow(a, b, odcinek[0], odcinek[1]);
      const dd = Math.hypot(p[0] - q[0], p[1] - q[1]);
      if (dd < d) {
        d = dd;
        najlepsza = [p, q];
      }
    }
    if (!najlepsza) continue;
    wynik.push({
      bok,
      odlegloscMm,
      od: najlepsza[0],
      do: najlepsza[1],
      tekst: formatujM(odlegloscMm),
    });
  }
  return wynik;
}

export interface EtykietaOceny {
  /** Czy duch ma być czerwony (kolizja albo wystaje poza działkę). */
  blad: boolean;
  /** Napisy obok koloru: nigdy sam kolor (WCAG 1.4.1). Puste, gdy ustawienie jest poprawne. */
  teksty: string[];
}

export function etykietaOceny(ocena: OcenaUstawienia | null): EtykietaOceny {
  if (ocena === null) return { blad: false, teksty: [] };
  const teksty: string[] = [];
  if (ocena.kolizje.length > 0) {
    teksty.push(
      ocena.kolizje.length === 1
        ? 'Kolizja z istniejącym obiektem'
        : `Kolizja z istniejącymi obiektami (${ocena.kolizje.length})`,
    );
  }
  if (!ocena.miesciSie) teksty.push('Poza granicą działki');
  return { blad: teksty.length > 0, teksty };
}
