import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { podsumujProjekt, porownajWarianty } from '@/app/porownanieWariantow';
import { wczytajTekst } from '@/zapis/plik';

const wzor = (nazwa: string) => readFileSync(`tests/wzorcowe/${nazwa}`, 'utf8');
const projekt = (nazwa: string) => {
  const w = wczytajTekst(wzor(`${nazwa}.planer.json`));
  if (!w.ok) throw new Error(w.blad.komunikat);
  return w.wartosc.projekt;
};

const oczekiwane = JSON.parse(wzor('porownanie-wariantow.oczekiwane.json')) as {
  wiersze: Record<string, unknown>[];
};

describe('porównanie wariantów (E22-11b)', () => {
  const biezacy = podsumujProjekt(projekt('dom-pietrowy-pokoje-schody'));
  const wariant = podsumujProjekt(projekt('dom-3-kondygnacje'));

  it('para wzorcowa = ręczne porównanie', () => {
    const wiersze = porownajWarianty(biezacy, wariant);
    expect(wiersze.map((w) => w.klucz)).toEqual(oczekiwane.wiersze.map((w) => w.klucz));
    for (const [i, o] of oczekiwane.wiersze.entries()) {
      expect(wiersze[i], String(o.klucz)).toMatchObject(o);
    }
  });

  it('ten sam projekt: wszystkie różnice „bez zmian”, bez wiersza kosztu', () => {
    const wiersze = porownajWarianty(biezacy, biezacy);
    expect(wiersze.every((w) => w.roznica === 0 && w.roznicaTekst === 'bez zmian')).toBe(true);
    expect(wiersze.some((w) => w.klucz === 'koszt')).toBe(false);
  });

  it('koszt: wiersz tylko przy podanym koszcie, różnica ze znakiem U+2212', () => {
    const p = projekt('dom-pietrowy-pokoje-schody');
    const wiersze = porownajWarianty(podsumujProjekt(p, 1_000_000), podsumujProjekt(p, 750_050));
    const koszt = wiersze.find((w) => w.klucz === 'koszt');
    expect(koszt).toMatchObject({ roznica: -249_950 });
    expect(koszt?.roznicaTekst).toBe('−2 499,50 zł');
    expect(koszt?.biezacyTekst).toBe('10 000,00 zł');
  });

  it('koszt tylko po jednej stronie: „brak” i różnica „—”', () => {
    const p = projekt('dom-pietrowy-pokoje-schody');
    const koszt = porownajWarianty(podsumujProjekt(p, 500), podsumujProjekt(p)).find(
      (w) => w.klucz === 'koszt',
    );
    expect(koszt).toMatchObject({ wariantTekst: 'brak', roznicaTekst: '—', roznica: null });
  });
});
