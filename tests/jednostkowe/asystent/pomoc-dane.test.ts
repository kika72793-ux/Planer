import { readFileSync, statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import indeksSurowy from '@dane/poradniki/indeks.json';
import slownikSurowy from '@dane/poradniki/slownik.json';
import { coDalej, odczytajWskazowki } from '@/asystent/coDalej';
import { PANELE, brakujacePanele, odczytajPomoc, pomocPanelu } from '@/asystent/pomoc';
import { bledyTresci, PROJEKTY, projekt } from './wspolne';

const czytaj = (n: string): unknown =>
  JSON.parse(readFileSync(`dane/scenariusze/${n}.json`, 'utf8'));
const p = odczytajPomoc(czytaj('pomoc-paneli'));
const c = odczytajWskazowki(czytaj('co-dalej'));
if (!p.ok || !c.ok) throw new Error('pliki pomocy nie przechodzą schematu');
const pomoc = p.wartosc;
const wskazowki = c.wartosc.wskazowki;

const hasla = new Set((slownikSurowy as { hasla: { id: string }[] }).hasla.map((h) => h.id));
const widoczne = new Set(
  (indeksSurowy as { poradniki: { slug: string; status: string }[] }).poradniki
    .filter((x) => x.status === 'do-recenzji' || x.status === 'gotowy')
    .map((x) => x.slug),
);

describe('pomoc paneli (dane)', () => {
  it('każdy panel z PANELE ma dokładnie jeden wpis, bez nadmiarowych', () => {
    expect(brakujacePanele(pomoc)).toEqual([]);
    expect(pomoc.panele).toHaveLength(PANELE.length);
    for (const id of PANELE) expect(pomocPanelu(pomoc, id)?.panel).toBe(id);
  });
  it('treść: reguły z src/wiedza, brak cyfr, krótkie zdania', () => {
    for (const w of pomoc.panele) {
      const teksty = [w.tytul, w.krotko, ...(w.jak ?? [])];
      for (const t of teksty) expect(bledyTresci(w.panel, t), `${w.panel}: ${t}`).toEqual([]);
    }
  });
  it('pojęcia ∈ słownik, poradniki widoczne', () => {
    for (const w of pomoc.panele) {
      for (const x of w.pojecia ?? []) expect(hasla.has(x), `${w.panel}: ${x}`).toBe(true);
      if (w.poradnik !== undefined) expect(widoczne.has(w.poradnik), w.poradnik).toBe(true);
    }
  });
  it('bez odwołań do przepisów w tej wersji (przepisy tylko przez reguly/)', () => {
    for (const w of pomoc.panele) expect(w.odwolania ?? []).toEqual([]);
  });
});

describe('wskazówki „co dalej?” (dane)', () => {
  it('co najmniej 12 wskazówek, unikalne id', () => {
    expect(wskazowki.length).toBeGreaterThanOrEqual(12);
    expect(new Set(wskazowki.map((w) => w.id)).size).toBe(wskazowki.length);
  });
  it('treść bez cyfr; cele: panel ∈ PANELE (schemat), poradnik widoczny', () => {
    for (const w of wskazowki) {
      expect(bledyTresci(w.id, w.tekst), w.id).toEqual([]);
      if (w.cel.rodzaj === 'poradnik') expect(widoczne.has(w.cel.slug), w.id).toBe(true);
      if (w.cel.rodzaj === 'panel') expect(PANELE).toContain(w.cel.panel);
    }
  });
  it.each(Object.keys(PROJEKTY))('projekt %s ma co najmniej jedną wskazówkę', (nazwa) => {
    for (const o of [0, 3]) {
      const w = coDalej(projekt(nazwa), wskazowki, { ostrzezeniaRegul: o });
      expect(w.length, `${nazwa} / ostrzeżenia ${String(o)}`).toBeGreaterThanOrEqual(1);
      expect(w.length).toBeLessThanOrEqual(3);
    }
  });
  it('oba pliki razem ≤ 24 kB', () => {
    const razem =
      statSync('dane/scenariusze/pomoc-paneli.json').size +
      statSync('dane/scenariusze/co-dalej.json').size;
    expect(razem).toBeLessThanOrEqual(24 * 1024);
  });
});

describe('wskazówki list i ustawień (E21-05c)', () => {
  const dom = projekt('dom-bez-planu');
  const wId = (k: Parameters<typeof coDalej>[2]) =>
    coDalej(dom, wskazowki, k, 100).map((x) => x.id);
  it('„Odhaczaj, co już zrobione”: zestaw Pełny, przy domu i bez checks', () => {
    expect(wId({ ostrzezeniaRegul: 0, zestaw: 'pelny' })).toContain('odhaczaj-zrobione');
    expect(wId({ ostrzezeniaRegul: 0, zestaw: 'prosty' })).not.toContain('odhaczaj-zrobione');
    expect(wId({ ostrzezeniaRegul: 0 })).not.toContain('odhaczaj-zrobione');
    const zChecks = { ...dom, checks: { state: {}, custom: [] } };
    const k = { ostrzezeniaRegul: 0, zestaw: 'pelny' } as const;
    expect(coDalej(zChecks, wskazowki, k, 100).map((x) => x.id)).not.toContain('odhaczaj-zrobione');
  });
  it('„Dopasuj aplikację do siebie”: tylko przy domu i bez zapisanej preferencji, na końcu', () => {
    const k = { ostrzezeniaRegul: 0, zestaw: 'pelny' } as const;
    expect(wId(k)).not.toContain('dopasuj-aplikacje');
    expect(wId({ ...k, zestawZapisany: true })).not.toContain('dopasuj-aplikacje');
    const z = wId({ ...k, zestawZapisany: false });
    expect(z[z.length - 1]).toBe('dopasuj-aplikacje');
  });
  it('pomoc panelów „listy” i „ustawienia” istnieje', () => {
    for (const id of ['listy', 'ustawienia']) expect(pomocPanelu(pomoc, id)?.panel).toBe(id);
  });
});
