import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { ARCHITEKTURA_PELNA } from '@/scena3d/jakosc';
import { siatkaObiektu } from '@/scena3d/modele';
import type { WidokBudowy } from '@/budowa/model3dWCzasie';
import type { Punkt } from '@/geometria/odcinki';
import type { ObiektTypu } from '@/projekt/obiekty';
import { wykonczeniaDomu } from '@/scena3d/wykonczenia3d';
import { wczytajTekst } from '@/zapis/plik';

/*
 * E22-08b: scena rysuje widok „wg list” (E22-08a) tak jak widok „na dzień” — części siatki domu = części
 * widoku, a kondygnacja muru piętra dokłada wysokość. Oczekiwania z `model-wg-list.oczekiwane.json`.
 */

const KATALOG = fileURLToPath(new URL('../../wzorcowe/', import.meta.url));
const w = wczytajTekst(readFileSync(`${KATALOG}listy-dom-pietrowy.planer.json`, 'utf8'));
if (!w.ok) throw new Error(w.blad.komunikat);
const projekt = w.wartosc.projekt;
const dom = projekt.objects.find((o) => o.type === 'house') as ObiektTypu<'house'>;
const SRODEK: Punkt = [0, 0];
const wykonczenia = wykonczeniaDomu(dom, projekt.objects);
const scenariusze = (
  JSON.parse(readFileSync(`${KATALOG}model-wg-list.oczekiwane.json`, 'utf8')) as {
    scenariusze: { nazwa: string; widok: WidokBudowy }[];
  }
).scenariusze;

const siatka = (widok: WidokBudowy) =>
  siatkaObiektu(dom, SRODEK, ARCHITEKTURA_PELNA, { wykonczenia, budowa: { widok } });
const czesci = (widok: WidokBudowy) =>
  siatka(widok)
    .czesci.filter((c) => c.liczba > 0)
    .map((c) => c.nazwa);

describe('scena z widoku wg list', () => {
  for (const s of scenariusze) {
    it(`${s.nazwa}: części siatki domu ⊂ części widoku, a części domu z widoku są narysowane`, () => {
      const nazwy = czesci(s.widok);
      for (const c of nazwy) expect(s.widok.czesci, c).toContain(c);
      if (s.widok.czesci.includes('fundamenty')) expect(nazwy).toContain('fundamenty');
      if (s.widok.czesci.includes('sciany')) expect(nazwy).toContain('sciany');
      else expect(nazwy).not.toContain('sciany');
    });
  }

  it('druga kondygnacja murów dokłada wysokość bryły', () => {
    const wysokosc = (n: string) => {
      const s = scenariusze.find((x) => x.nazwa === n);
      if (!s) throw new Error(n);
      const poz = siatka(s.widok).pozycje;
      let max = -Infinity;
      for (let i = 1; i < poz.length; i += 3) max = Math.max(max, poz[i] as number);
      return max;
    };
    expect(wysokosc('pietro')).toBeGreaterThan(wysokosc('pietro-bez-jednego-punktu'));
  });
});
