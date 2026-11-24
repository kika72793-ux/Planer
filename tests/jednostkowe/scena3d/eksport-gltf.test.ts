import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { validateBytes } from 'gltf-validator';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Projekt } from '@/projekt/schemat';
import {
  EKSPORT_GLTF_WLACZONY,
  extrasObiektu,
  nazwaCzesciWezla,
  nazwaPlikuEksportu,
} from '@/scena3d/eksportGltf';
import { eksportujGlb } from '@/scena3d/grafika/eksportGltf';
import { wczytajTekst } from '@/zapis/plik';

/*
 * E9-06: eksport `.glb` wzorca (dom, garaż, wiata, ogrodzenie + drzewa) w Node. GLTFExporter w trybie
 * binarnym używa `FileReader` (w Node go nie ma) — wystarcza minimalny polyfill na `Blob`.
 */

const KATALOG = fileURLToPath(new URL('../../wzorcowe/', import.meta.url));
const wczytaj = (nazwa: string): Projekt => {
  const w = wczytajTekst(readFileSync(`${KATALOG}${nazwa}.planer.json`, 'utf8'));
  if (!w.ok) throw new Error(w.blad.komunikat);
  return w.wartosc.projekt;
};

class FileReaderNode {
  result: ArrayBuffer | string | null = null;
  onloadend: (() => void) | null = null;
  readAsArrayBuffer(blob: Blob) {
    void blob.arrayBuffer().then((b) => {
      this.result = b;
      this.onloadend?.();
    });
  }
  readAsDataURL(blob: Blob) {
    void blob.arrayBuffer().then((b) => {
      this.result = `data:${blob.type};base64,${Buffer.from(b).toString('base64')}`;
      this.onloadend?.();
    });
  }
}

interface Gltf {
  asset: { version: string };
  nodes: { name?: string; children?: number[]; extras?: Record<string, unknown>; mesh?: number }[];
  meshes: {
    name?: string;
    primitives: { attributes: Record<string, number>; material?: number }[];
  }[];
  materials: { name?: string; pbrMetallicRoughness?: { metallicFactor?: number } }[];
  accessors: { min?: number[]; max?: number[] }[];
  extensionsUsed?: string[];
}

function rozbierz(glb: ArrayBuffer): Gltf {
  const widok = new DataView(glb);
  const dlugoscJson = widok.getUint32(12, true);
  return JSON.parse(new TextDecoder().decode(new Uint8Array(glb, 20, dlugoscJson))) as Gltf;
}

let projekt: Projekt;
let glb: ArrayBuffer;
let gltf: Gltf;

beforeAll(async () => {
  (globalThis as unknown as { FileReader: unknown }).FileReader = FileReaderNode;
  const baza = wczytaj('modele-3d');
  const zielen = wczytaj('zielen-i-samochody');
  projekt = {
    ...baza,
    objects: [
      ...baza.objects,
      ...zielen.objects.filter((o) => o.type === 'tree' || o.type === 'shrub'),
    ],
  };
  glb = await eksportujGlb(projekt);
  gltf = rozbierz(glb);
});

/** Obwiednia (m) wszystkich prymitywów węzła o danej nazwie (transformacje węzłów są jednostkowe). */
function obwiedniaWezla(nazwa: string): { min: number[]; max: number[] } {
  const wezel = gltf.nodes.find((n) => n.name === nazwa);
  if (!wezel || wezel.mesh === undefined) throw new Error(`Brak węzła ${nazwa}`);
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (const p of gltf.meshes[wezel.mesh]?.primitives ?? []) {
    const a = gltf.accessors[p.attributes['POSITION'] as number];
    for (let i = 0; i < 3; i++) {
      min[i] = Math.min(min[i] as number, a?.min?.[i] ?? NaN);
      max[i] = Math.max(max[i] as number, a?.max?.[i] ?? NaN);
    }
  }
  return { min, max };
}

describe('eksport glTF (E9-06)', () => {
  it('jest włączony, a nazwa pliku to planer-dzialka-RRRR-MM-DD.glb', () => {
    expect(EKSPORT_GLTF_WLACZONY).toBe(true);
    expect(nazwaPlikuEksportu(new Date(2026, 10, 3, 8, 5))).toBe('planer-dzialka-2026-11-03.glb');
    expect(nazwaCzesciWezla('dom-1', 'dach')).toBe('dom-1/dach');
  });

  it('daje poprawny nagłówek glTF 2 (magic, wersja, długość)', () => {
    const widok = new DataView(glb);
    expect(widok.getUint32(0, true)).toBe(0x46546c67);
    expect(widok.getUint32(4, true)).toBe(2);
    expect(widok.getUint32(8, true)).toBe(glb.byteLength);
    expect(gltf.asset.version).toBe('2.0');
  });

  it('przechodzi walidator Khronos bez błędów', async () => {
    const raport = await validateBytes(new Uint8Array(glb));
    expect(raport.issues.messages.filter((m) => m.severity === 0)).toEqual([]);
    expect(raport.issues.numErrors).toBe(0);
  });

  it('nazywa węzły id obiektów, a części — dziećmi id/część', () => {
    const nazwy = new Set(gltf.nodes.map((n) => n.name));
    for (const o of projekt.objects) expect(nazwy.has(o.id), o.id).toBe(true);
    for (const czesc of ['sciany', 'dach', 'szczegoly']) {
      expect(nazwy.has(`dom-1/${czesc}`), czesc).toBe(true);
    }
    expect(nazwy.has('drzewo-1/korona')).toBe(true);
    expect(nazwy.has('teren/dzialka')).toBe(true);
    const dom = gltf.nodes.find((n) => n.name === 'dom-1');
    const dzieci = (dom?.children ?? []).map((i) => gltf.nodes[i]?.name);
    expect(dzieci).toContain('dom-1/sciany');
    expect(dom?.extras).toMatchObject({
      typ: 'house',
      wymiaryMm: { szerokoscMm: 10_000, glebokoscMm: 8000, wysokoscMm: 3000 },
    });
  });

  it('ma wymiary domu w metrach zgodne z projektem (±1 mm), oś Y w górę', () => {
    const { min, max } = obwiedniaWezla('dom-1/sciany');
    expect(Math.abs((max[0] as number) - (min[0] as number) - 10)).toBeLessThan(0.001);
    expect(Math.abs((max[2] as number) - (min[2] as number) - 8)).toBeLessThan(0.001);
    expect(Math.abs(min[1] as number)).toBeLessThan(0.001);
    expect((max[1] as number) <= 7.201 && (max[1] as number) > 3).toBe(true);
    const korona = obwiedniaWezla('drzewo-1/korona');
    expect(Math.abs((korona.max[1] as number) - 6)).toBeLessThan(0.001);
  });

  it('używa materiałów PBR nazwanych rodzajem powierzchni i kolorów wierzchołków', () => {
    const nazwy = gltf.materials.map((m) => m.name);
    expect(nazwy).toEqual(expect.arrayContaining(['tynk', 'dachowka', 'trawa']));
    const blacha = gltf.materials.find((m) => m.name === 'blacha');
    if (blacha) expect(blacha.pbrMetallicRoughness?.metallicFactor).toBeGreaterThan(0);
    const wszystkie = gltf.meshes.flatMap((m) => m.primitives);
    expect(wszystkie.every((p) => 'COLOR_0' in p.attributes)).toBe(true);
  });

  it('nie zawiera nieba, nakładek ani pomocników; słońce to KHR_lights_punctual', () => {
    const nazwy = gltf.nodes.map((n) => n.name ?? '');
    expect(nazwy.some((n) => /niebo|sky|helper|linia|granica/i.test(n))).toBe(false);
    expect(gltf.extensionsUsed).toContain('KHR_lights_punctual');
  });

  it('opisuje wymiary ogrodzenia i obiektów prostokątnych w extras', () => {
    const ogrodzenie = projekt.objects.find((o) => o.type === 'fence');
    if (!ogrodzenie) throw new Error('brak ogrodzenia we wzorcu');
    const ex = extrasObiektu(ogrodzenie);
    expect(ex.typ).toBe('fence');
    expect(ex.wymiaryMm.dlugoscMm).toBeGreaterThan(0);
    expect(ex.wymiaryMm.wysokoscMm).toBe(1500);
    const taras = extrasObiektu({
      id: 't',
      type: 'terrace',
      pos: [0, 0],
      rot: 0,
      size: [4000, 3000],
      elevation: 200,
    });
    expect(taras.wymiaryMm).toEqual({ szerokoscMm: 4000, glebokoscMm: 3000, wysokoscMm: 200 });
  });

  it('extras: obiekt okrągły bez wysokości i łamana bez wysokości', () => {
    const studnia = extrasObiektu({
      id: 's',
      type: 'well',
      kind: 'dug',
      pos: [100, 200],
      rot: 900,
      size: [1000, 1000],
    });
    expect(studnia).toEqual({
      typ: 'well',
      wymiaryMm: { szerokoscMm: 1000, glebokoscMm: 1000 },
      polozenieMm: [100, 200],
      obrotSetne: 900,
    });
    const lamana = {
      id: 'l',
      type: 'fence',
      points: [
        [0, 0],
        [3000, 0],
        [3000, 4000],
      ],
    } as unknown as Projekt['objects'][number];
    expect(extrasObiektu(lamana).wymiaryMm).toEqual({
      szerokoscMm: 3000,
      glebokoscMm: 4000,
      dlugoscMm: 7000,
    });
  });

  it('rozmiar pliku mieści się w rozsądnym budżecie', () => {
    expect(glb.byteLength).toBeLessThan(20_000_000);
  });
});
