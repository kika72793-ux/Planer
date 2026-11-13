import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DirectionalLight,
  Group,
  Mesh,
  MeshStandardMaterial,
  CanvasTexture,
  SRGBColorSpace,
  Shape,
  ShapeGeometry,
  Vector2,
  type Material,
} from 'three';
import type { SiatkaWysokosci } from '@/gis/nmt';
import type { Projekt } from '@/projekt/schemat';
import { siatkaTerenu, zbudujTeren, type TerenNmt } from '@/scena3d/terenNmt';
import { mmNaScene } from '@/scena3d/uklad';
import { atrybucjaNmt, polaczAtrybucje } from './atrybucje';
import { uvZPozycjiSceny, type OrtofotoSceny } from './ortofoto';
import { rozmiarTekstury } from './ortofoto';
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

/** Najwięcej trójkątów terenu w eksporcie (jak poziom 1 jakości: plik zostaje niewielki). */
export const MAKS_TROJKATOW_TERENU_EKSPORTU = 16_000;
/** Dłuższy bok tekstury zdjęcia w pliku glTF (px). */
export const MAKS_BOK_ORTO_EKSPORTU = 2048;

/** Dane opcjonalne eksportu (poza projektem, jak w widoku): teren z NMT i zdjęcie jako tekstura terenu. */
export interface OpcjeEksportuTerenu {
  nmt?: SiatkaWysokosci | null;
  ortofoto?: OrtofotoSceny | null;
  /** Gotowa tekstura zdjęcia (płótno/obraz) — eksport w przeglądarce wczytuje ją z `ortofoto.adres`. */
  obrazOrtofoto?: { width: number; height: number } | null;
  /** Tekst atrybucji NMT z datą (z aplikacji); brak — tekst z danych bez daty. */
  atrybucjaNmt?: string | null;
}

/**
 * Teren z NMT jako siatki `teren/dzialka` i `teren/otoczenie` (położenie i wysokości jak w scenie). Materiał
 * zdjęcia (`ortofoto`: tekstura sRGB + UV) tylko gdy podano obraz; inaczej materiał trawy z kolorem wierzchołków.
 */
function meshyTerenuNmt(
  teren: TerenNmt,
  projekt: Projekt,
  srodek: readonly [number, number],
  trawa: Material,
  orto: { ortofoto: OrtofotoSceny; materialOrto: Material } | null,
): Mesh[] {
  const siatka = siatkaTerenu(
    teren,
    [...srodek] as [number, number],
    projekt.site.boundary as readonly [number, number][],
    MAKS_TROJKATOW_TERENU_EKSPORTU,
  );
  if (!siatka) return [];
  const n = siatka.pozycje.length / 3;
  const kolor = new Color('#8fb56b');
  const kolory = new Float32Array(3 * n);
  for (let i = 0; i < n; i++) kolory.set([kolor.r, kolor.g, kolor.b], 3 * i);
  const uv = orto
    ? uvZPozycjiSceny(siatka.pozycje, srodek as [number, number], orto.ortofoto.plan)
    : null;
  const wynik: Mesh[] = [];
  for (const [nazwa, indeksy] of [
    ['dzialka', siatka.indeksyDzialki],
    ['otoczenie', siatka.indeksyOtoczenia],
  ] as const) {
    if (indeksy.length === 0) continue;
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(siatka.pozycje, 3));
    g.setAttribute('normal', new BufferAttribute(siatka.normalne, 3));
    if (orto && uv) g.setAttribute('uv', new BufferAttribute(uv, 2));
    else g.setAttribute('color', new BufferAttribute(kolory, 3));
    g.setIndex(new BufferAttribute(indeksy, 1));
    const m = new Mesh(g, orto ? orto.materialOrto : trawa);
    m.name = `teren/${nazwa}`;
    wynik.push(m);
  }
  return wynik;
}

/**
 * Tekst praw do `asset.copyright` glTF (ADR-045): atrybucja zdjęcia (gdy jest w pliku) i atrybucja NMT (gdy plik ma
 * teren z NMT — także bez zdjęcia), połączone; `null` — nic do zapisania.
 */
export function copyrightEksportu(
  ortofoto: OrtofotoSceny | null | undefined,
  nmt: string | null | undefined = null,
): string | null {
  return polaczAtrybucje(ortofoto?.atrybucja, nmt);
}

/** Opcje `GLTFExporter.parseAsync`: binarnie, a gdy plik niesie zdjęcie i/lub teren z NMT — `asset.copyright`. */
export function opcjeParseEksportu(
  zdjecieWPliku: boolean,
  ortofoto: OrtofotoSceny | null | undefined,
  terenWPliku = false,
  atrybucjaNmtTekst: string | null | undefined = atrybucjaNmt(),
): { binary: true; copyright?: string } {
  const prawa = copyrightEksportu(
    zdjecieWPliku ? ortofoto : null,
    terenWPliku ? atrybucjaNmtTekst : null,
  );
  return prawa ? { binary: true, copyright: prawa } : { binary: true };
}

export interface SceneEksportu {
  korzen: Group;
  /** Scena ma teren z NMT (siatka zamiast płaskiej działki) — wymaga atrybucji NMT w `asset.copyright`. */
  terenZNmt: boolean;
  /** Zwalnia geometrie i materiały po eksporcie. */
  zwolnij: () => void;
}

/** Scena do `GLTFExporter` zbudowana z projektu (patrz opis modułu). Niczego w projekcie nie zmienia. */
export function zbudujSceneEksportu(
  projekt: Projekt,
  katalogMebli: KatalogMebli | null = null,
  opcjeTerenu: OpcjeEksportuTerenu = {},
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
  const terenNmt = opcjeTerenu.nmt
    ? zbudujTeren({ siatka: opcjeTerenu.nmt, site: projekt.site, obiekty: projekt.objects })
    : null;
  const dodatkowe: { dispose(): void }[] = [];
  let orto: { ortofoto: OrtofotoSceny; materialOrto: Material } | null = null;
  const ortofoto = opcjeTerenu.ortofoto ?? null;
  const obraz = opcjeTerenu.obrazOrtofoto ?? null;
  if (ortofoto && obraz && rozmiarTekstury(ortofoto.plan, MAKS_BOK_ORTO_EKSPORTU)) {
    const tekstura = new CanvasTexture(obraz as unknown as HTMLCanvasElement);
    tekstura.colorSpace = SRGBColorSpace;
    tekstura.needsUpdate = true;
    const materialOrto = new MeshStandardMaterial({
      name: 'ortofoto',
      map: tekstura,
      roughness: 1,
      metalness: 0,
    });
    dodatkowe.push(tekstura, materialOrto);
    orto = { ortofoto, materialOrto };
  }
  if (terenNmt) {
    const meshe = meshyTerenuNmt(terenNmt, projekt, model.srodek, trawa, orto);
    for (const m of meshe) teren.add(m);
    if (meshe.length === 0) teren.add(meshDzialki(model.teren.dzialka, trawa));
  } else teren.add(meshDzialki(model.teren.dzialka, trawa));
  teren.add(...wezlyCzesci(model.teren.obrzeze, 'teren', materialy, 'obrzeze'));
  korzen.add(teren);

  const geometrie: BufferGeometry[] = [];
  // Eksport zawsze pełnego domu (wszystkie kondygnacje, stropy, dach): „Pokaż do” to widok, nie dane.
  const widoki = widokiObiektow(projekt.objects, null);
  for (const o of projekt.objects) {
    const siatka = siatkaObiektu(o, model.srodek, ARCHITEKTURA_PELNA, {
      poziom: widokObiektu(widoki, o.id).poziom,
      ...(terenNmt && (o.type === 'fence' || o.type === 'partition')
        ? { wysokoscTerenu: terenNmt.wysokosc }
        : {}),
    });
    const grupa = new Group();
    grupa.name = o.id;
    if (terenNmt) grupa.position.y = mmNaScene(terenNmt.poziomObiektu(o) ?? 0);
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
    terenZNmt: terenNmt !== null,
    zwolnij: () => {
      for (const g of geometrie) g.dispose();
      for (const m of materialy) m.dispose();
      for (const d of dodatkowe) d.dispose();
    },
  };
}

/** Eksportuje projekt do binarnego glTF (`.glb`). `GLTFExporter` ładowany leniwie. */
export async function eksportujGlb(
  projekt: Projekt,
  opcjeTerenu: Omit<OpcjeEksportuTerenu, 'obrazOrtofoto'> = {},
): Promise<ArrayBuffer> {
  const { GLTFExporter } = await import('three/addons/exporters/GLTFExporter.js');
  const katalog = projekt.objects.some(
    (o) => o.type === 'house' && o.floors.some((f) => f.furniture.length > 0),
  )
    ? await (await import('@/scena3d/katalogSceny')).wczytajKatalogSceny()
    : null;
  // Zdjęcie terenu: wczytane i zmniejszone do `MAKS_BOK_ORTO_EKSPORTU`; błąd wczytania — teren z trawą.
  let zasob: { tekstura: { dispose(): void }; zwolnij(): void } | null = null;
  let obraz: { width: number; height: number } | null = null;
  if (opcjeTerenu.ortofoto && opcjeTerenu.nmt !== undefined) {
    const { wczytajTeksturaOrto } = await import('./teksturaOrto');
    const z = await wczytajTeksturaOrto(
      opcjeTerenu.ortofoto.adres,
      opcjeTerenu.ortofoto.plan,
      MAKS_BOK_ORTO_EKSPORTU,
    );
    if (z) {
      zasob = z;
      obraz = z.tekstura.image as { width: number; height: number };
    }
  }
  const { korzen, zwolnij, terenZNmt } = zbudujSceneEksportu(projekt, katalog, {
    ...opcjeTerenu,
    obrazOrtofoto: obraz,
  });
  try {
    const eksporter = new GLTFExporter();
    const wynik = await eksporter.parseAsync(
      korzen,
      opcjeParseEksportu(
        obraz !== null,
        opcjeTerenu.ortofoto,
        terenZNmt,
        opcjeTerenu.atrybucjaNmt ?? atrybucjaNmt(),
      ),
    );
    if (!(wynik instanceof ArrayBuffer)) throw new Error('Eksporter nie zwrócił pliku binarnego');
    return wynik;
  } finally {
    zwolnij();
    zasob?.zwolnij();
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
