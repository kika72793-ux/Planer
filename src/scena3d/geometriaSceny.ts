import { BufferAttribute, BufferGeometry, MeshStandardMaterial } from 'three';
import type { SiatkaObiektu } from './siatka';

/**
 * Jeden wspólny materiał wszystkich modeli (ADR-022): kolory niosą wierzchołki, więc kolejne
 * obiekty nie mnożą materiałów ani programów shadera. Wspólny dla zwykłych modeli i instancji.
 */
export const MATERIAL_MODELI = new MeshStandardMaterial({ vertexColors: true });

/** `BufferGeometry` z siatki (bez indeksów: normalne płaskie, jedna na trójkąt). */
export function geometriaZSiatki(siatka: SiatkaObiektu): BufferGeometry {
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(siatka.pozycje, 3));
  g.setAttribute('color', new BufferAttribute(siatka.kolory, 3));
  g.computeVertexNormals();
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}
