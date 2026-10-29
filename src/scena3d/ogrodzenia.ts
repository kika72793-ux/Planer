import type { Punkt } from '@/geometria/odcinki';
import type { ObiektTypu } from '@/projekt/obiekty';
import type { Mm } from '@/wspolne/jednostki';
import { KOLORY_LINIOWE } from './materialy';
import { pudelko, type BudowniczySiatki } from './siatka';

/** Wymiary elementów ogrodzenia (mm) — założenia modelu (ADR-022), nie przepisy. */
export const PRZEKROJ_SLUPKA: Mm = 80;
export const PRZEKROJ_SLUPKA_BRAMY: Mm = 120;
export const GRUBOSC_PRZESLA: Mm = 30;
/** Przęsło zaczyna się nad terenem na tej wysokości. */
export const PROSWIT_POD_PRZESLEM: Mm = 100;
export const MAKS_ROZSTAW_SLUPKOW: Mm = 2500;
/** Szczelina między skrzydłem bramy a słupkiem. */
export const SZCZELINA_BRAMY: Mm = 20;
export const GRUBOSC_SKRZYDLA: Mm = 40;

const TOLERANCJA_S = 0.5;

export interface SlupekOgrodzenia {
  srodek: Punkt;
  /** Bok przekroju (mm). */
  bok: Mm;
  /** Jednostkowy kierunek osi słupka: wzdłuż odcinka, w załamaniu — dwusieczna. */
  styczna: Punkt;
  /** Słupek bramy lub furtki. */
  brama: boolean;
}

export interface PrzesloOgrodzenia {
  od: Punkt;
  do: Punkt;
}

export interface SkrzydloBramy {
  od: Punkt;
  do: Punkt;
  rodzaj: 'gate' | 'wicket';
}

export interface ElementyOgrodzenia {
  slupki: SlupekOgrodzenia[];
  przesla: PrzesloOgrodzenia[];
  skrzydla: SkrzydloBramy[];
}

interface Wezel {
  s: number;
  bok: Mm;
  styczna: Punkt;
  brama: boolean;
}

const jednostkowy = (a: Punkt, b: Punkt): Punkt => {
  const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
  return [(b[0] - a[0]) / d, (b[1] - a[1]) / d];
};

/** Dwusieczna kierunków u1 i u2 (jednostkowa); przy zawróceniu — u2. */
function dwusieczna(u1: Punkt, u2: Punkt): Punkt {
  const x = u1[0] + u2[0];
  const y = u1[1] + u2[1];
  const d = Math.hypot(x, y);
  return d < 1e-9 ? u2 : [x / d, y / d];
}

/**
 * Elementy ogrodzenia w układzie działki (mm): słupki w każdym wierzchołku, na krawędziach
 * bram i co ≤ 2500 mm; przęsła między sąsiednimi słupkami (poza bramami); zamknięte
 * skrzydło w każdej przerwie bramy z szczeliną przy słupkach (dane nie mają stanu „otwarta”).
 */
export function elementyOgrodzenia(o: ObiektTypu<'fence'>): ElementyOgrodzenia {
  const pts = o.points as readonly Punkt[];
  const odcinki = pts.slice(1).map((q, i) => {
    const p = pts[i] as Punkt;
    return { p, q, u: jednostkowy(p, q), dlugosc: Math.hypot(q[0] - p[0], q[1] - p[1]) };
  });
  // Linia ma co najmniej dwa różne punkty (schemat), więc odcinków jest co najmniej jeden.
  const poczatki: number[] = [0];
  let razem = 0;
  for (const od of odcinki) {
    razem += od.dlugosc;
    poczatki.push(razem);
  }
  const pierwszy = pts[0] as Punkt;
  const ostatni = pts[pts.length - 1] as Punkt;
  const zamkniete = pts.length >= 3 && pierwszy[0] === ostatni[0] && pierwszy[1] === ostatni[1];

  /** Indeks odcinka zawierającego odległość s (na styku — wcześniejszy). */
  const odcinekNa = (s: number): number => {
    const i = poczatki.findIndex((pocz, j) => j > 0 && s <= pocz + TOLERANCJA_S);
    return Math.max(0, (i < 0 ? odcinki.length : i) - 1);
  };
  const polozenie = (s: number): Punkt => {
    const k = odcinekNa(s);
    const od = odcinki[k] as (typeof odcinki)[number];
    const t = Math.min(od.dlugosc, Math.max(0, s - (poczatki[k] as number)));
    return [od.p[0] + od.u[0] * t, od.p[1] + od.u[1] * t];
  };

  const wezly: Wezel[] = pts.map((_, i) => {
    const wczesniej = i > 0 ? odcinki[i - 1] : zamkniete ? odcinki[odcinki.length - 1] : undefined;
    const pozniej = i < odcinki.length ? odcinki[i] : zamkniete ? odcinki[0] : undefined;
    const styczna =
      wczesniej && pozniej
        ? dwusieczna(wczesniej.u, pozniej.u)
        : (pozniej ?? (wczesniej as (typeof odcinki)[number])).u;
    return { s: poczatki[i] as number, bok: PRZEKROJ_SLUPKA, styczna, brama: false };
  });
  for (const b of o.gates) {
    const odcinek = odcinki[odcinekNa(b.at + b.width / 2)] as (typeof odcinki)[number];
    for (const s of [b.at, b.at + b.width]) {
      wezly.push({
        s: Math.min(razem, Math.max(0, s)),
        bok: PRZEKROJ_SLUPKA_BRAMY,
        styczna: odcinek.u,
        brama: true,
      });
    }
  }
  wezly.sort((a, b) => a.s - b.s);
  const polaczone: Wezel[] = [];
  for (const w of wezly) {
    const ostatniWezel = polaczone[polaczone.length - 1];
    if (ostatniWezel && w.s - ostatniWezel.s < TOLERANCJA_S) {
      ostatniWezel.bok = Math.max(ostatniWezel.bok, w.bok);
      ostatniWezel.brama ||= w.brama;
      // Wierzchołek ma dwusieczną; sam brzeg bramy — kierunek odcinka.
      if (!w.brama) ostatniWezel.styczna = w.styczna;
    } else polaczone.push({ ...w });
  }

  const slupki: SlupekOgrodzenia[] = [];
  const przesla: PrzesloOgrodzenia[] = [];
  const skrzydla: SkrzydloBramy[] = [];
  const dodajSlupek = (s: number, bok: Mm, styczna: Punkt, brama: boolean) => {
    const srodek = polozenie(s);
    const inny = slupki.find(
      (k) => Math.hypot(k.srodek[0] - srodek[0], k.srodek[1] - srodek[1]) < 1,
    );
    if (inny) {
      // Ten sam punkt (koniec i początek linii zamkniętej): większy słupek, dwusieczna z wierzchołka.
      inny.bok = Math.max(inny.bok, bok);
      inny.brama ||= brama;
      return;
    }
    slupki.push({
      srodek,
      bok,
      styczna,
      brama,
    });
  };

  polaczone.forEach((w, i) => {
    dodajSlupek(w.s, w.bok, w.styczna, w.brama);
    const nastepny = polaczone[i + 1];
    if (!nastepny) return;
    const dlugosc = nastepny.s - w.s;
    const brama = o.gates.find(
      (b) =>
        Math.abs(b.at - w.s) < TOLERANCJA_S && Math.abs(b.at + b.width - nastepny.s) < TOLERANCJA_S,
    );
    if (brama) {
      const margines = PRZEKROJ_SLUPKA_BRAMY / 2 + SZCZELINA_BRAMY;
      if (dlugosc > 2 * margines) {
        skrzydla.push({
          od: polozenie(w.s + margines),
          do: polozenie(nastepny.s - margines),
          rodzaj: brama.kind,
        });
      }
      return;
    }
    const przeslo = Math.max(1, Math.ceil(dlugosc / MAKS_ROZSTAW_SLUPKOW - 1e-9));
    const styczna = (odcinki[odcinekNa(w.s + dlugosc / 2)] as (typeof odcinki)[number]).u;
    for (let m = 0; m < przeslo; m++) {
      const od = w.s + (dlugosc * m) / przeslo;
      const doS = w.s + (dlugosc * (m + 1)) / przeslo;
      if (m > 0) dodajSlupek(od, PRZEKROJ_SLUPKA, styczna, false);
      przesla.push({ od: polozenie(od), do: polozenie(doS) });
    }
  });

  return { slupki, przesla, skrzydla };
}

/** Czworokąt przekroju słupka (obrócony wg `styczna`); model i kolizje spaceru (ADR-024). */
export function rogiSlupka(s: SlupekOgrodzenia): Punkt[] {
  const pol = s.bok / 2;
  const [tx, ty] = s.styczna;
  return [
    [s.srodek[0] - tx * pol + ty * pol, s.srodek[1] - ty * pol - tx * pol],
    [s.srodek[0] + tx * pol + ty * pol, s.srodek[1] + ty * pol - tx * pol],
    [s.srodek[0] + tx * pol - ty * pol, s.srodek[1] + ty * pol + tx * pol],
    [s.srodek[0] - tx * pol - ty * pol, s.srodek[1] - ty * pol + tx * pol],
  ];
}

/** Czworokąt płyty o osi od → do i grubości `grubosc` (przeciwnie do ruchu wskazówek zegara). */
export function plyta(od: Punkt, doP: Punkt, grubosc: Mm): Punkt[] {
  const u = jednostkowy(od, doP);
  const nx = (-u[1] * grubosc) / 2;
  const ny = (u[0] * grubosc) / 2;
  return [
    [od[0] - nx, od[1] - ny],
    [doP[0] - nx, doP[1] - ny],
    [doP[0] + nx, doP[1] + ny],
    [od[0] + nx, od[1] + ny],
  ];
}

/** Ogrodzenie: słupki (`slupy`), przęsła (`przesla`) i zamknięte skrzydła bram (`bramy`). */
export function dodajOgrodzenie(bld: BudowniczySiatki, o: ObiektTypu<'fence'>): void {
  const { slupki, przesla, skrzydla } = elementyOgrodzenia(o);
  const dol = Math.min(PROSWIT_POD_PRZESLEM, o.height / 2);
  for (const s of slupki) {
    pudelko(bld, 'slupy', KOLORY_LINIOWE.drewno, rogiSlupka(s), 0, o.height, { gora: true });
  }
  for (const p of przesla) {
    pudelko(
      bld,
      'przesla',
      KOLORY_LINIOWE.przeslo,
      plyta(p.od, p.do, GRUBOSC_PRZESLA),
      dol,
      o.height,
      {
        boki: [0, 2],
        gora: true,
      },
    );
  }
  for (const k of skrzydla) {
    pudelko(
      bld,
      'bramy',
      KOLORY_LINIOWE.brama,
      plyta(k.od, k.do, GRUBOSC_SKRZYDLA),
      dol,
      o.height,
      {
        gora: true,
      },
    );
  }
}
