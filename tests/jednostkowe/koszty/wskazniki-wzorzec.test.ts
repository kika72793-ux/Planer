import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { harmonogram } from '@/budowa/harmonogram';
import { wczytajProces } from '@/budowa/proces';
import { budzet } from '@/koszty/budzet';
import { schematCennika } from '@/koszty/cennik';
import { kosztorys } from '@/koszty/kosztorys';
import { przedmiar } from '@/koszty/przedmiar';
import { schematWariantow } from '@/koszty/warianty';
import {
  kosztStanu,
  porownajZeWskaznikiem,
  przyczynaBrakuPorownania,
  schematStanowBudowy,
  schematWskaznikow,
} from '@/koszty/wskazniki';
import { KATALOG_WZORCOW, katalogMebli, wczytajWzorzec } from './pomocnicze';

/*
 * E22-07a — porównanie ze wskaźnikami na wzorcu `kosztorys-dom-pietrowy`. Oczekiwane wyniki policzone
 * niezależnie skryptem `tests/wzorcowe/wskazniki-licz.py` (bez kodu aplikacji), na wskaźnikach FIKCYJNYCH.
 */

const NAZWA = 'kosztorys-dom-pietrowy';
const czytaj = (n: string): unknown => JSON.parse(readFileSync(`${KATALOG_WZORCOW}${n}`, 'utf8'));
interface Oczekiwane {
  dzien: string;
  powierzchniaMm2: number;
  stany: {
    stan: string;
    kosztGr: number | null;
    oczekiwanyGr: number | null;
    odchylenieBp: number | null;
    przyczyna: string | null;
  }[];
}
const oczek = czytaj('wskazniki.oczekiwane.json') as Oczekiwane;
const wskazniki = schematWskaznikow.parse(czytaj('wskazniki-fikcyjne.json'));
const stany = schematStanowBudowy.parse(
  JSON.parse(
    readFileSync(new URL('../../../dane/ceny/stany-budowy.json', import.meta.url), 'utf8'),
  ),
);
const projekt = wczytajWzorzec(NAZWA);
const cennik = schematCennika.parse(czytaj(`${NAZWA}.ceny-fikcyjne.json`));
const warianty = schematWariantow.parse(czytaj(`${NAZWA}.warianty-fikcyjne.json`));
const zalozenia = (czytaj(`${NAZWA}.oczekiwane.json`) as { przedmiar: { zalozenia: never } })
  .przedmiar.zalozenia;
const proces = await (async () => {
  const w = await wczytajProces(async () =>
    JSON.parse(readFileSync(new URL('../../../dane/budowa/proces.json', import.meta.url), 'utf8')),
  );
  if (!w.ok) throw new Error(w.blad.join());
  return w.wartosc;
})();
const pozycje = przedmiar(projekt, await katalogMebli(), zalozenia);
const k = kosztorys(pozycje, cennik, projekt, null, oczek.dzien, { warianty: warianty.grupy });
const b = budzet(k, projekt, proces, harmonogram(proces, projekt, oczek.dzien));
const powierzchnia = pozycje
  .filter((p) => p.element === 'posadzka' && p.klucz.startsWith('dom-1/'))
  .reduce((s, p) => s + (p.miary.poleMm2 ?? 0), 0);

describe('wskaźniki fikcyjne na wzorcu kosztorys-dom-pietrowy', () => {
  it('powierzchnia podstawy = oczekiwana', () => {
    expect(powierzchnia).toBe(oczek.powierzchniaMm2);
  });

  it.each(oczek.stany.map((s) => [s.stan, s] as const))('stan %s = wynik skryptu', (id, o) => {
    const koszt = kosztStanu(b, stany, id);
    expect(koszt).toBe(o.kosztGr);
    const wsk = wskazniki.wskazniki.find((w) => w.stan === id);
    const p = porownajZeWskaznikiem(koszt ?? 0, powierzchnia, wsk, oczek.dzien);
    if (o.przyczyna === null) {
      expect(p?.oczekiwanyGr).toBe(o.oczekiwanyGr);
      expect(p?.odchylenieBp).toBe(o.odchylenieBp);
      expect(przyczynaBrakuPorownania(powierzchnia, wsk, oczek.dzien)).toBeNull();
    } else {
      expect(p).toBeNull();
      expect(przyczynaBrakuPorownania(powierzchnia, wsk, oczek.dzien)?.przyczyna).toBe(o.przyczyna);
    }
  });

  it('bez wskaźników (dane produkcyjne) żaden stan nie ma porównania', () => {
    for (const s of stany.stany) {
      expect(porownajZeWskaznikiem(1, powierzchnia, undefined, oczek.dzien)).toBeNull();
      expect(przyczynaBrakuPorownania(powierzchnia, undefined, oczek.dzien)?.opis).toBe(
        'brak wskaźnika ze źródłem',
      );
      expect(s.id).toBeTruthy();
    }
  });
});
