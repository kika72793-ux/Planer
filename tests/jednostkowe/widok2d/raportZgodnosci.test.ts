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
import fontkit from '@pdf-lib/fontkit';
import {
  ARKUSZE,
  MARGINES,
  PUNKTOW_NA_MM,
  dobierzUklad,
  obwiedniaRzutu,
  opisRysunku,
} from '@/widok2d/eksportPdf';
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

/** Szerokość tekstu z metryk Roboto (łacińska + rozszerzona, jak `odcinki` w pdf.ts), mm. */
const POLSKIE = /[ąćęłńśźżĄĆĘŁŃŚŹŻ]/;
const metryki = (async () => {
  const dok = await PDFDocument.create();
  dok.registerFontkit(fontkit);
  return {
    lac: await dok.embedFont(czcionki.lacinska),
    ext: await dok.embedFont(czcionki.rozszerzona),
  };
})();
/** Odcinki tekstu tą samą czcionką (jak `odcinki` w pdf.ts) — mierzone w całości, nie znak po znaku. */
const zmierzone = new Map<string, number>();
async function szerokoscMm(tekst: string, rozmiarMm: number): Promise<number> {
  const klucz = `${rozmiarMm}|${tekst}`;
  const znana = zmierzone.get(klucz);
  if (znana !== undefined) return znana;
  const { lac, ext } = await metryki;
  const pt = rozmiarMm * PUNKTOW_NA_MM;
  let w = 0;
  for (const kawalek of tekst.match(/[ąćęłńśźżĄĆĘŁŃŚŹŻ]+|[^ąćęłńśźżĄĆĘŁŃŚŹŻ]+/g) ?? [])
    w += (POLSKIE.test(kawalek) ? ext : lac).widthOfTextAtSize(kawalek, pt);
  zmierzone.set(klucz, w / PUNKTOW_NA_MM);
  return w / PUNKTOW_NA_MM;
}
const PRAWA = ARKUSZE.A4.szerokosc - MARGINES;
const DOL_TRESCI = ARKUSZE.A4.wysokosc - MARGINES - 8;
const STOPKA = 'Raport zgodności — strona';

/** Każdy tekst w poziomie mieści się do prawego marginesu, a w pionie — nad stopką. */
async function wMarginesie(strony: readonly StronaRaportu[]): Promise<boolean> {
  for (const t of teksty(strony)) {
    const szer = await szerokoscMm(t.tekst, t.rozmiar);
    const x0 = t.kotwica === 'lewo' ? t.pozycja[0] : t.pozycja[0] - szer / 2;
    if (x0 + szer > PRAWA + 0.01) return false;
    const dol = t.tekst.startsWith(STOPKA) ? ARKUSZE.A4.wysokosc : DOL_TRESCI;
    if (t.pozycja[1] + 0.5 * t.rozmiar > dol + 0.01) return false;
  }
  return true;
}

describe('raport zgodności — wszystkie projekty wzorcowe (E5-02)', () => {
  it('jest co najmniej 50 projektów wzorcowych', () => {
    expect(WZORCE.length).toBeGreaterThanOrEqual(50);
  });

  it.each(WZORCE)('%s: pusty zestaw i fikcyjne zestawy — strony w marginesie', async (plik) => {
    const p = projekt(plik);
    const pusty = raport(p, zestawAplikacji(), zestawProcedur());
    expect(pusty.length).toBeGreaterThanOrEqual(1);
    expect(teksty(pusty).some((t) => t.tekst.includes('NIE potwierdza zgodności'))).toBe(true);
    expect(await wMarginesie(pusty)).toBe(true);
    const fikcyjny = raport(p, zestaw('zestaw-fikcyjny.json'), zestaw('procedury-fikcyjne.json'));
    expect(await wMarginesie(fikcyjny)).toBe(true);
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

  it('bez identyfikatorów obiektów i bez „Działka: —” (E23-26)', () => {
    const p = projekt('reguly-szambo-przy-studni.planer.json');
    const t = teksty(raport(p, zestaw('zestaw-fikcyjny.json'), zestaw('procedury-fikcyjne.json')))
      .map((x) => x.tekst)
      .join('\n');
    for (const o of p.objects) expect(t).not.toContain(o.id);
    expect(t).not.toContain('Działka: —');
    expect(t).toMatch(/Działka: .+\. Data raportu/);
  });

  it('długa lista wyników łamie się na kolejne strony z numeracją', async () => {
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
    expect(await wMarginesie(strony)).toBe(true);
  });
});

describe('zawin — długie słowa (recenzja E5-02)', () => {
  it('słowo dłuższe niż wiersz jest cięte i mieści się w marginesie', async () => {
    const p = projekt('reguly-szambo-przy-studni.planer.json');
    const ocena = ocenProjekt(p, zestaw('zestaw-fikcyjny.json'), DZIEN);
    const dlugie = 'https://przyklad.test/' + 'WWWWWWWWWW'.repeat(20);
    const z = {
      ...ocena,
      wyniki: ocena.wyniki.map((w) => ({ ...w, podstawa: { ...w.podstawa, cytat: dlugie } })),
    };
    const strony = stronyRaportu({
      projekt: p,
      dataWydruku: DZIEN,
      ocena: z,
      wskazniki: [],
      procedury: null,
      lista: null,
    });
    expect(await wMarginesie(strony)).toBe(true);
  });
});
