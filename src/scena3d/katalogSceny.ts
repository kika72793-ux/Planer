import { wczytajKatalogMebli, type KatalogMebli } from '@/wnetrza/katalogMebli';

/**
 * Katalog mebli dla sceny (E15-01e, ADR-040): leniwy `import()` z kawałka sceny — katalog nie trafia do kawałka
 * startowego 2D. Jedno wczytanie na sesję; błąd (sieć, zły plik) nie jest zapamiętywany i daje `null`
 * (meble jako prostopadłościany `size`).
 */
let wczytywanie: Promise<KatalogMebli | null> | null = null;

export function wczytajKatalogSceny(): Promise<KatalogMebli | null> {
  wczytywanie ??= wczytajKatalogMebli(() => import('@dane/meble/katalog.json')).catch(() => {
    wczytywanie = null;
    return null;
  });
  return wczytywanie;
}
