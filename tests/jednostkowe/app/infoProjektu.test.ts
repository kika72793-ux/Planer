import { describe, expect, it } from 'vitest';
import { ostrzezenieEksportu } from '@/app/eksportRodo';
import {
  infoPoZmianie,
  nazwaDoPliku,
  nazwaPlikuProjektu,
  projektDoNaglowka,
  projektDoPliku,
  tytulKarty,
} from '@/app/infoProjektu';
import type { Projekt } from '@/projekt/schemat';

const site = (parcelId?: string) => ({ site: { parcelId } }) as Pick<Projekt, 'site'>;

describe('nazwaDoPliku (E21-06c)', () => {
  it('zamienia polskie znaki i znaki niedozwolone w nazwie pliku', () => {
    expect(nazwaDoPliku('Dom Żółć/Łódź — etap 2')).toBe('Dom_Zolc_Lodz_etap_2');
    expect(nazwaDoPliku('ąćęłńóśźż ĄĆĘŁŃÓŚŹŻ')).toBe('acelnoszz_ACELNOSZZ');
  });
  it('brak nazwy albo sama interpunkcja → null', () => {
    expect(nazwaDoPliku(undefined)).toBeNull();
    expect(nazwaDoPliku('  !!! ')).toBeNull();
  });
  it('nie zostawia ścieżek ani kropek na początku', () => {
    expect(nazwaDoPliku('../../etc/passwd')).toBe('etc_passwd');
    expect(nazwaDoPliku('..ukryty')).toBe('ukryty');
  });
});

describe('nazwy z projektu', () => {
  it('bez info — jak dotąd (numer działki albo null)', () => {
    expect(projektDoPliku(site('141201_1.0001.4769'))).toBe('141201_1.0001.4769');
    expect(projektDoNaglowka(site())).toBeNull();
  });
  it('z nazwą — transliteracja do pliku, pełna nazwa do nagłówka', () => {
    const p = { ...site('1.2'), info: { name: 'Dom Łukasza' } };
    expect(projektDoPliku(p)).toBe('Dom_Lukasza');
    expect(projektDoNaglowka(p)).toBe('Dom Łukasza');
  });
  it('nazwa pliku projektu', () => {
    const d = new Date('2026-11-23T12:00:00');
    expect(nazwaPlikuProjektu({ ...site('1.2'), info: { name: 'Mój dom' } } as Projekt, d)).toBe(
      'Moj_dom-2026-11-23.planer.json',
    );
    expect(nazwaPlikuProjektu(site('1.2') as Projekt, d)).toBe(
      'dzialka-1.2-2026-11-23.planer.json',
    );
  });
  it('tytuł karty', () => {
    expect(tytulKarty('Dom')).toBe('Dom — Planer Działki');
    expect(tytulKarty(undefined)).toBe('Planer Działki');
  });
});

describe('infoPoZmianie', () => {
  it('ustawia, obcina spacje, usuwa puste pole, ostatnie pole → null', () => {
    expect(infoPoZmianie(undefined, 'name', '  Dom ')).toEqual({ name: 'Dom' });
    expect(infoPoZmianie({ name: 'Dom', author: 'A' }, 'name', ' ')).toEqual({ author: 'A' });
    expect(infoPoZmianie({ name: 'Dom' }, 'name', '')).toBeNull();
    expect(infoPoZmianie(undefined, 'revision', '')).toBeNull();
  });
});

describe('ostrzezenieEksportu — info (E21-06c)', () => {
  const baza = { construction: undefined };
  it('bez info i bez historii — brak ostrzeżenia', () => {
    expect(ostrzezenieEksportu(baza)).toBeNull();
    expect(ostrzezenieEksportu({ ...baza, info: { name: 'Dom', revision: 'A' } })).toBeNull();
  });
  it('wymienia inwestora, adres i autora', () => {
    const t = ostrzezenieEksportu({
      ...baza,
      info: { name: 'Dom', investor: 'Jan', address: 'Ul. 1' },
    });
    expect(t).toContain('inwestor');
    expect(t).toContain('adres');
    expect(t).not.toContain('autor');
  });
  it('dane osobowe w historii po usunięciu z karty', () => {
    const t = ostrzezenieEksportu({
      ...baza,
      history: [
        {
          op: { type: 'setProjectInfo', info: { investor: 'Jan' } },
          time: 1,
        } as never,
      ],
    });
    expect(t).toContain('historii zmian');
  });
});
