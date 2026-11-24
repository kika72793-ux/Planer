import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { operacjaDodajSchody } from '@/app/schodyDomyslne';
import { zastosuj } from '@/projekt/operacje';
import type { Dom, Projekt } from '@/projekt/schemat';
import { maSchody } from '@/widok2d/schody2d';
import { schodyWidoku } from '@/widok2d/schodyWidoku';
import { wczytajTekst } from '@/zapis/plik';

// E13-03c: schody w rzucie 2D — wzorzec dom-3-kondygnacje (piwnica: proste, parter: L, piętro: brak).

const wzorzec = (): Projekt => {
  const w = wczytajTekst(
    readFileSync(new URL('../../wzorcowe/dom-3-kondygnacje.planer.json', import.meta.url), 'utf8'),
  );
  if (!w.ok) throw new Error('wzorzec');
  return w.wartosc.projekt;
};
const projekt = wzorzec();
const dom = projekt.objects.find((o) => o.id === 'dom-1') as Dom;

describe('schodyWidoku', () => {
  it('na parterze: schody parteru pełne, schody piwnicy tylko jako otwór w stropie', () => {
    const s = schodyWidoku(projekt, 'dom-1-parter');
    const parter = s.find((x) => x.klucz.id === 'schody-2');
    const piwnica = s.find((x) => x.klucz.id === 'schody-1');
    expect(parter?.aktywne).toBe(true);
    expect(parter?.stopnie.length).toBe(15); // 16 podniesień → 15 stopni w rzucie
    expect(parter?.linia).toHaveLength(3);
    expect(piwnica?.aktywne).toBe(false);
    expect(piwnica?.stopnie).toEqual([]);
    expect(piwnica?.obrys.length).toBeGreaterThanOrEqual(4);
  });
  it('współrzędne w układzie działki: schody piwnicy zaczynają się w pos domu + pos schodów', () => {
    const s = schodyWidoku(projekt, 'dom-1-piwnica').find((x) => x.klucz.id === 'schody-1');
    // pos domu (5000, 10000) + pos schodów (1000, 6000), bieg 13 stopni po 260 mm × szer. 900.
    const xs = s?.obrys.map((p) => p[0]) ?? [];
    expect([Math.min(...xs), Math.max(...xs)]).toEqual([6000, 6000 + 13 * 260]);
  });
  it('na piętrze: widać otwór schodów parteru, nie ma schodów piętra', () => {
    const s = schodyWidoku(projekt, 'dom-1-pietro');
    expect(s.map((x) => [x.klucz.id, x.aktywne])).toEqual([['schody-2', false]]);
  });
  it('maSchody: wzorzec tak, dom bez schodów nie', () => {
    expect(maSchody(projekt)).toBe(true);
    const bez = wczytajTekst(
      readFileSync(
        new URL('../../wzorcowe/pomieszczenia-prostokat-bez-scian.planer.json', import.meta.url),
        'utf8',
      ),
    );
    if (!bez.ok) throw new Error('wzorzec');
    expect(maSchody(bez.wartosc.projekt)).toBe(false);
  });
});

describe('operacjaDodajSchody', () => {
  it('piętro (najwyższa) — odmowa; parter — proste schody z poprawnym 2h+s', () => {
    expect(operacjaDodajSchody(dom, 'dom-1-pietro').ok).toBe(false);
    const w = operacjaDodajSchody(dom, 'dom-1-parter');
    if (!w.ok) throw new Error(w.blad);
    expect(w.wartosc.id).toBe('schody-3');
    const op = w.wartosc.op;
    if (op.type !== 'setStairs') throw new Error('typ');
    // H = 2700 + 300 = 3000 → 17 podniesień, h ≈ 176,5 → stopień 280 (2h + s ≈ 633).
    expect(op.stairs).toMatchObject({ kind: 'straight', risers: 17, going: 280, width: 1000 });
    expect(zastosuj(projekt, op).ok).toBe(true);
  });
});
