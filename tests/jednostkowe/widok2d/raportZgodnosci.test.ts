import { readFileSync, readdirSync } from 'node:fs';
import { PDFDocument } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { listaKontrolna, zestawAplikacji, zestawProcedur } from '@/app/zestawAplikacji';
import type { Projekt } from '@/projekt/schemat';
import { postepListy } from '@/reguly/listaKontrolna';
import { ocenProjekt } from '@/reguly/ocena';
import { proceduryObiektow } from '@/reguly/procedury';
import { porownajZPlanem } from '@/reguly/wskazniki';
import type { Zestaw } from '@/reguly/schemat';
import { wczytajZestaw } from '@/reguly/zestaw';
import { ARKUSZE, MARGINES, dobierzUklad, obwiedniaRzutu, opisRysunku } from '@/widok2d/eksportPdf';
import { zbudujPdf } from '@/widok2d/pdf';
import { stronyRaportu, type StronaRaportu } from '@/widok2d/raportZgodnosci';
import { informacjaOZestawie } from '@/reguly/zestaw';
import { wczytajTekst } from '@/zapis/plik';

// E5-02: raport zgodności generuje się dla wszystkich projektów wzorcowych bez błędów.

const FONT = 'node_modules/@fontsource/roboto/files/roboto-';
const czcionki = {
  lacinska: new Uint8Array(readFileSync(`${FONT}latin-400-normal.woff`)),
  rozszerzona: new Uint8Array(readFileSync(`${FONT}latin-ext-400-normal.woff`)),
};
const KATALOG = new URL('../../wzorcowe/', import.meta.url);
const WZORCE = readdirSync(KATALOG).filter((f) => f.endsWith('.planer.json'));
const DZIEN = '2026-06-01';

function zestaw(plik: string): Zestaw {
  const w = wczytajZestaw(
    JSON.parse(readFileSync(new URL(`../../fikstury/reguly/${plik}`, import.meta.url), 'utf8')),
  );
  if (!w.ok) throw new Error(w.blad.join('; '));
  return w.wartosc;
}

function projekt(plik: string): Projekt {
  const w = wczytajTekst(readFileSync(new URL(plik, KATALOG), 'utf8'));
  if (!w.ok) throw new Error(`${plik}: ${w.blad.komunikat}`);
  return w.wartosc.projekt;
}

const raport = (p: Projekt, reguly: Zestaw, procedury: Zestaw) =>
  stronyRaportu({
    projekt: p,
    dataWydruku: DZIEN,
    ocena: ocenProjekt(p, reguly, DZIEN),
    wskazniki: porownajZPlanem(p),
    procedury: proceduryObiektow(p, procedury, DZIEN),
    lista: postepListy(listaKontrolna(), p),
  });

const teksty = (strony: readonly StronaRaportu[]) =>
  strony.flatMap((s) => s.prymitywy.flatMap((x) => (x.rodzaj === 'tekst' ? [x] : [])));

/** Przybliżona szerokość tekstu jak w `zawin` (0,6 wysokości na znak) — z zapasem. */
const wMarginesie = (strony: readonly StronaRaportu[]) =>
  teksty(strony).every((t) =>
    t.kotwica === 'lewo'
      ? t.pozycja[0] + t.tekst.length * t.rozmiar * 0.6 <= ARKUSZE.A4.szerokosc - MARGINES
      : true,
  );

describe('raport zgodności — wszystkie projekty wzorcowe (E5-02)', () => {
  it('jest co najmniej 50 projektów wzorcowych', () => {
    expect(WZORCE.length).toBeGreaterThanOrEqual(50);
  });

  it.each(WZORCE)('%s: pusty zestaw i fikcyjne zestawy — strony w marginesie', (plik) => {
    const p = projekt(plik);
    const pusty = raport(p, zestawAplikacji(), zestawProcedur());
    expect(pusty.length).toBeGreaterThanOrEqual(1);
    expect(teksty(pusty).some((t) => t.tekst.includes('NIE potwierdza zgodności'))).toBe(true);
    expect(wMarginesie(pusty)).toBe(true);
    const fikcyjny = raport(p, zestaw('zestaw-fikcyjny.json'), zestaw('procedury-fikcyjne.json'));
    expect(wMarginesie(fikcyjny)).toBe(true);
    for (const s of [...pusty, ...fikcyjny])
      for (const t of s.prymitywy.flatMap((x) => (x.rodzaj === 'tekst' ? [x] : [])))
        expect(t.pozycja[1]).toBeLessThanOrEqual(ARKUSZE.A4.wysokosc - MARGINES + 0.01);
  });

  it('PDF z rysunkiem i raportem: nagłówek %PDF, strony = 1 + strony raportu (wybrane wzorce)', async () => {
    for (const plik of WZORCE.filter((_, i) => i % 10 === 0)) {
      const p = projekt(plik);
      const uklad = dobierzUklad(obwiedniaRzutu(p));
      if (!uklad.ok) continue;
      const opis = opisRysunku(
        { projekt: p, zestaw: informacjaOZestawie(zestawAplikacji()), dataWydruku: DZIEN },
        uklad.wartosc,
      );
      const strony = raport(p, zestaw('zestaw-fikcyjny.json'), zestaw('procedury-fikcyjne.json'));
      const bajty = await zbudujPdf(opis, czcionki, strony);
      expect(new TextDecoder().decode(bajty.slice(0, 5))).toBe('%PDF-');
      const dok = await PDFDocument.load(bajty);
      expect(dok.getPageCount()).toBe(1 + strony.length);
      expect(dok.getPageCount()).toBeGreaterThanOrEqual(2);
    }
  }, 60_000);

  it('długa lista wyników łamie się na kolejne strony z numeracją', () => {
    const p = projekt('reguly-szambo-przy-studni.planer.json');
    const z = zestaw('zestaw-fikcyjny.json');
    const ocena = ocenProjekt(p, z, DZIEN);
    const wiele = { ...ocena, wyniki: Array.from({ length: 80 }, () => ocena.wyniki).flat() };
    const strony = stronyRaportu({
      projekt: p,
      dataWydruku: DZIEN,
      ocena: wiele,
      wskazniki: porownajZPlanem(p),
      procedury: null,
      lista: null,
    });
    expect(strony.length).toBeGreaterThan(1);
    const stopki = teksty(strony).filter((t) => t.tekst.startsWith('Raport zgodności — strona'));
    expect(stopki.map((t) => t.tekst)).toEqual(
      strony.map((_, i) => `Raport zgodności — strona ${i + 1} z ${strony.length}`),
    );
    expect(wMarginesie(strony)).toBe(true);
  });
});
