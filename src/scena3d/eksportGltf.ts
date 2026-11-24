import type { Obiekt } from '@/projekt/schemat';

/**
 * Eksport 3D do pliku `.glb` (E9-06): Unreal Engine 5, Twinmotion, Blender.
 *
 * Wyłącznik bez wdrożenia: `EKSPORT_GLTF_WLACZONY` (`false` — w menu „Zdjęcie” nie ma opcji, moduł
 * eksportera `grafika/eksportGltf.ts` nie jest pobierany). Czysty plik: bez Three.js.
 */
export const EKSPORT_GLTF_WLACZONY = true;

/** Podpowiedź po wyborze opcji (jedno zdanie). */
export const PODPOWIEDZ_EKSPORTU = 'W Unreal: Import → plik .glb, skala 1.';

/** Nazwa pliku eksportu: `planer-dzialka-RRRR-MM-DD.glb` (czas lokalny). */
export function nazwaPlikuEksportu(czas: Date): string {
  const dwie = (n: number) => String(n).padStart(2, '0');
  const rok = String(czas.getFullYear()).padStart(4, '0');
  return `planer-dzialka-${rok}-${dwie(czas.getMonth() + 1)}-${dwie(czas.getDate())}.glb`;
}

/** Nazwa węzła części obiektu: `dom-1/sciany`. */
export const nazwaCzesciWezla = (idObiektu: string, czesc: string): string =>
  `${idObiektu}/${czesc}`;

/** Wymiary obiektu w mm do `extras` węzła (liczby całkowite z projektu, bez przeliczeń). */
export interface WymiaryEksportu {
  /** Rozmiar w rzucie (prostokątne: `size`; ogrodzenie i ściana działowa: obwiednia punktów). */
  szerokoscMm?: number;
  glebokoscMm?: number;
  wysokoscMm?: number;
  /** Długość łamanej (ogrodzenie, ściana działowa) w mm, zaokrąglona. */
  dlugoscMm?: number;
}

export interface ExtrasObiektu {
  typ: Obiekt['type'];
  wymiaryMm: WymiaryEksportu;
  /** Narożnik lokalny (0, 0) w układzie działki, mm. */
  polozenieMm?: [number, number];
  /** Obrót w setnych stopnia. */
  obrotSetne?: number;
}

/** `extras` węzła obiektu: typ i wymiary w mm (do identyfikacji w silniku). */
export function extrasObiektu(o: Obiekt): ExtrasObiektu {
  if ('points' in o) {
    const xs = o.points.map((p) => p[0]);
    const ys = o.points.map((p) => p[1]);
    let dlugosc = 0;
    for (let i = 1; i < o.points.length; i++) {
      const a = o.points[i - 1];
      const b = o.points[i];
      if (a && b) dlugosc += Math.hypot(b[0] - a[0], b[1] - a[1]);
    }
    const wymiary: WymiaryEksportu = {
      szerokoscMm: Math.max(...xs) - Math.min(...xs),
      glebokoscMm: Math.max(...ys) - Math.min(...ys),
      dlugoscMm: Math.round(dlugosc),
    };
    if ('height' in o) wymiary.wysokoscMm = o.height;
    return { typ: o.type, wymiaryMm: wymiary };
  }
  const wymiary: WymiaryEksportu = { szerokoscMm: o.size[0], glebokoscMm: o.size[1] };
  if ('height' in o) wymiary.wysokoscMm = o.height;
  if (o.type === 'terrace') wymiary.wysokoscMm = o.elevation;
  return { typ: o.type, wymiaryMm: wymiary, polozenieMm: [o.pos[0], o.pos[1]], obrotSetne: o.rot };
}
