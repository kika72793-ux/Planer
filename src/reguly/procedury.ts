import { pole } from '@/geometria/wielokat';
import { wysokoscCalkowita } from '@/projekt/dach';
import { KATEGORIA, maDach, maPolozenie, maWysokosc, poleRzutu } from '@/projekt/obiekty';
import { odlegloscOdBoku } from '@/projekt/odleglosci';
import type { Obiekt, ProceduraProjektu, Projekt } from '@/projekt/schemat';
import { TOLERANCJA_OBLICZEN } from '@/wspolne/jednostki';
import type { PodstawaPrawna } from './ocena';
import { PROCEDURY, type Procedura } from './rodzaje';
import type { Regula, Zestaw } from './schemat';
import {
  informacjaOZestawie,
  opisPodstawy,
  regulyNaDzien,
  type InformacjaOZestawie,
} from './zestaw';

/**
 * Kreator procedury (E4-09, ADR-033): dla każdego obiektu najłagodniejsza procedura, której
 * warunki (z danych reguł `procedura-obiektu`) obiekt spełnia. Bez pasującej reguły —
 * „nie ustalono — sprawdź z urzędem”. Żadnych progów ani treści przepisów w kodzie.
 */

/** Procedura w projekcie (klucze po angielsku) ↔ w danych reguł. */
export const PROCEDURA_Z_PROJEKTU: Readonly<Record<ProceduraProjektu, Procedura>> = {
  exempt: 'bez-formalnosci',
  notification: 'zgloszenie',
  permit: 'pozwolenie',
};
export const PROCEDURA_DO_PROJEKTU: Readonly<Record<Procedura, ProceduraProjektu>> = {
  'bez-formalnosci': 'exempt',
  zgloszenie: 'notification',
  pozwolenie: 'permit',
};

const surowosc = (p: Procedura) => PROCEDURY.indexOf(p);

/** Obiekty, dla których wybiera się procedurę — wszystko poza zielenią i wnętrzem (E8-01). */
export const wymagaProcedury = (o: Obiekt): boolean =>
  KATEGORIA[o.type] !== 'zielen' && KATEGORIA[o.type] !== 'wnetrze';

export type OstrzezenieProcedury = 'nie-ustalono' | 'brak-wyboru' | 'wybor-lagodniejszy';

export interface PropozycjaProcedury {
  obiektId: string;
  /** null — nie ustalono (brak pasującej reguły w zestawie). */
  proponowana: Procedura | null;
  regulaId: string | null;
  podstawa: PodstawaPrawna | null;
  /** Reguła nie została porównana z tekstem jednolitym. */
  wymagaSprawdzenia: boolean;
  wybrana: Procedura | null;
  ostrzezenia: OstrzezenieProcedury[];
  /** Wersja zestawu i „stan prawny na” — przy każdym wyniku. */
  zestaw: { id: string; wersja: string; stanPrawnyNa: string | null };
}

export interface LicznikObiektow {
  regulaId: string;
  typy: readonly string[];
  liczba: number;
  /** Dopuszczalna liczba: `liczba-na-powierzchnie` × ⌊pole działki / `powierzchnia-dzialki-na`⌋. */
  limit: number;
  spelnia: boolean;
}

export interface KreatorProcedury {
  zestaw: InformacjaOZestawie;
  dzien: string;
  liczbaRegul: number;
  obiekty: PropozycjaProcedury[];
  liczniki: LicznikObiektow[];
}

const lista = (r: Regula, nazwa: string): readonly string[] | undefined => {
  const v = r.warunki[nazwa];
  return Array.isArray(v) ? v : undefined;
};

function pasuje(r: Regula, o: Obiekt): boolean {
  const typy = lista(r, 'typy');
  const rodzaje = lista(r, 'rodzaje');
  return (
    (typy === undefined || typy.includes(o.type)) &&
    (rodzaje === undefined || ('kind' in o && rodzaje.includes(o.kind)))
  );
}

const progi = (r: Regula) => new Map(r.progi.map((p) => [p.nazwa, p.wartosc]));

/** Licznik obiektów reguły; null — reguła nie ma limitu liczby. */
function licznik(r: Regula, projekt: Projekt): LicznikObiektow | null {
  const p = progi(r);
  const naPowierzchnie = p.get('liczba-na-powierzchnie');
  const powierzchnia = p.get('powierzchnia-dzialki-na');
  if (naPowierzchnie === undefined || powierzchnia === undefined || powierzchnia === 0) {
    return null;
  }
  const liczba = projekt.objects.filter((o) => pasuje(r, o)).length;
  const limit =
    naPowierzchnie * Math.floor(pole(projekt.site.boundary) / powierzchnia + TOLERANCJA_OBLICZEN);
  return { regulaId: r.id, typy: lista(r, 'typy') ?? [], liczba, limit, spelnia: liczba <= limit };
}

/** Czy obiekt spełnia wszystkie progi reguły (brak miary — warunek niespełniony). */
function spelniaWarunki(r: Regula, o: Obiekt, projekt: Projekt): boolean {
  const p = progi(r);
  const maks = (wartosc: number | null, prog: number | undefined) =>
    prog === undefined || (wartosc !== null && wartosc <= prog + TOLERANCJA_OBLICZEN);
  const zabudowa = maPolozenie(o) ? poleRzutu(o) : null;
  const wysokosc = maDach(o) ? wysokoscCalkowita(o) : maWysokosc(o) ? o.height : null;
  // Założenie (ADR-033): rozpiętość = krótszy bok rzutu (obwiedni `size` — także dla obrysu
  // nieprostokątnego „L”; do potwierdzenia z tekstem jednolitym).
  const rozpietosc = maPolozenie(o) ? Math.min(...o.size) : null;
  if (!maks(zabudowa, p.get('powierzchnia-zabudowy-maks'))) return false;
  if (!maks(wysokosc, p.get('wysokosc-maks'))) return false;
  if (!maks(rozpietosc, p.get('rozpietosc-maks'))) return false;
  const odGranicy = p.get('odleglosc-od-granicy-min');
  if (odGranicy !== undefined) {
    const granica = projekt.site.boundary;
    const odleglosci = granica.flatMap((_, bok) => {
      const w = odlegloscOdBoku(o, granica, bok);
      return w ? [w.odleglosc] : [];
    });
    // Brak miary (żaden bok nie daje odległości) — warunek niespełniony (ADR-033).
    if (odleglosci.length === 0) return false;
    if (Math.min(...odleglosci) < odGranicy - TOLERANCJA_OBLICZEN) return false;
  }
  const l = licznik(r, projekt);
  return l === null || l.spelnia;
}

/** Propozycje procedur dla obiektów projektu według reguł obowiązujących w dniu `dzien`. */
export function proceduryObiektow(
  projekt: Projekt,
  zestaw: Zestaw,
  dzien: string,
): KreatorProcedury {
  const reguly = regulyNaDzien(zestaw, dzien).filter((r) => r.rodzaj === 'procedura-obiektu');
  const zestawWyniku = { id: zestaw.id, wersja: zestaw.wersja, stanPrawnyNa: zestaw.stanPrawnyNa };
  const obiekty = projekt.objects.filter(wymagaProcedury).map((o): PropozycjaProcedury => {
    let najlepsza: { regula: Regula; procedura: Procedura } | null = null;
    for (const r of reguly) {
      const procedura = r.warunki.procedura as Procedura;
      if (!pasuje(r, o) || !spelniaWarunki(r, o, projekt)) continue;
      if (!najlepsza || surowosc(procedura) < surowosc(najlepsza.procedura)) {
        najlepsza = { regula: r, procedura };
      }
    }
    const zapisana = projekt.procedures?.[o.id];
    const wybrana = zapisana === undefined ? null : PROCEDURA_Z_PROJEKTU[zapisana];
    const ostrzezenia: OstrzezenieProcedury[] = [];
    if (!najlepsza) ostrzezenia.push('nie-ustalono');
    if (wybrana === null) ostrzezenia.push('brak-wyboru');
    else if (najlepsza && surowosc(wybrana) < surowosc(najlepsza.procedura)) {
      ostrzezenia.push('wybor-lagodniejszy');
    }
    const r = najlepsza?.regula;
    return {
      obiektId: o.id,
      proponowana: najlepsza?.procedura ?? null,
      regulaId: r?.id ?? null,
      podstawa: r
        ? { opis: opisPodstawy(r), cytat: r.cytat, akt: r.akt, nazwaReguly: r.nazwa }
        : null,
      wymagaSprawdzenia: r?.weryfikacja.status === 'niezweryfikowana',
      wybrana,
      ostrzezenia,
      zestaw: zestawWyniku,
    };
  });
  const liczniki = reguly.flatMap((r) => {
    const l = licznik(r, projekt);
    return l ? [l] : [];
  });
  return {
    zestaw: informacjaOZestawie(zestaw),
    dzien,
    liczbaRegul: reguly.length,
    obiekty,
    liczniki,
  };
}
