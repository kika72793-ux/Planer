import type {
  BufferAttribute,
  BufferGeometry,
  DirectionalLight,
  HemisphereLight,
  InstancedMesh,
  Material,
  Mesh,
  Object3D,
  PerspectiveCamera,
  Scene,
} from 'three';
import { Color, Matrix3, Matrix4, Vector3 } from 'three';
import {
  PO_BEZ_ZASOBOW,
  polacz,
  trojkatyWgRodzaju,
  zbierzTrojkaty,
  type InfoFotorealizmu,
  type PamiecFotorealizmu,
} from '@/scena3d/fotorealizm';
import PathtracingWorker from './pathtracing.worker?worker';
import { kadrZdjecia } from '@/scena3d/prezentacja';
import type {
  DaneRodzaju,
  DaneSceny,
  DoWorkera,
  PolecenieStart,
  ZWorkera,
} from './pathtracingDane';

/**
 * Zdjęcie fotorealistyczne (E9-07, część 1–3), strona wątku głównego: kopia sceny jako dane i sterowanie
 * workerem `pathtracing.worker.ts` (śledzenie ścieżek `three-gpu-pathtracer` na WebGL2 w `OffscreenCanvas`).
 * Osobny kawałek JS — ani start, ani `Scena3D` go nie zawierają; doczytuje się po „Rozpocznij”.
 *
 * Główny renderer sceny to `WebGPURenderer`, a śledzenie ścieżek działa na `WebGLRenderer`, więc na czas
 * zdjęcia powstaje OSOBNY, tymczasowy renderer — w workerze, bo kompilacja ogromnego shadera blokuje wątek
 * (na renderowaniu programowym ponad minutę, bez `KHR_parallel_shader_compile`), a „Anuluj” ma działać zawsze.
 * Scena jest kopiowana:
 *  - modele i teren: trójkąty (po zastosowaniu macierzy świata, także każda instancja `InstancedMesh`)
 *    dzielone na rodzaje powierzchni (atrybut `powierzchnia`, `RODZAJE`) — worker robi z nich jeden
 *    `MeshPhysicalMaterial` na rodzaj (szorstkość i metaliczność z tabeli, szyba przezroczysta), kolor z
 *    atrybutu `color`. Dane są przekazywane workerowi (przeniesienie buforów), nie współdzielone z rendererem sceny;
 *  - bez tekstur (wzory trójpłaszczyznowe E9-01 są węzłami TSL, których `WebGLRenderer` nie wykona): kolor
 *    i szorstkość, bez emisji nocnej; linie, podkłady i cienie rastrowe pomijane;
 *  - słońce (kierunek, kolor, natężenie) i światło półkuli sceny; niebo to gradient jako tło
 *    i oświetlenie obrazem, bez tarczy słońca.
 */

/** Najwięcej trójkątów w kopii sceny (zabezpieczenie pamięci i czasu budowy BVH). */
export const MAKS_TROJKATOW = 4_000_000;
/** Najdłuższy bok podglądu (px). */
const BOK_PODGLADU = 640;

const W_BIELI = '#ffffff';

export type { DaneRodzaju, DaneSceny };

export interface WejscieFotorealizmu {
  /** Scena główna (R3F): nie jest zmieniana. */
  scena: Object3D;
  kamera: PerspectiveCamera;
  szerokosc: number;
  wysokosc: number;
  /** Docelowa liczba próbek na piksel. */
  cel: number;
  toneMapping: number;
  ekspozycja: number;
  /** Płótno podglądu w panelu (opcjonalne). */
  podglad: HTMLCanvasElement | null;
  /** Wołane przy każdej zmianie fazy, liczby próbek i pamięci; nie częściej niż co klatkę. */
  naPostep: (info: InfoFotorealizmu) => void;
}

export interface SesjaFotorealizmu {
  /** Kończy próbkowanie, zwraca PNG i zwalnia wszystko. Odrzuca, gdy nie ma jeszcze żadnej próbki. */
  zatrzymajIZapisz(): Promise<Blob>;
  /** Przerywa i zwalnia wszystko (wolno wołać wielokrotnie). */
  anuluj(): void;
  /**
   * Rozwiązuje się, gdy scena jest gotowa i ruszyło próbkowanie; odrzuca się przy błędzie albo anulowaniu
   * (po zwolnieniu wszystkiego). Sesja jest używalna od razu: `anuluj` działa w każdej fazie.
   */
  gotowa: Promise<void>;
  /** Rozwiązuje się, gdy osiągnięto docelową liczbę próbek (pętla stoi, obraz czeka na zapis). */
  osiagnietoCel: Promise<void>;
}

// ---------------------------------------------------------------------------------------------
// Kopia sceny

interface Zbieracz {
  pozycje: Float32Array[];
  normalne: Float32Array[];
  kolory: Float32Array[];
}

const wektor = new Vector3();

function wartosci(atrybut: BufferAttribute | undefined, rozmiar: number): Float32Array | null {
  if (!atrybut) return null;
  const n = atrybut.count;
  if (
    !(atrybut as unknown as { isInterleavedBufferAttribute?: boolean }).isInterleavedBufferAttribute
  ) {
    const tablica = atrybut.array;
    if (tablica instanceof Float32Array && atrybut.itemSize === rozmiar) return tablica;
  }
  const wynik = new Float32Array(n * rozmiar);
  for (let i = 0; i < n; i++) {
    wynik[i * rozmiar] = atrybut.getX(i);
    if (rozmiar > 1) wynik[i * rozmiar + 1] = atrybut.getY(i);
    if (rozmiar > 2) wynik[i * rozmiar + 2] = atrybut.getZ(i);
  }
  return wynik;
}

/** Atrybut `color` (3 lub 4 liczby) → RGBA; brak → biel; mnożone przez kolor materiału i kolor instancji. */
function koloryRgba(
  g: BufferGeometry,
  n: number,
  material: Material,
): { rgba: Float32Array; baza: Color } {
  const rgba = new Float32Array(n * 4).fill(1);
  const atrybut = g.getAttribute('color') as BufferAttribute | undefined;
  if (atrybut) {
    for (let i = 0; i < n; i++) {
      rgba[4 * i] = atrybut.getX(i);
      rgba[4 * i + 1] = atrybut.getY(i);
      rgba[4 * i + 2] = atrybut.getZ(i);
    }
  }
  const kolor = (material as { color?: Color }).color;
  return { rgba, baza: kolor instanceof Color ? kolor : new Color(1, 1, 1) };
}

function czyStandardowy(m: Material): boolean {
  const x = m as unknown as Record<string, unknown>;
  return x['isMeshStandardMaterial'] === true || x['isMeshStandardNodeMaterial'] === true;
}

/** Dodaje trójkąty jednego `Mesh` (każdą instancję osobno) do zbieraczy rodzajów. */
function dodajSiatke(
  mesh: Mesh,
  material: Material,
  zbieracze: Map<number, Zbieracz>,
  licznik: { trojkaty: number },
): void {
  const zrodlo = mesh.geometry;
  if (
    !zrodlo.getAttribute('position') ||
    (zrodlo as { isInstancedBufferGeometry?: boolean }).isInstancedBufferGeometry
  )
    return;
  const g = zrodlo.index ? zrodlo.toNonIndexed() : zrodlo;
  const n = g.getAttribute('position').count;
  const trojkaty = Math.floor(n / 3);
  const instancje = (mesh as InstancedMesh).isInstancedMesh ? (mesh as InstancedMesh).count : 1;
  if (trojkaty === 0 || instancje === 0) return;
  if (licznik.trojkaty + trojkaty * instancje > MAKS_TROJKATOW) {
    console.warn('Fotorealizm: pominięto siatkę — za dużo trójkątów');
    return;
  }

  const pozycje = wartosci(g.getAttribute('position') as BufferAttribute, 3);
  if (!pozycje) return;
  let normalne = wartosci(g.getAttribute('normal') as BufferAttribute | undefined, 3);
  if (!normalne) {
    const kopia = g === zrodlo ? zrodlo.clone() : g;
    kopia.computeVertexNormals();
    normalne = wartosci(kopia.getAttribute('normal') as BufferAttribute, 3);
  }
  if (!normalne) return;
  const rodzaje = wartosci(g.getAttribute('powierzchnia') as BufferAttribute | undefined, 1);
  const { rgba, baza } = koloryRgba(g, n, material);
  const wgRodzaju = trojkatyWgRodzaju(rodzaje, trojkaty);

  const macierz = new Matrix4();
  const normalna = new Matrix3();
  const instancja = new Matrix4();
  const instancjaKolor = new Color();
  const zInstanc = (mesh as InstancedMesh).isInstancedMesh ? (mesh as InstancedMesh) : null;
  for (let k = 0; k < instancje; k++) {
    macierz.copy(mesh.matrixWorld);
    if (zInstanc) {
      zInstanc.getMatrixAt(k, instancja);
      macierz.multiply(instancja);
      if (zInstanc.instanceColor) zInstanc.getColorAt(k, instancjaKolor);
      else instancjaKolor.setRGB(1, 1, 1);
    } else instancjaKolor.setRGB(1, 1, 1);
    normalna.getNormalMatrix(macierz);

    for (const [rodzaj, lista] of wgRodzaju) {
      const poz = zbierzTrojkaty(pozycje, 3, lista);
      const nor = zbierzTrojkaty(normalne, 3, lista);
      const kol = zbierzTrojkaty(rgba, 4, lista);
      for (let i = 0; i < poz.length; i += 3) {
        wektor.set(poz[i] ?? 0, poz[i + 1] ?? 0, poz[i + 2] ?? 0).applyMatrix4(macierz);
        poz[i] = wektor.x;
        poz[i + 1] = wektor.y;
        poz[i + 2] = wektor.z;
        wektor
          .set(nor[i] ?? 0, nor[i + 1] ?? 0, nor[i + 2] ?? 0)
          .applyMatrix3(normalna)
          .normalize();
        nor[i] = wektor.x;
        nor[i + 1] = wektor.y;
        nor[i + 2] = wektor.z;
      }
      for (let i = 0; i < kol.length; i += 4) {
        kol[i] = (kol[i] ?? 1) * baza.r * instancjaKolor.r;
        kol[i + 1] = (kol[i + 1] ?? 1) * baza.g * instancjaKolor.g;
        kol[i + 2] = (kol[i + 2] ?? 1) * baza.b * instancjaKolor.b;
      }
      let z = zbieracze.get(rodzaj);
      if (!z) {
        z = { pozycje: [], normalne: [], kolory: [] };
        zbieracze.set(rodzaj, z);
      }
      z.pozycje.push(poz);
      z.normalne.push(nor);
      z.kolory.push(kol);
    }
    licznik.trojkaty += trojkaty;
  }
  if (g !== zrodlo) g.dispose();
}

/** Domyślne niebo, gdy scena nie ma światła półkuli. */
const NIEBO_DOMYSLNE = { zenit: '#dbeafe', grunt: '#6b7280', hemisfera: 0.5, srodowisko: 0.2 };

const trojka = (c: Color): [number, number, number] => [c.r, c.g, c.b];

/**
 * Dane sceny dla śledzenia ścieżek (patrz opis modułu); scenę z nich składa worker. `srodowisko` —
 * `scene.environmentIntensity` głównej sceny (oświetlenie obrazem z nieba, E9-02).
 */
export function daneSceny(zrodlo: Object3D, srodowisko: number): DaneSceny {
  zrodlo.updateWorldMatrix(true, true);
  const zbieracze = new Map<number, Zbieracz>();
  const licznik = { trojkaty: 0 };
  let slonce: DirectionalLight | null = null;
  let polkula: HemisphereLight | null = null;
  zrodlo.traverseVisible((o) => {
    if ((o as DirectionalLight).isDirectionalLight && !slonce) slonce = o as DirectionalLight;
    if ((o as HemisphereLight).isHemisphereLight && !polkula) polkula = o as HemisphereLight;
    const mesh = o as Mesh;
    if (!mesh.isMesh) return;
    const material = Array.isArray(mesh.material) ? undefined : mesh.material;
    if (!material || !czyStandardowy(material)) return;
    dodajSiatke(mesh, material, zbieracze, licznik);
  });

  const rodzaje: DaneRodzaju[] = [];
  for (const [rodzaj, z] of zbieracze) {
    rodzaje.push({
      rodzaj,
      pozycje: polacz(z.pozycje),
      normalne: polacz(z.normalne),
      kolory: polacz(z.kolory),
    });
  }

  const s = slonce as DirectionalLight | null;
  const pozycja = new Vector3(30, 40, 30);
  const cel = new Vector3();
  const kolor = new Color('#ffffff');
  let natezenie = 2.2;
  if (s) {
    kolor.copy(s.color);
    natezenie = s.intensity;
    s.getWorldPosition(pozycja);
    s.target.getWorldPosition(cel);
  }
  const p = polkula as HemisphereLight | null;
  const niebo = p
    ? { zenit: p.color, grunt: p.groundColor, hemisfera: p.intensity, srodowisko }
    : {
        zenit: new Color(NIEBO_DOMYSLNE.zenit),
        grunt: new Color(NIEBO_DOMYSLNE.grunt),
        hemisfera: NIEBO_DOMYSLNE.hemisfera,
        srodowisko: NIEBO_DOMYSLNE.srodowisko,
      };
  return {
    rodzaje,
    trojkaty: licznik.trojkaty,
    slonce: {
      kolor: trojka(kolor),
      natezenie,
      pozycja: [pozycja.x, pozycja.y, pozycja.z],
      cel: [cel.x, cel.y, cel.z],
    },
    niebo: {
      zenit: trojka(niebo.zenit),
      grunt: trojka(niebo.grunt),
      hemisfera: niebo.hemisfera,
      srodowisko: niebo.srodowisko,
    },
  };
}

// ---------------------------------------------------------------------------------------------
// Sesja (wątek główny): kopia sceny i obsługa workera

/** Kamera kopii: proporcje zdjęcia, pole widzenia dobrane tak, by kadr z ekranu mieścił się w całości. */
function kameraFoto(
  kamera: PerspectiveCamera,
  szer: number,
  wys: number,
): PolecenieStart['kamera'] {
  const k = kamera.clone();
  k.aspect = szer / wys;
  k.fov = kadrZdjecia(kamera.fov, kamera.aspect, szer / wys);
  k.updateProjectionMatrix();
  k.updateMatrixWorld(true);
  return {
    macierzSwiata: k.matrixWorld.toArray(),
    fov: k.fov,
    aspect: k.aspect,
    blisko: k.near,
    daleko: k.far,
  };
}

/**
 * Rozpoczyna zdjęcie. Dane sceny powstają tutaj (jednorazowo, bez GPU), a cała reszta — tymczasowy
 * `WebGLRenderer` na `OffscreenCanvas`, BVH, kompilacja shadera (na renderowaniu programowym blokuje na
 * dziesiątki sekund) i próbki — w workerze (`pathtracing.worker.ts`). Główny wątek zostaje wolny, a „Anuluj”
 * w każdej fazie to `worker.terminate()`: natychmiast kończy też kompilację i zwalnia kontekst grafiki.
 */
export function rozpocznijFotorealizm(w: WejscieFotorealizmu): SesjaFotorealizmu {
  let faza: InfoFotorealizmu['faza'] = 'przygotowanie';
  let probki = 0;
  let pamiec: PamiecFotorealizmu | null = null;
  let po: InfoFotorealizmu['po'] = null;
  let zakonczona = false;
  let worker: Worker | null = null;
  let osiagnieto: () => void = () => undefined;
  const osiagnietoCel = new Promise<void>((ok) => (osiagnieto = ok));
  let gotowaOk: () => void = () => undefined;
  let gotowaBlad: (e: Error) => void = () => undefined;
  const gotowa = new Promise<void>((ok, blad) => {
    gotowaOk = ok;
    gotowaBlad = blad;
  });
  gotowa.catch(() => undefined);
  let pngOk: (b: Blob) => void = () => undefined;
  let pngBlad: (e: Error) => void = () => undefined;
  let czekaNaPng: Promise<Blob> | null = null;

  const info = (): InfoFotorealizmu => ({
    faza,
    probki,
    cel: w.cel,
    szerokosc: w.szerokosc,
    wysokosc: w.wysokosc,
    pamiec: zakonczona ? null : pamiec,
    po,
  });

  /** Kończy sesję: zatrzymuje worker (kompilacja, BVH i próbki giną od razu) i zgłasza wynik zwolnienia. */
  const zwolnij = (wynik: NonNullable<InfoFotorealizmu['po']> = PO_BEZ_ZASOBOW, blad?: Error) => {
    if (zakonczona) return;
    zakonczona = true;
    worker?.terminate();
    worker = null;
    po = wynik;
    faza = 'brak';
    const przerwanie = blad ?? new Error('Zdjęcie przerwano');
    gotowaBlad(przerwanie);
    pngBlad(przerwanie);
    w.naPostep(info());
  };

  const wyslij = (m: DoWorkera, przenies: Transferable[] = []) => worker?.postMessage(m, przenies);

  const narysujPodglad = (bitmapa: ImageBitmap) => {
    const p = w.podglad;
    const ctx = p?.getContext('2d');
    if (p && ctx) {
      const skala = Math.min(1, BOK_PODGLADU / Math.max(w.szerokosc, w.wysokosc));
      const szer = Math.max(1, Math.round(w.szerokosc * skala));
      const wys = Math.max(1, Math.round(w.wysokosc * skala));
      if (p.width !== szer || p.height !== wys) {
        p.width = szer;
        p.height = wys;
      }
      ctx.fillStyle = W_BIELI;
      ctx.fillRect(0, 0, szer, wys);
      ctx.drawImage(bitmapa, 0, 0, szer, wys);
    }
    bitmapa.close();
  };

  const naWiadomosc = (m: ZWorkera) => {
    if (zakonczona) {
      if (m.typ === 'podglad') m.bitmapa.close();
      return;
    }
    switch (m.typ) {
      case 'postep':
        faza = m.faza;
        probki = m.probki;
        pamiec = m.pamiec;
        w.naPostep(info());
        break;
      case 'gotowa':
        gotowaOk();
        break;
      case 'podglad':
        narysujPodglad(m.bitmapa);
        break;
      case 'cel':
        osiagnieto();
        break;
      case 'png':
        pngOk(m.blob);
        break;
      case 'po':
        zwolnij({ pamiec: m.pamiec, zwolniony: m.zwolniony });
        break;
      case 'blad':
        zwolnij(PO_BEZ_ZASOBOW, new Error(m.komunikat));
        break;
    }
  };

  w.naPostep(info());
  try {
    const dane = daneSceny(w.scena, (w.scena as Scene).environmentIntensity ?? 0.2);
    if (dane.trojkaty === 0) throw new Error('Scena jest pusta — nie ma czego fotografować');
    worker = new PathtracingWorker();
    worker.onmessage = (e: MessageEvent<ZWorkera>) => naWiadomosc(e.data);
    worker.onerror = (e) => zwolnij(PO_BEZ_ZASOBOW, new Error(e.message || 'Błąd workera zdjęcia'));
    const przenies = dane.rodzaje.flatMap((r) => [
      r.pozycje.buffer,
      r.normalne.buffer,
      r.kolory.buffer,
    ]);
    wyslij(
      {
        typ: 'start',
        dane,
        kamera: kameraFoto(w.kamera, w.szerokosc, w.wysokosc),
        szerokosc: w.szerokosc,
        wysokosc: w.wysokosc,
        cel: w.cel,
        toneMapping: w.toneMapping,
        ekspozycja: w.ekspozycja,
      },
      przenies,
    );
  } catch (blad) {
    zwolnij(PO_BEZ_ZASOBOW, blad instanceof Error ? blad : new Error(String(blad)));
  }

  return {
    gotowa,
    osiagnietoCel,
    anuluj: () => zwolnij(),
    zatrzymajIZapisz() {
      if (zakonczona) return Promise.reject(new Error('Zdjęcie zostało już zakończone'));
      if (faza !== 'probkowanie' || probki < 1) {
        return Promise.reject(new Error('Za wcześnie: jeszcze nie ma żadnej próbki'));
      }
      if (!czekaNaPng) {
        czekaNaPng = new Promise<Blob>((ok, blad) => {
          pngOk = ok;
          pngBlad = blad;
        });
        faza = 'zapis';
        w.naPostep(info());
        wyslij({ typ: 'zapisz' });
      }
      // Worker odsyła PNG, potem zwalnia zasoby i zgłasza `po` (wtedy sesja się kończy).
      return czekaNaPng;
    },
  };
}
