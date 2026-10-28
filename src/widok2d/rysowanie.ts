import type { Punkt } from '@/geometria/odcinki';
import { czyProsty } from '@/geometria/wielokat';
import { parsujDlugosc, parsujKat, type Mm, type SetneStopnia } from '@/wspolne/jednostki';
import { porazka, sukces, type Wynik } from '@/wspolne/wynik';

/**
 * Ręczne rysowanie granicy (E1-07): narożniki klikane z przyciąganiem do siatki albo wpisywane
 * z klawiatury. Stan to lista punktów w całkowitych mm; zakończenie daje granicę do operacji
 * `setBoundary`.
 */

/** Krok przyciągania: 5 cm, z Shiftem 1 cm. */
export const KROK_PRZYCIAGANIA = 50;
export const KROK_PRZYCIAGANIA_DOKLADNY = 10;

export type Wpis =
  { typ: 'punkt'; punkt: Punkt } | { typ: 'bok'; dlugosc: Mm; kat: SetneStopnia | null };

/** Przyciąga punkt świata do siatki o kroku `krok` mm (wynik w całkowitych mm). */
export function przyciagnij(p: Punkt, krok: Mm): Punkt {
  const doSiatki = (v: number) => Math.round(v / krok) * krok + 0;
  return [doSiatki(p[0]), doSiatki(p[1])];
}

/**
 * Wpis z klawiatury:
 * - „x;y” — punkt bezwzględny (metry, jak w polach długości: „12,5;3” albo „1250 cm;300 cm”);
 * - „długość<kąt” — bok od ostatniego punktu w kierunku `kąt` (stopnie od osi x, przeciwnie
 *   do ruchu wskazówek zegara: 0 = w prawo, 90 = w górę);
 * - „długość” — bok skręcający o 90° w lewo względem poprzedniego (pierwszy bok — w prawo),
 *   więc cztery wpisy „15” dają kwadrat obiegany przeciwnie do zegara.
 */
export function parsujWpis(tekst: string): Wynik<Wpis> {
  const t = tekst.trim();
  if (t === '') return porazka('Wpisz punkt (x;y) albo długość boku (np. 15 albo 15<90)');
  if (t.includes(';')) {
    const [xs = '', ys = '', ...reszta] = t.split(';');
    if (reszta.length > 0) return porazka('Punkt to dwie współrzędne: x;y');
    const x = parsujDlugosc(xs);
    if (!x.ok) return x;
    const y = parsujDlugosc(ys);
    if (!y.ok) return y;
    return sukces({ typ: 'punkt', punkt: [x.wartosc, y.wartosc] });
  }
  const [ds = '', ks, ...reszta] = t.split('<');
  if (reszta.length > 0) return porazka('Bok to długość i najwyżej jeden kąt: 15<90');
  const dlugosc = parsujDlugosc(ds);
  if (!dlugosc.ok) return dlugosc;
  if (dlugosc.wartosc <= 0) return porazka('Długość boku musi być dodatnia');
  if (ks === undefined) return sukces({ typ: 'bok', dlugosc: dlugosc.wartosc, kat: null });
  const kat = parsujKat(ks);
  if (!kat.ok) return kat;
  return sukces({ typ: 'bok', dlugosc: dlugosc.wartosc, kat: kat.wartosc });
}

/** Kierunek (setne stopnia) od a do b; dla a = b — 0 (w prawo). */
export function kierunekOdcinka(a: Punkt, b: Punkt): SetneStopnia {
  if (a[0] === b[0] && a[1] === b[1]) return 0;
  return Math.round((Math.atan2(b[1] - a[1], b[0] - a[0]) * 18_000) / Math.PI);
}

/** Punkt w odległości `dlugosc` od `od` w kierunku `kat`; dla wielokrotności 90° dokładnie. */
export function punktWKierunku(od: Punkt, dlugosc: Mm, kat: SetneStopnia): Punkt {
  const k = ((kat % 36_000) + 36_000) % 36_000;
  const [cos, sin] =
    k === 0
      ? [1, 0]
      : k === 9000
        ? [0, 1]
        : k === 18_000
          ? [-1, 0]
          : k === 27_000
            ? [0, -1]
            : [Math.cos((k * Math.PI) / 18_000), Math.sin((k * Math.PI) / 18_000)];
  return [Math.round(od[0] + dlugosc * cos) + 0, Math.round(od[1] + dlugosc * sin) + 0];
}

/**
 * Kierunek boku wpisanego bez kąta: 90° w lewo od poprzedniego boku, a dla pierwszego — 0°
 * (w prawo). Nie zależy od kursora: przy wpisywaniu kursor jest poza rzutem (na telefonie
 * nie ma go wcale), więc kierunek „w stronę kursora” byłby przypadkowy.
 */
export function kierunekDomyslny(punkty: readonly Punkt[]): SetneStopnia {
  const a = punkty.at(-2);
  const b = punkty.at(-1);
  if (!a || !b) return 0;
  return (kierunekOdcinka(a, b) + 9000) % 36_000;
}

const czyTenSam = (a: Punkt | undefined, b: Punkt) => !!a && a[0] === b[0] && a[1] === b[1];

/**
 * Dodaje narożnik kliknięty na rzucie. Kliknięcie w miejsce ostatniego narożnika (np. podwójne
 * kliknięcie, przyciągnięte do tego samego punktu siatki) niczego nie dodaje.
 */
export function dodajKlik(punkty: readonly Punkt[], punkt: Punkt): Punkt[] {
  return czyTenSam(punkty.at(-1), punkt) ? [...punkty] : [...punkty, punkt];
}

/** Dodaje wpis do rysowanej granicy; pierwszy wpis musi być punktem. */
export function dodajWpis(punkty: readonly Punkt[], wpis: Wpis): Wynik<Punkt[]> {
  const ostatni = punkty.at(-1);
  if (wpis.typ === 'punkt') {
    if (czyTenSam(ostatni, wpis.punkt)) return porazka('To jest już ostatni narożnik');
    return sukces([...punkty, wpis.punkt]);
  }
  if (!ostatni) return porazka('Najpierw wskaż pierwszy narożnik (kliknij albo wpisz x;y)');
  const kat = wpis.kat ?? kierunekDomyslny(punkty);
  return sukces([...punkty, punktWKierunku(ostatni, wpis.dlugosc, kat)]);
}

/** Zamyka rysowanie: granica musi mieć co najmniej 3 narożniki i być wielokątem prostym. */
export function zakonczRysowanie(punkty: readonly Punkt[]): Wynik<[number, number][]> {
  // Ostatni punkt w miejscu pierwszego (zamknięcie kliknięciem w start) — pomijamy go.
  const [pierwszy] = punkty;
  const ostatni = punkty.at(-1);
  const bezPowtorzenia =
    pierwszy &&
    ostatni &&
    punkty.length > 1 &&
    pierwszy[0] === ostatni[0] &&
    pierwszy[1] === ostatni[1]
      ? punkty.slice(0, -1)
      : punkty;
  if (bezPowtorzenia.length < 3) return porazka('Granica musi mieć co najmniej 3 narożniki');
  if (!czyProsty(bezPowtorzenia)) {
    return porazka('Granica przecina się sama ze sobą albo ma zerowe pole');
  }
  return sukces(bezPowtorzenia.map(([x, y]) => [x, y]));
}
