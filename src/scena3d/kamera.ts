import type { Punkt } from '@/geometria/odcinki';
import type { Projekt } from '@/projekt/schemat';
import { GRUBOSC_DACHU, polacieDachu, wysokoscPolaci } from '@/projekt/dach';
import { jestBudynkiem, rzutObiektu, type Budynek } from '@/projekt/obiekty';
import { obwiedniaSceny, punktNaScene, srodekSceny, type ObwiedniaM } from './uklad';

/** Nachylenie kamery początkowej nad terenem. */
export const NACHYLENIE_START = 35;
/** Najmniejsza odległość kamery od celu, m. */
export const MIN_ODLEGLOSC = 5;
/** Kąt biegunowy graniczny OrbitControls (od pionu): kamera nie schodzi pod teren. */
export const MAKS_KAT_BIEGUNOWY = (85 * Math.PI) / 180;

export interface UstawienieKamery {
  pozycja: [number, number, number];
  cel: [number, number, number];
  minOdleglosc: number;
  maxOdleglosc: number;
}

/** Przekątna obwiedni w metrach (co najmniej 1 m, by degeneracje nie psuły kamery). */
export function przekatna(o: ObwiedniaM): number {
  return Math.max(1, Math.hypot(o.max[0] - o.min[0], o.max[1] - o.min[1]));
}

/**
 * Kamera początkowa: od strony południowej lokalnej (+z), ok. 35° nad terenem, odległość tak,
 * by obwiednia (kula opisana) zmieściła się w węższym z kątów widzenia.
 */
export function kameraPoczatkowa(
  obwiednia: ObwiedniaM,
  fovStopnie: number,
  proporcja: number,
): UstawienieKamery {
  const przek = przekatna(obwiednia);
  const promien = przek / 2;
  const polowaPionowa = (fovStopnie * Math.PI) / 360;
  const polowaPozioma = Math.atan(Math.tan(polowaPionowa) * Math.max(proporcja, 0.1));
  const odleglosc = (promien / Math.sin(Math.min(polowaPionowa, polowaPozioma))) * 1.1;
  const cx = (obwiednia.min[0] + obwiednia.max[0]) / 2;
  const cy = (obwiednia.min[1] + obwiednia.max[1]) / 2;
  const cel: [number, number, number] = [cx, 0, cy === 0 ? 0 : -cy];
  const nachylenie = (NACHYLENIE_START * Math.PI) / 180;
  return {
    pozycja: [cel[0], odleglosc * Math.sin(nachylenie), cel[2] + odleglosc * Math.cos(nachylenie)],
    cel,
    minOdleglosc: MIN_ODLEGLOSC,
    maxOdleglosc: Math.max(3 * przek, 1.5 * odleglosc),
  };
}

/** Wysokość oczu w kadrze od strony drogi, m. */
export const WYSOKOSC_OCZU_KADRU = 1.6;
/** O ile metrów za granicą (od strony drogi) stoi kamera, gdy w projekcie nie ma budynku. */
const ODSUNIECIE_OD_GRANICY = 2;
/** Największy kąt od pionu w kadrze od drogi, stopnie (poniżej granicy orbity 85°). */
const MAKS_NACHYLENIE_KADRU = 84;
/** Część połowy pola widzenia (w poziomie i w pionie), którą może zająć obwiednia domu: 10 % marginesu. */
export const MARGINES_KADRU = 0.9;
/** O ile metrów dalej niż granica działki od strony drogi wolno stanąć kamerze (droga, chodnik). */
export const ZAPAS_ZA_GRANICA_M = 30;
/** Krok przeszukiwania odległości kamery od domu, m. */
const KROK_ODLEGLOSCI = 0.25;

/** Punkt sceny (m). */
type Wektor = [number, number, number];

/** Wierzchołki obwiedni domów (obrys na ziemi i na wysokości całkowitej z dachem) w metrach sceny. */
function bryłaDomow(projekt: Pick<Projekt, 'site' | 'objects'>, srodek: Punkt): Wektor[] {
  const budynki = projekt.objects.filter(jestBudynkiem);
  const domy = budynki.filter((b) => b.type === 'house');
  const wybrane: Budynek[] = domy.length > 0 ? domy : budynki;
  return wybrane.flatMap((b) => {
    // Ściany: obrys na ziemi i pod okapem; dach: każdy wierzchołek połaci na jej wysokości (z pokryciem).
    const sciany = rzutObiektu(b).flatMap((p): Wektor[] => [
      punktNaScene(p, srodek, 0),
      punktNaScene(p, srodek, b.height),
    ]);
    const dach = polacieDachu(b).flatMap((polac) =>
      polac.naDzialce.map((p, i): Wektor => {
        const lokalny = polac.lokalnie[i] as Punkt;
        return punktNaScene(p, srodek, wysokoscPolaci(b, polac, lokalny) + GRUBOSC_DACHU);
      }),
    );
    return [...sciany, ...dach];
  });
}

/**
 * Czy wszystkie punkty mieszczą się w kadrze kamery stojącej w `poz` i patrzącej na `cel`:
 * |x|, |y| we współrzędnych ekranu (−1…1) nie większe niż `MARGINES_KADRU`. `tanPion` — tangens połowy
 * pionowego kąta widzenia, `proporcja` — szerokość/wysokość ekranu.
 */
export function czyMiesciSieWKadrze(
  punkty: readonly Wektor[],
  poz: Wektor,
  cel: Wektor,
  tanPion: number,
  proporcja: number,
): boolean {
  let fx = cel[0] - poz[0];
  let fy = cel[1] - poz[1];
  let fz = cel[2] - poz[2];
  const df = Math.hypot(fx, fy, fz);
  fx /= df;
  fy /= df;
  fz /= df;
  // right = f × (0,1,0) = (−fz, 0, fx), znormalizowany; up = right × f.
  const dr = Math.hypot(fz, fx) || 1;
  const rx = -fz / dr;
  const rz = fx / dr;
  const ux = -rz * fy;
  const uy = rz * fx - rx * fz;
  const uz = rx * fy;
  const tanPoziom = tanPion * proporcja;
  return punkty.every((q) => {
    const vx = q[0] - poz[0];
    const vy = q[1] - poz[1];
    const vz = q[2] - poz[2];
    const z = vx * fx + vy * fy + vz * fz;
    if (z <= 0.1) return false;
    const x = (vx * rx + vz * rz) / (z * tanPoziom);
    const y = (vx * ux + vy * uy + vz * uz) / (z * tanPion);
    return Math.abs(x) <= MARGINES_KADRU && Math.abs(y) <= MARGINES_KADRU;
  });
}

/**
 * Kadr z poziomu oczu (1,6 m) od strony drogi (E23-04b, E23-21; dla „Obejrzyj w 3D”).
 *
 * Z domem (obiektem `house`, a gdy go nie ma — innym budynkiem): kamera stoi na prostej przez środek
 * obwiedni domów, prostopadłej do boku drogi, po stronie drogi, i jest odsunięta tak, by cała bryła z dachem
 * mieściła się w polu widzenia z 10 % marginesem (z `fovStopnie` i `proporcja` ekranu — wąski telefon
 * pionowo odsuwa dalej) — najbliżej, jak się da, ale nie dalej niż granica działki od strony drogi +
 * `ZAPAS_ZA_GRANICA_M`. Cel leży na ziemi, nie dalej niż pozwala granica nachylenia orbity (84° od pionu;
 * wyżej `OrbitControls` podniósłby kamerę ponad oczy) — kamera patrzy lekko w dół, więc dom z dachem
 * zajmuje górną część kadru, a nad nim zostaje niebo.
 *
 * Bez budynku: 2 m za środkiem boku drogi, cel w stronę środka działki. Brak boku drogi → `null`.
 */
export function ustawKadrOdDrogi(
  projekt: Pick<Projekt, 'site' | 'objects'>,
  fovStopnie = 45,
  proporcja = 1,
): UstawienieKamery | null {
  const { boundary, road } = projekt.site;
  if (!road) return null;
  const srodek = srodekSceny(boundary);
  const p0 = boundary[road.edge];
  if (!p0) return null;
  // Indeks z modulo mieści się w tablicy (mamy co najmniej jeden bok).
  const p1 = boundary[(road.edge + 1) % boundary.length] as Punkt;
  const a = punktNaScene(p0, srodek);
  const b = punktNaScene(p1, srodek);
  const obw = obwiedniaSceny(boundary, srodek);
  const sx = (a[0] + b[0]) / 2;
  const sz = (a[2] + b[2]) / 2;
  // Środek działki w scenie: środek obwiedni (jak cel kamery początkowej).
  const cx = (obw.min[0] + obw.max[0]) / 2;
  const cz = -((obw.min[1] + obw.max[1]) / 2);
  let nx = -(b[2] - a[2]);
  let nz = b[0] - a[0];
  const dlugosc = Math.hypot(nx, nz);
  if (dlugosc === 0) return null;
  nx /= dlugosc;
  nz /= dlugosc;
  // Normalna ma wskazywać od działki (na zewnątrz, ku drodze).
  if (nx * (sx - cx) + nz * (sz - cz) < 0) {
    nx = -nx;
    nz = -nz;
  }
  const domyslna = kameraPoczatkowa(obw, fovStopnie, proporcja);
  const dolna = WYSOKOSC_OCZU_KADRU * Math.tan((MAKS_NACHYLENIE_KADRU * Math.PI) / 180);
  const bryla = bryłaDomow(projekt, srodek);

  // Środek obwiedni domów w planie (m) albo — bez budynku — kamera 2 m za środkiem boku drogi.
  let px: number;
  let pz: number;
  let celX: number;
  let celZ: number;
  if (bryla.length === 0) {
    px = sx + nx * ODSUNIECIE_OD_GRANICY;
    pz = sz + nz * ODSUNIECIE_OD_GRANICY;
    let kx = cx - px;
    let kz = cz - pz;
    // Kamera stoi ≥ 2 m na zewnątrz od środka boku, który nie leży dalej od krawędzi niż środek: odległość > 0.
    const poziomo = Math.hypot(kx, kz);
    kx /= poziomo;
    kz /= poziomo;
    const odlegloscCelu = Math.min(Math.max(poziomo, MIN_ODLEGLOSC), dolna);
    celX = px + kx * odlegloscCelu;
    celZ = pz + kz * odlegloscCelu;
  } else {
    const xs = bryla.map((q) => q[0]);
    const zs = bryla.map((q) => q[2]);
    const dx = (Math.min(...xs) + Math.max(...xs)) / 2;
    const dz = (Math.min(...zs) + Math.max(...zs)) / 2;
    // Odległość wzdłuż normalnej: najbliższy dom → przód bryły; granica działki od strony drogi → górny limit.
    const przod = Math.max(...bryla.map((q) => (q[0] - dx) * nx + (q[2] - dz) * nz));
    const doGranicy = (sx - dx) * nx + (sz - dz) * nz;
    const tMin = Math.max(przod + 1, MIN_ODLEGLOSC);
    const tMaks = Math.max(doGranicy + ZAPAS_ZA_GRANICA_M, tMin);
    const tanPion = Math.tan((fovStopnie * Math.PI) / 360);
    const kadrDla = (t: number) => {
      const poz: Wektor = [dx + nx * t, WYSOKOSC_OCZU_KADRU, dz + nz * t];
      const d = Math.min(t, dolna);
      const cel: Wektor = [poz[0] - nx * d, 0, poz[2] - nz * d];
      return { poz, cel };
    };
    let t = tMaks;
    for (let kandydat = tMin; kandydat <= tMaks; kandydat += KROK_ODLEGLOSCI) {
      const { poz, cel } = kadrDla(kandydat);
      if (czyMiesciSieWKadrze(bryla, poz, cel, tanPion, proporcja)) {
        t = kandydat;
        break;
      }
    }
    const { poz, cel } = kadrDla(t);
    [px, pz] = [poz[0], poz[2]];
    [celX, celZ] = [cel[0], cel[2]];
  }
  const odleglosc = Math.hypot(celX - px, WYSOKOSC_OCZU_KADRU, celZ - pz);
  return {
    pozycja: [px, WYSOKOSC_OCZU_KADRU, pz],
    cel: [celX, 0, celZ],
    minOdleglosc: MIN_ODLEGLOSC,
    maxOdleglosc: Math.max(domyslna.maxOdleglosc, 3 * odleglosc),
  };
}

/**
 * Ogon tłumienia orbity (E23-04c). `OrbitControls` z `enableDamping` gasi ruch w stałym ułamku
 * KAŻDEJ klatki, więc przy wolnym rysowaniu (telefon, render programowy: 3–4 kl./s) ogon trwa dziesiątki
 * sekund i blokuje główny wątek kolejnymi klatkami (stuknięcie po obrocie reaguje po kilku sekundach).
 * Gdy przesunięcie kamery w klatce spadnie poniżej tego ułamka odległości od celu, ogon domykamy
 * jednym skokiem (pozostałe ≈ 20× przesunięcie klatki, poniżej 0,2 % odległości — niewidoczne).
 */
export const PROG_OGONA_TLUMIENIA = 1e-4;

/** Czy ruch kamery w klatce (m) jest już tylko ogonem tłumienia, który wolno domknąć. */
export function czyOgonTlumienia(przesuniecieM: number, odlegloscOdCeluM: number): boolean {
  return (
    Number.isFinite(przesuniecieM) &&
    Number.isFinite(odlegloscOdCeluM) &&
    przesuniecieM > 0 &&
    odlegloscOdCeluM > 0 &&
    przesuniecieM < PROG_OGONA_TLUMIENIA * odlegloscOdCeluM
  );
}

/** Bazowy współczynnik tłumienia `OrbitControls` (`dampingFactor`) przy 60 kl./s. */
export const TLUMIENIE_BAZOWE = 0.05;

/**
 * Współczynnik tłumienia niezależny od tempa klatek: ten sam przebieg w czasie co 0,05 przy 60 kl./s.
 * `OrbitControls` stosuje `dampingFactor` do każdej klatki, więc bez tego przy 3 kl./s ogon po obrocie
 * trwa 20× dłużej. `dt` w sekundach; ograniczony do 0,25 s (po bezczynności klatka „na żądanie” ma
 * dużą różnicę czasu, a wtedy ruch palca ma być odwzorowany prawie wprost).
 */
export function wspolczynnikTlumienia(dt: number): number {
  if (!Number.isFinite(dt) || dt <= 0) return TLUMIENIE_BAZOWE;
  return 1 - Math.pow(1 - TLUMIENIE_BAZOWE, Math.min(dt, 0.25) * 60);
}
