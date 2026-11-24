import { BufferAttribute, BufferGeometry } from 'three';
import { MeshStandardNodeMaterial } from 'three/webgpu';
import { obwiedniaBryly, type SiatkaObiektu } from './siatka';
import { zastosujPowierzchnie } from './grafika/materialPowierzchni';

/**
 * Jeden wspólny materiał wszystkich modeli (ADR-022): kolory niosą wierzchołki, więc kolejne
 * obiekty nie mnożą materiałów ani programów shadera. Wspólny dla zwykłych modeli i instancji.
 */
export const MATERIAL_MODELI = zastosujPowierzchnie(
  new MeshStandardNodeMaterial({ vertexColors: true }),
  { srodowisko: true, swiecenie: true },
);

/** `BufferGeometry` z siatki (bez indeksów: normalne płaskie, jedna na trójkąt). */
export function geometriaZSiatki(siatka: SiatkaObiektu): BufferGeometry {
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(siatka.pozycje, 3));
  g.setAttribute('color', new BufferAttribute(siatka.kolory, 3));
  g.setAttribute('powierzchnia', new BufferAttribute(siatka.powierzchnie, 1));
  g.computeVertexNormals();
  g.computeBoundingBox();
  g.computeBoundingSphere();
  // Trójkąty części (hak testowy, E16-03b): nazwa → liczba trójkątów, w kolejności części siatki. Pole
  // nieenumerowalne: `userData` bez szczegółów zostaje „puste” jak dotąd.
  Object.defineProperty(g.userData, 'czesciSiatki', {
    value: Object.fromEntries(siatka.czesci.map((c) => [c.nazwa, c.liczba])),
    enumerable: false,
  });
  // Szczegóły architektury (E9-10) i skrzydła drzwi (E13-03d) wystają poza rzut i ponad pokrycie: pełna
  // obwiednia geometrii służy do obcinania i trafień, a obwiednia obiektu (hak testowy, ADR-023) liczy
  // się bez nich.
  if (
    siatka.szczegoly ||
    siatka.czesci.some((c) => c.nazwa === 'skrzydla' || c.nazwa === 'fundamenty')
  ) {
    if (siatka.szczegoly) g.userData['szczegoly'] = siatka.szczegoly;
    g.userData['obwiednia'] = obwiedniaBryly(siatka);
  }
  return g;
}

/**
 * Materiał zaznaczonego obiektu (ADR-026): jak wspólny, z emisją w kolorze obrysu zaznaczenia
 * w rzucie (fuksja, `fuchsia-600`). Podmiana materiału nie zmienia geometrii ani obwiedni.
 */
export const MATERIAL_ZAZNACZONY = zastosujPowierzchnie(
  new MeshStandardNodeMaterial({
    vertexColors: true,
    emissive: '#c026d3',
    emissiveIntensity: 0.35,
  }),
  { srodowisko: true, swiecenie: true },
);
