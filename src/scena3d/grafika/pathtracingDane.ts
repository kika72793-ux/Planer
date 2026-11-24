import type { PamiecFotorealizmu } from '@/scena3d/fotorealizm';

/**
 * Komunikaty między wątkiem głównym a workerem śledzenia ścieżek (E9-07): same dane (tablice typowane,
 * liczby), bez obiektów Three.js — worker składa z nich scenę sam. Czysty plik typów.
 */

type Trojka = [number, number, number];

/** Trójkąty jednego rodzaju powierzchni (indeks z `RODZAJE`): bez indeksów, w układzie sceny (metry). */
export interface DaneRodzaju {
  rodzaj: number;
  pozycje: Float32Array;
  normalne: Float32Array;
  /** RGBA (kolor wierzchołka × kolor materiału × kolor instancji, liniowo). */
  kolory: Float32Array;
}

export interface DaneSceny {
  rodzaje: DaneRodzaju[];
  trojkaty: number;
  slonce: { kolor: Trojka; natezenie: number; pozycja: Trojka; cel: Trojka };
  /** Niebo: kolory (liniowe RGB) zenitu i gruntu z półkuli sceny, natężenie półkuli i oświetlenia obrazem. */
  niebo: { zenit: Trojka; grunt: Trojka; hemisfera: number; srodowisko: number };
}

export interface PolecenieStart {
  typ: 'start';
  dane: DaneSceny;
  kamera: { macierzSwiata: number[]; fov: number; aspect: number; blisko: number; daleko: number };
  szerokosc: number;
  wysokosc: number;
  cel: number;
  toneMapping: number;
  ekspozycja: number;
}

export type DoWorkera = PolecenieStart | { typ: 'zapisz' };

export type ZWorkera =
  | {
      typ: 'postep';
      faza: 'przygotowanie' | 'probkowanie' | 'zapis';
      probki: number;
      pamiec: PamiecFotorealizmu | null;
    }
  /** Przygotowanie skończone (BVH zbudowane); próbkowanie ruszyło. */
  | { typ: 'gotowa' }
  | { typ: 'podglad'; bitmapa: ImageBitmap }
  | { typ: 'cel' }
  | { typ: 'png'; blob: Blob }
  /** Koniec: zasoby zwolnione w workerze. */
  | { typ: 'po'; pamiec: PamiecFotorealizmu; zwolniony: boolean }
  | { typ: 'blad'; komunikat: string };
