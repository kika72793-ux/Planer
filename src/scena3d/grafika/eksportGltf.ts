import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DirectionalLight,
  Group,
  Mesh,
  MeshStandardMaterial,
  Shape,
  ShapeGeometry,
  Vector2,
  type Material,
} from 'three';
import type { Projekt } from '@/projekt/schemat';
import { extrasObiektu, nazwaCzesciWezla } from '@/scena3d/eksportGltf';
import { ARCHITEKTURA_PELNA } from '@/scena3d/jakosc';
import { widokiObiektow, widokObiektu } from '@/scena3d/kondygnacje3d';
import { siatkaMebli } from '@/scena3d/meble3d';
import { modelSceny } from '@/scena3d/model';
import type { KatalogMebli } from '@/wnetrza/katalogMebli';
import { siatkaObiektu } from '@/scena3d/modele';
import type { SiatkaObiektu } from '@/scena3d/siatka';
import { RODZAJE } from './powierzchnie';

/**
 * Eksport sceny do `.glb` (E9-06). Scena eksportu powstaje wprost z projektu (te same funkcje, co modele
 * w widoku: `siatkaObiektu`, `modelSceny`), a nie z żywej sceny — ta ma materiały węzłowe (TSL), niebo,
 * pomocniki i instancje, których `GLTFExporter` nie zna. Zieleń jest rozwinięta do zwykłych siatek.
 * Jednostki: metry, oś Y w górę, prawoskrętny (układ sceny: działka (x, y, h) → (x, h, −y)).
 * Dom ma stropy (część `stropy`), ściany działowe leżą na poziomie swojej kondygnacji (E13-01e).
 * Nazwy węzłów = id obiektów, części — dzieci `id/czesc`; materiały PBR mają nazwę rodzaju powierzchni.
 */

/** Jeden `MeshStandardMaterial` na rodzaj powierzchni; kolor niosą wierzchołki (`COLOR_0`). */
function materialyRodzajow(): Material[] {
  return RODZAJE.map((r) => {
    const szklo = r.nazwa.startsWith('szklo');
    return new MeshStandardMaterial({
      name: r.nazwa,
      color: 0xffffff,
      vertexColors: true,
      roughness: r.roughness,
      metalness: r.metalness,
      transparent: szklo,
      opacity: szklo ? 0.4 : 1,
    });
  });
}

/** Trójkąty jednego węzła: indeksy trójkątów siatki. */
function geometriaTrojkatow(
  siatka: SiatkaObiektu,
  trojkaty: readonly number[],
): { geometria: BufferGeometry; rodzaje: number[] } {
  // Trójkąty pogrupowane wg rodzaju powierzchni (kolejne grupy = osobne prymitywy glTF).
  const wgRodzaju = new Map<number, number[]>();
  for (const t of trojkaty) {
    const rodzaj = siatka.powierzchnie[3 * t] ?? 0;
    let lista = wgRodzaju.get(rodzaj);
    if (!lista) wgRodzaju.set(rodzaj, (lista = []));
    lista.push(t);
  }
  const rodzaje = [...wgRodzaju.keys()].sort((a, b) => a - b);
  const pozycje = new Float32Array(trojkaty.length * 9);
  const kolory = new Float32Array(trojkaty.length * 9);
  const g = new BufferGeometry();
  let n = 0;
  for (const rodzaj of rodzaje) {
    const lista = wgRodzaju.get(rodzaj) ?? [];
    const start = n;
    for (const t of lista) {
      pozycje.set(siatka.pozycje.subarray(9 * t, 9 * t + 9), 9 * n);
      kolory.set(siatka.kolory.subarray(9 * t, 9 * t + 9), 9 * n);
      n++;
    }
    g.addGroup(3 * start, 3 * lista.length, rodzaje.indexOf(rodzaj));
  }
  g.setAttribute('position', new BufferAttribute(pozycje, 3));
  g.setAttribute('color', new BufferAttribute(kolory, 3));
  g.computeVertexNormals();
  return { geometria: g, rodzaje };
}

/** Części siatki (po nazwie, zakresy o tej samej nazwie scalone) → węzły-dzieci `nazwaWezla/czesc`. */
function wezlyCzesci(
  siatka: SiatkaObiektu,
  nazwaWezla: string,
  materialy: readonly Material[],
  domyslna: string,
): Mesh[] {
  const liczba = siatka.pozycje.length / 9;
  const wgNazwy = new Map<string, number[]>();
  const przypisane = new Uint8Array(liczba);
  for (const c of siatka.czesci) {
    let lista = wgNazwy.get(c.nazwa);
    if (!lista) wgNazwy.set(c.nazwa, (lista = []));
    for (let t = c.od; t < c.od + c.liczba && t < liczba; t++) {
      lista.push(t);
      przypisane[t] = 1;
    }
  }
  const reszta: number[] = [];
  for (let t = 0; t < liczba; t++) if (!przypisane[t]) reszta.push(t);
  if (reszta.length > 0) wgNazwy.set(domyslna, [...(wgNazwy.get(domyslna) ?? []), ...reszta]);

  const wynik: Mesh[] = [];
  for (const [nazwa, trojkaty] of wgNazwy) {
    if (trojkaty.length === 0) continue;
    const { geometria, rodzaje } = geometriaTrojkatow(siatka, trojkaty);
    const m = rodzaje.map((r) => materialy[r] as Material);
    const mesh = new Mesh(geometria, m.length === 1 ? m[0] : m);
    mesh.name = nazwaCzesciWezla(nazwaWezla, nazwa);
    wynik.push(mesh);
  }
  return wynik;
}

/** Działka jako płaski wielokąt na y = 0 (trawa); otoczenie sięgające 100 km pomijamy (rozsadza obwiednię). */
function meshDzialki(punkty: readonly (readonly [number, number])[], material: Material): Mesh {
  const g = new ShapeGeometry(new Shape(punkty.map(([x, y]) => new Vector2(x, y))));
  g.rotateX(-Math.PI / 2);
  g.deleteAttribute('uv');
  const kolor = new Color('#8fb56b');
  const n = g.getAttribute('position').count;
  const kolory = new Float32Array(3 * n);
  for (let i = 0; i < n; i++) kolory.set([kolor.r, kolor.g, kolor.b], 3 * i);
  g.setAttribute('color', new BufferAttribute(kolory, 3));
  const m = new Mesh(g, material);
  m.name = 'teren/dzialka';
  return m;
}

export interface SceneEksportu {
  korzen: Group;
  /** Zwalnia geometrie i materiały po eksporcie. */
  zwolnij: () => void;
}

/** Scena do `GLTFExporter` zbudowana z projektu (patrz opis modułu). Niczego w projekcie nie zmienia. */
export function zbudujSceneEksportu(
  projekt: Projekt,
  katalogMebli: KatalogMebli | null = null,
): SceneEksportu {
  const model = modelSceny(projekt.site);
  const materialy = materialyRodzajow();
  const trawa = materialy[RODZAJE.findIndex((r) => r.nazwa === 'trawa')] as Material;
  const korzen = new Group();
  korzen.name = 'planer-dzialka';
  korzen.userData = { jednostki: 'm', os: 'Y w górę', srodekSceny_mm: [...model.srodek] };

  const teren = new Group();
  teren.name = 'teren';
  teren.userData = { typ: 'site' };
  teren.add(meshDzialki(model.teren.dzialka, trawa));
  teren.add(...wezlyCzesci(model.teren.obrzeze, 'teren', materialy, 'obrzeze'));
  korzen.add(teren);

  const geometrie: BufferGeometry[] = [];
  // Eksport zawsze pełnego domu (wszystkie kondygnacje, stropy, dach): „Pokaż do” to widok, nie dane.
  const widoki = widokiObiektow(projekt.objects, null);
  for (const o of projekt.objects) {
    const siatka = siatkaObiektu(o, model.srodek, ARCHITEKTURA_PELNA, {
      poziom: widokObiektu(widoki, o.id).poziom,
    });
    const grupa = new Group();
    grupa.name = o.id;
    grupa.userData = { ...extrasObiektu(o) };
    grupa.add(...wezlyCzesci(siatka, o.id, materialy, 'bryla'));
    // Meble (E15-01e): węzeł `<domId>/meble/<mebelId>` z `extras.catalogId`; kolor i rodzaj jak w widoku.
    const meble = o.type === 'house' ? siatkaMebli(o, model.srodek, katalogMebli) : null;
    for (const z of meble ? meble.zakresy : []) {
      const trojkaty = Array.from({ length: z.liczba }, (_, i) => z.od + i);
      const { geometria, rodzaje } = geometriaTrojkatow(meble?.siatka as SiatkaObiektu, trojkaty);
      const m = rodzaje.map((r) => materialy[r] as Material);
      const mesh = new Mesh(geometria, m.length === 1 ? m[0] : m);
      mesh.name = nazwaCzesciWezla(o.id, `meble/${z.id}`);
      mesh.userData = { catalogId: z.catalogId, kondygnacja: z.kondygnacja };
      grupa.add(mesh);
    }
    korzen.add(grupa);
  }
  korzen.traverse((o) => {
    if ((o as Mesh).isMesh) geometrie.push((o as Mesh).geometry);
  });

  // Słońce jako światło kierunkowe (KHR_lights_punctual); -Z światła skierowane na cel.
  const slonce = new DirectionalLight('#fff4e0', 3);
  slonce.name = 'slonce';
  slonce.position.set(...model.slonce.pozycja);
  slonce.lookAt(...model.slonce.cel);
  // Cel jako dziecko o położeniu (0, 0, −1): tak eksporter zachowuje kierunek światła.
  slonce.target.position.set(0, 0, -1);
  slonce.add(slonce.target);
  korzen.add(slonce);
  korzen.updateMatrixWorld(true);

  return {
    korzen,
    zwolnij: () => {
      for (const g of geometrie) g.dispose();
      for (const m of materialy) m.dispose();
    },
  };
}

/** Eksportuje projekt do binarnego glTF (`.glb`). `GLTFExporter` ładowany leniwie. */
export async function eksportujGlb(projekt: Projekt): Promise<ArrayBuffer> {
  const { GLTFExporter } = await import('three/addons/exporters/GLTFExporter.js');
  const katalog = projekt.objects.some(
    (o) => o.type === 'house' && o.floors.some((f) => f.furniture.length > 0),
  )
    ? await (await import('@/scena3d/katalogSceny')).wczytajKatalogSceny()
    : null;
  const { korzen, zwolnij } = zbudujSceneEksportu(projekt, katalog);
  try {
    const wynik = await new GLTFExporter().parseAsync(korzen, { binary: true });
    if (!(wynik instanceof ArrayBuffer)) throw new Error('Eksporter nie zwrócił pliku binarnego');
    return wynik;
  } finally {
    zwolnij();
  }
}

/** Pobranie pliku w przeglądarce (jak zdjęcie, bez ładowania modułu zdjęcia). */
export function pobierzPlikGlb(dane: ArrayBuffer, nazwa: string): void {
  const adres = URL.createObjectURL(new Blob([dane], { type: 'model/gltf-binary' }));
  const a = document.createElement('a');
  a.href = adres;
  a.download = nazwa;
  a.style.display = 'none';
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(adres), 30_000);
}
