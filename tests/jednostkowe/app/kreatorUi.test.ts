import { describe, expect, it } from 'vitest';
import kreatorDane from '@dane/scenariusze/kreator-domu.json';
import { KreatorSchemat } from '@/gotowce/kreator';
import {
  STAN_KREATORA_POCZATKOWY,
  bledyBudzetu,
  odpowiedziZeStanu,
  pominBudzet,
  pominPytanie,
  ustawWybor,
  wybranaOpcja,
} from '@/app/kreatorUi';

const kreator = KreatorSchemat.parse(kreatorDane);
const pytanieWyboru = kreator.pytania.find((p) => p.opcje && p.opcje.length > 0);
if (!pytanieWyboru?.opcje?.[0]) throw new Error('kreator bez pytania z opcjami');
const pytanie = pytanieWyboru;
const opcja = pytanieWyboru.opcje[0].id;

describe('stan kreatora (E14-03c)', () => {
  it('wybranaOpcja: klucze prototypu nie dają wyboru', () => {
    const stan = STAN_KREATORA_POCZATKOWY;
    for (const klucz of ['__proto__', 'constructor', 'toString', 'hasOwnProperty']) {
      expect(wybranaOpcja(stan, klucz)).toBeUndefined();
    }
    expect(wybranaOpcja(ustawWybor(stan, pytanie.id, opcja), pytanie.id)).toBe(opcja);
  });

  it('ustawWybor z kluczem __proto__ nie zatruwa prototypu', () => {
    const stan = ustawWybor(STAN_KREATORA_POCZATKOWY, '__proto__', 'x');
    expect(({} as Record<string, unknown>)['x']).toBeUndefined();
    expect(wybranaOpcja(stan, 'constructor')).toBeUndefined();
  });

  it('pominPytanie usuwa tylko wybór tego pytania i nie zmienia stanu wejściowego', () => {
    const stan = ustawWybor(ustawWybor(STAN_KREATORA_POCZATKOWY, 'a', '1'), 'b', '2');
    const bez = pominPytanie(stan, 'a');
    expect(bez.wybory).toEqual({ b: '2' });
    expect(stan.wybory).toEqual({ a: '1', b: '2' });
    expect(pominPytanie(stan, 'nie-ma').wybory).toEqual(stan.wybory);
  });

  it('pominBudzet czyści oba pola i zostawia wybory', () => {
    const stan = { ...ustawWybor(STAN_KREATORA_POCZATKOWY, 'a', '1'), kwota: '10', stawka: '5' };
    expect(pominBudzet(stan)).toEqual({ ...stan, kwota: '', stawka: '' });
  });
});

describe('bledyBudzetu', () => {
  it('puste pola nie są błędem', () => {
    expect(bledyBudzetu({ kwota: '', stawka: '  ' })).toEqual({});
  });

  it('błędny zapis daje komunikat przy właściwym polu', () => {
    const b = bledyBudzetu({ kwota: 'abc', stawka: '-5' });
    expect(b.kwota).toBe('Niepoprawna kwota.');
    expect(b.stawka).toBe('Kwota nie może być ujemna.');
  });

  it('koszt 1 m² równy zero: komunikat przy polu', () => {
    for (const zero of ['0', '0,00', '0 zł']) {
      expect(bledyBudzetu({ kwota: '', stawka: zero }).stawka).toBe(
        'Koszt 1 m² musi być większy od zera.',
      );
    }
    expect(bledyBudzetu({ kwota: '0', stawka: '5000' })).toEqual({});
  });
});

describe('odpowiedziZeStanu', () => {
  it('pomija opcję spoza pytania, nieznane pytanie i opcję z innego pytania', () => {
    const stan = {
      ...STAN_KREATORA_POCZATKOWY,
      wybory: { [pytanie.id]: 'nie-ma-takiej-opcji', 'nieznane-pytanie': opcja },
    };
    expect(odpowiedziZeStanu(stan, kreator).wybory).toEqual({});
    const dobry = ustawWybor(STAN_KREATORA_POCZATKOWY, pytanie.id, opcja);
    expect(odpowiedziZeStanu(dobry, kreator).wybory).toEqual({ [pytanie.id]: opcja });
  });

  it('kwota poprawna trafia w groszach, błędna, pusta i zerowy koszt — pomijane', () => {
    const o = (kwota: string, stawka: string) =>
      odpowiedziZeStanu({ ...STAN_KREATORA_POCZATKOWY, kwota, stawka }, kreator);
    expect(o('500 000', '5000')).toMatchObject({ kwotaGr: 50_000_000, stawkaGrZaM2: 500_000 });
    const bledne = o('abc', 'x');
    expect(bledne).not.toHaveProperty('kwotaGr');
    expect(bledne).not.toHaveProperty('stawkaGrZaM2');
    const puste = o('', '  ');
    expect(puste).not.toHaveProperty('kwotaGr');
    expect(puste).not.toHaveProperty('stawkaGrZaM2');
    // Zerowy koszt 1 m² nie jest przekazywany jako odpowiedź (dzielenie przez zero).
    expect(o('100', '0')).not.toHaveProperty('stawkaGrZaM2');
    expect(o('0', '5000')).toMatchObject({ kwotaGr: 0, stawkaGrZaM2: 500_000 });
  });
});
