import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { PDFDocument } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import surowyProces from '@dane/budowa/proces.json';
import { harmonogram, proceduraDomu } from '@/budowa/harmonogram';
import { schematIndeksuList, schematListyEtapu, type ListaEtapu } from '@/budowa/listy';
import type { GaleriaEtapu } from '@/budowa/model3dWCzasie';
import { postepCalosci, postepEtapu, punktyEtapu } from '@/budowa/postepList';
import { schematProcesu } from '@/budowa/proces';
import { budzet } from '@/koszty/budzet';
import { schematCennika } from '@/koszty/cennik';
import { harmonogramRzeczowoFinansowy, kompletnoscTranszy } from '@/koszty/finanse';
import { kosztorys, type GrupaWariantow } from '@/koszty/kosztorys';
import { przedmiar } from '@/koszty/przedmiar';
import { ProjektSchemat, type Projekt } from '@/projekt/schemat';
import {
  MAKS_ZDJEC_RAPORTU,
  ZASTRZEZENIE_RAPORTU_POSTEPU,
  nazwaPlikuRaportuPostepu,
  stronyRaportuPostepu,
  wymiaryJpeg,
  zbudujPdfRaportuPostepu,
  type DaneRaportuPostepuPdf,
} from '@/widok2d/raportPostepuPdf';
import { tekstPdf } from '../../e2e/tekstPdf';
import { KATALOG_WZORCOW, ZALOZENIA } from '../koszty/pomocnicze';

// E22-08c: raport postępu na wzorcu finanse-dom — postęp z plików oczekiwanych (.listy, finanse),
// wersja „dla rodziny” bez kwot, 24 zdjęcia < 3 MB, polskie znaki, zastrzeżenie.

const DANE = fileURLToPath(new URL('../../../dane/budowa/', import.meta.url));
const FONT = 'node_modules/@fontsource/roboto/files/roboto-';
const czcionki = () => ({
  lacinska: new Uint8Array(readFileSync(`${FONT}latin-400-normal.woff`)),
  rozszerzona: new Uint8Array(readFileSync(`${FONT}latin-ext-400-normal.woff`)),
});
const czytaj = (s: string): unknown => JSON.parse(readFileSync(s, 'utf8'));
const proces = schematProcesu.parse(surowyProces);
const indeks = schematIndeksuList.parse(czytaj(DANE + 'listy/indeks.json'));
const listy: ListaEtapu[] = indeks.etapy.map((e) =>
  schematListyEtapu.parse(czytaj(DANE + `listy/${e.id}.json`)),
);
const etapy = indeks.etapy.map((e) => ({ id: e.id, nazwa: e.nazwa }));
const projekt = ProjektSchemat.parse(
  czytaj(`${KATALOG_WZORCOW}finanse-dom.projekt.json`),
) as Projekt;
const oczekListy = czytaj(`${KATALOG_WZORCOW}listy-dom-pietrowy.oczekiwane.json`) as {
  postepCalosci: { zrobione: number; obowiazujace: number; procent: number };
  postepEtapow: Record<string, { zrobione: number; obowiazujace: number; procent: number }>;
};
const oczekFin = czytaj(`${KATALOG_WZORCOW}finanse-dom.oczekiwane.json`) as {
  dzien: string;
  hrf: { id: string; kwotaGr: number }[];
};
const cennik = schematCennika.parse(czytaj(`${KATALOG_WZORCOW}kosztorys-dom.ceny-fikcyjne.json`));
const warianty = (
  czytaj(`${KATALOG_WZORCOW}kosztorys-dom.warianty-fikcyjne.json`) as { grupy: GrupaWariantow[] }
).grupy;

const widok = punktyEtapu(listy, projekt, proceduraDomu(projekt), proces);
const k = kosztorys(przedmiar(projekt, null, ZALOZENIA), cennik, projekt, null, oczekFin.dzien, {
  warianty,
});
const b = budzet(k, projekt, proces, harmonogram(proces, projekt, oczekFin.dzien));
const hrf = harmonogramRzeczowoFinansowy(
  k,
  b,
  harmonogram(proces, projekt, oczekFin.dzien),
  projekt,
  oczekFin.dzien,
);
const transze = hrf.map((wiersz) => {
  const t = projekt.costs?.tranches?.find((x) => x.id === wiersz.id);
  return { wiersz, kompletnosc: t ? kompletnoscTranszy(t, projekt, listy) : null };
});

/** JPEG z samym nagłówkiem SOF (wymiary w px), dopełniony do `bajtow` — pdf-lib czyta tylko SOF. */
function jpeg(szer: number, wys: number, bajtow = 90_000, ziarno = 0): Uint8Array {
  const naglowek = [
    0xff,
    0xd8,
    0xff,
    0xc0,
    0x00,
    0x11,
    0x08,
    wys >> 8,
    wys & 255,
    szer >> 8,
    szer & 255,
    0x03,
    0x01,
    0x11,
    0x00,
    0x02,
    0x11,
    0x00,
    0x03,
    0x11,
    0x00,
  ];
  const w = new Uint8Array(bajtow);
  w.fill(ziarno);
  w.set(naglowek);
  w.set([0xff, 0xd9], bajtow - 2);
  return w;
}

const baza: DaneRaportuPostepuPdf = {
  wersja: 'dla-banku',
  etapy,
  widok,
  budzet: b,
  transze,
  nazwaProjektu: 'Dom żółć',
  adres: 'ul. Łąkowa 5, Łódź',
  zgodaNaDane: false,
  data: '2028-09-15',
};
const teksty = (d: DaneRaportuPostepuPdf) =>
  stronyRaportuPostepu(d)
    .flatMap((s) => s.prymitywy.flatMap((p) => (p.rodzaj === 'tekst' ? [p.tekst] : [])))
    .join('\n');
const bezBialych = (t: string) => t.replace(/\s+/g, '');

function galeria(n: number, etap: string): { g: GaleriaEtapu; ids: string[] } {
  const ids = Array.from({ length: n }, (_, i) => `${etap}-z${i}`);
  const z = (id: string, i: number) => ({
    id,
    data: `2028-0${(i % 9) + 1}-01`,
    zrodlo: 'punkt' as const,
    zrodloId: 'p',
  });
  const polowa = Math.ceil(n / 2);
  return {
    g: {
      przed: ids.slice(0, polowa).map(z),
      po: ids.slice(polowa).map((id, i) => z(id, i)),
    },
    ids,
  };
}

describe('raport postępu PDF: wzorzec finanse-dom', () => {
  it('postęp całości i etapów jak w plikach oczekiwanych', () => {
    expect(postepCalosci(widok)).toMatchObject(oczekListy.postepCalosci);
    const t = teksty(baza);
    const c = oczekListy.postepCalosci;
    expect(t).toContain(
      `Postęp całości: ${c.zrobione} z ${c.obowiazujace} zrobione (${c.procent} %`,
    );
    for (const e of etapy) {
      const o = oczekListy.postepEtapow[e.id];
      expect(postepEtapu(widok, e.id)).toMatchObject(o ?? {});
      if (o) expect(t).toContain(`${o.zrobione} z ${o.obowiazujace} zrobione (${o.procent} %`);
    }
  });

  it('dla banku: kwoty transz z finanse, braki, budżet; zastrzeżenie i polskie znaki w PDF', async () => {
    const { bajty, nazwaPliku } = await zbudujPdfRaportuPostepu(baza, czcionki());
    expect(nazwaPliku).toBe('raport-postepu-dla-banku-projekt-2028-09-15.pdf');
    const t = bezBialych(await tekstPdf(Buffer.from(bajty)));
    expect(t).toContain(bezBialych(ZASTRZEZENIE_RAPORTU_POSTEPU));
    expect(t).toContain(bezBialych('Transza 1 — stan zero'));
    expect(t).toContain(bezBialych('45 000,00 zł'));
    expect(t).toContain(bezBialych('-799,99 zł'));
    expect(t).toContain(bezBialych('brakuje — faktur: 1, usuniętych dowodów: 1'));
    expect(t).toContain(bezBialych('komplet dowodów'));
    expect(t).toContain('zł');
    expect(t).not.toContain('?');
    expect((await PDFDocument.load(bajty)).getPageCount()).toBe(stronyRaportuPostepu(baza).length);
    expect(oczekFin.hrf[0]?.kwotaGr).toBe(4500000);
  });

  it('dla rodziny: bez kwot i bez „zł” w całym PDF, ale z postępem i zastrzeżeniem', async () => {
    const d: DaneRaportuPostepuPdf = { ...baza, wersja: 'dla-rodziny' };
    const t = teksty(d);
    expect(t).not.toContain('zł');
    expect(t).not.toContain('Transza');
    expect(t).toContain('wersja: dla rodziny');
    const pdf = bezBialych(
      await tekstPdf(Buffer.from((await zbudujPdfRaportuPostepu(d, czcionki())).bajty)),
    );
    expect(pdf).not.toContain('zł');
    expect(pdf).toContain(bezBialych(ZASTRZEZENIE_RAPORTU_POSTEPU));
    expect(pdf).toContain(
      bezBialych(
        `${oczekListy.postepCalosci.zrobione} z ${oczekListy.postepCalosci.obowiazujace} zrobione`,
      ),
    );
  });

  it('dane osobowe tylko przy zgodzie', () => {
    expect(teksty(baza)).not.toContain('Dom żółć');
    expect(teksty(baza)).not.toContain('Łąkowa');
    const z = teksty({ ...baza, zgodaNaDane: true });
    expect(z).toContain('Projekt: Dom żółć');
    expect(z).toContain('Adres: ul. Łąkowa 5, Łódź');
    expect(nazwaPlikuRaportuPostepu({ ...baza, zgodaNaDane: true })).toBe(
      'raport-postepu-dla-banku-Dom_zolc-2028-09-15.pdf',
    );
  });

  it('bez budżetu i transz sekcje finansowe są pominięte', () => {
    const t = teksty({ ...baza, budzet: null, transze: [] });
    expect(t).not.toContain('Wydatki i plan wg etapów');
    expect(t).not.toContain('Transze i braki');
  });
});

describe('raport postępu PDF: zdjęcia', () => {
  it(
    '24 zdjęcia: PDF < 3 MB, 24 obrazy, kolejność przed → po, podpisy z datami',
    { timeout: 30000 },
    async () => {
      const a = galeria(12, 'stan-zero');
      const c = galeria(12, 'dach');
      const zdjecia = new Map(
        [...a.ids, ...c.ids].map((id, i) => [id, jpeg(400 + i, 300, 90_000, i)] as const),
      );
      const d: DaneRaportuPostepuPdf = {
        ...baza,
        etapyZeZdjeciami: ['stan-zero', 'dach'],
        galerie: { 'stan-zero': a.g, dach: c.g },
        zdjecia,
      };
      const strony = stronyRaportuPostepu(d);
      const obrazy = strony.flatMap((s) => s.prymitywy.filter((p) => p.rodzaj === 'obraz'));
      expect(obrazy).toHaveLength(MAKS_ZDJEC_RAPORTU);
      expect(obrazy.map((o) => (o.rodzaj === 'obraz' ? o.jpeg : null))).toEqual(
        [...a.ids, ...c.ids].map((id) => zdjecia.get(id)),
      );
      const { bajty } = await zbudujPdfRaportuPostepu(d, czcionki());
      expect(bajty.length).toBeLessThan(3 * 1024 * 1024);
      expect(bajty.length).toBeGreaterThan(24 * 90_000);
      const t = teksty(d);
      expect(t).toContain('Przed zakryciem / odbiorem');
      expect(t).toContain('Zdjęcia przed i po');
    },
  );

  it('ponad limit: pominięte z adnotacją; brak bajtów i zły format — ramka z opisem', () => {
    const a = galeria(30, 'stan-zero');
    const zdjecia = new Map(a.ids.slice(0, 5).map((id) => [id, jpeg(300, 200)] as const));
    zdjecia.set(a.ids[1] as string, new Uint8Array([1, 2, 3]));
    zdjecia.set(a.ids[2] as string, jpeg(300, 200, 200_000));
    const d: DaneRaportuPostepuPdf = {
      ...baza,
      etapyZeZdjeciami: ['stan-zero'],
      galerie: { 'stan-zero': a.g },
      zdjecia,
    };
    const strony = stronyRaportuPostepu(d);
    const obrazy = strony.flatMap((s) => s.prymitywy.filter((p) => p.rodzaj === 'obraz'));
    expect(obrazy).toHaveLength(3);
    const t = teksty(d);
    expect(t).toContain('Pominięto 6 zdjęć ponad limit 24 na raport.');
    expect(t).toContain('zdjęcie na innym');
    expect(t).toContain('zdjęcie za duże lub');
  });

  it('wyśrodkowanie z zachowaniem proporcji w ramce miniatury', () => {
    const a = galeria(1, 'stan-zero');
    const d: DaneRaportuPostepuPdf = {
      ...baza,
      etapyZeZdjeciami: ['stan-zero'],
      galerie: { 'stan-zero': a.g },
      zdjecia: new Map([[a.ids[0] as string, jpeg(600, 200, 1000)]]),
    };
    const o = stronyRaportuPostepu(d)
      .flatMap((s) => s.prymitywy)
      .find((p) => p.rodzaj === 'obraz');
    if (o?.rodzaj !== 'obraz') throw new Error('brak obrazu');
    expect(o.szerokosc / o.wysokosc).toBeCloseTo(3, 5);
    expect(o.szerokosc).toBeLessThanOrEqual(40.0001);
    expect(o.wysokosc).toBeLessThanOrEqual(30.0001);
  });

  it('wymiaryJpeg: odczyt SOF i odrzucenie nie-JPEG', () => {
    expect(wymiaryJpeg(jpeg(640, 480, 100))).toEqual({ szer: 640, wys: 480 });
    expect(wymiaryJpeg(new Uint8Array([0x89, 0x50, 0x4e, 0x47]))).toBeNull();
    expect(wymiaryJpeg(new Uint8Array([0xff, 0xd8, 0xff, 0xd9]))).toBeNull();
    expect(wymiaryJpeg(new Uint8Array())).toBeNull();
  });
});
