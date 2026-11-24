import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { KatalogGotowcowSchemat } from '@/gotowce/katalog';
import {
  MAKS_PROPOZYCJI_KREATORA,
  dobierzUklady,
  wczytajKreator,
  type Kreator,
  type OdpowiedziKreatora,
} from '@/gotowce/kreator';

/* E14-03b — dane pytań kreatora (`dane/scenariusze/kreator-domu.json`) na prawdziwym katalogu. */

const plik = (s: string) => fileURLToPath(new URL(s, import.meta.url));
const katalog = KatalogGotowcowSchemat.parse(
  JSON.parse(readFileSync(plik('../../../dane/gotowce/katalog.json'), 'utf8')),
);
const kreator: Kreator = await wczytajKreator(async () => ({
  default: JSON.parse(readFileSync(plik('../../../dane/scenariusze/kreator-domu.json'), 'utf8')),
}));

const teksty = kreator.pytania.flatMap((p) => [
  { gdzie: `${p.id}.tresc`, t: p.tresc, maks: 80 },
  ...(p.pomoc ? [{ gdzie: `${p.id}.pomoc`, t: p.pomoc, maks: 220 }] : []),
  ...(p.opcje ?? []).map((o) => ({ gdzie: `${p.id}.${o.id}`, t: o.etykieta, maks: 45 })),
]);

/** Wszystkie kombinacje wyborów, z „pominięciem” pytania (brak odpowiedzi) włącznie. */
function kombinacje(): Record<string, string>[] {
  let wynik: Record<string, string>[] = [{}];
  for (const p of kreator.pytania) {
    if (p.rodzaj !== 'wybor') continue;
    const nowe: Record<string, string>[] = [];
    for (const w of wynik) {
      nowe.push(w);
      for (const o of p.opcje ?? []) nowe.push({ ...w, [p.id]: o.id });
    }
    wynik = nowe;
  }
  return wynik;
}

describe('kreator-domu.json', () => {
  it('ma co najwyżej jedno pytanie o kwotę i unikalne id (schemat 03a)', () => {
    expect(kreator.pytania.length).toBeLessThanOrEqual(6);
    expect(kreator.pytania.filter((p) => p.rodzaj === 'kwota')).toHaveLength(1);
    expect(kreator.zweryfikowane).toBe(false);
  });

  it('pytanie o osoby jest podpowiedzią, nie normą', () => {
    const p = kreator.pytania.find((x) => x.id === 'osoby');
    expect(p?.pomoc).toMatch(/podpowiedź, nie norma/);
  });

  it('kryteria sypialni z poprawną odmianą („1 sypialnia”, „2 sypialnie”, „5 sypialni”)', () => {
    const opisy = new Set<string>();
    for (const k of kombinacje()) {
      const w = dobierzUklady(katalog, kreator, { wybory: k }, null);
      for (const pr of w.propozycje)
        for (const o of [...pr.spelnia, ...pr.niespelnia]) opisy.add(o);
    }
    const sypialnie = [...opisy].filter((o) => /sypialni/.test(o));
    expect(sypialnie.length).toBeGreaterThan(0);
    for (const o of sypialnie) expect(o).not.toMatch(/\b[2-4] sypialni\b|\b1 sypialni\b/);
  });

  it('każda opcja z kryteriami jest spełnialna przez co najmniej jeden układ', () => {
    for (const p of kreator.pytania)
      for (const o of p.opcje ?? []) {
        const w = dobierzUklady(katalog, kreator, { wybory: { [p.id]: o.id } }, null);
        const najlepszy = w.propozycje[0];
        expect(najlepszy?.niespelnia, `${p.id}/${o.id}`).toEqual([]);
      }
  });

  it('teksty: bez cyfr, znaków „zł” „%” „PLN”, słowa „przepis” bez „nie”, rozsądna długość', () => {
    for (const { gdzie, t, maks } of teksty) {
      expect(t.length, gdzie).toBeLessThanOrEqual(maks);
      expect(t, gdzie).not.toMatch(/\d/);
      expect(t, gdzie).not.toMatch(/zł|%|PLN/i);
      if (/przepis/i.test(t)) expect(t, gdzie).toMatch(/\bnie\b/i);
    }
  });

  it('każda kombinacja odpowiedzi daje trzy propozycje z niepustym „dlaczego”', () => {
    const wszystkie = kombinacje();
    expect(wszystkie.length).toBeGreaterThan(100);
    const budzety: Partial<OdpowiedziKreatora>[] = [
      {},
      { kwotaGr: 50_000_000, stawkaGrZaM2: 500_000 },
      { kwotaGr: 10_000_000, stawkaGrZaM2: 500_000 },
      { kwotaGr: 50_000_000 },
    ];
    for (const wybory of wszystkie)
      for (const b of budzety) {
        const w = dobierzUklady(katalog, kreator, { wybory, ...b }, null);
        const klucz = JSON.stringify({ wybory, ...b });
        expect(w.propozycje, klucz).toHaveLength(MAKS_PROPOZYCJI_KREATORA);
        expect(new Set(w.propozycje.map((x) => x.id)).size, klucz).toBe(w.propozycje.length);
        for (const x of w.propozycje) expect(x.dlaczego.trim().length, klucz).toBeGreaterThan(0);
      }
  });
});
