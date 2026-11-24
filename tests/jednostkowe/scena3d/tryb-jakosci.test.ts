import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  efektyPoziomu,
  NAJNIZSZY_POZIOM,
  profilJakosci,
  urzadzenieOgraniczone,
} from '@/scena3d/jakosc';
import {
  czyTrybJakosci,
  informacjaPoUtracie,
  KLUCZ_JAKOSCI_3D,
  OPCJE_JAKOSCI,
  opcjaTrybu,
  poziomDlaTrybu,
  tekstTrybu,
  trybPoUtracieKontekstu,
  trybZTekstu,
  wczytajTryb,
  zapiszTryb,
  type PamiecJakosci,
  type TrybJakosci,
} from '@/scena3d/trybJakosci';

/** Pamięć w mapie; `blad` — każda operacja rzuca (jak `SecurityError` albo przepełnienie). */
function pamiec(poczatek: Record<string, string> = {}, blad = false) {
  const dane = new Map(Object.entries(poczatek));
  const p: PamiecJakosci = {
    getItem(klucz) {
      if (blad) throw new Error('brak dostępu');
      return dane.get(klucz) ?? null;
    },
    setItem(klucz, wartosc) {
      if (blad) throw new Error('brak dostępu');
      dane.set(klucz, wartosc);
    },
  };
  return { p, dane };
}

describe('tryby jakości (E9-03b)', () => {
  it('lista: Auto i po jednej opcji na każdy poziom tabeli, w kolejności od najwyższej jakości', () => {
    expect(OPCJE_JAKOSCI.map((o) => o.nazwa)).toEqual([
      'Auto',
      'Ultra',
      'Wysoka',
      'Średnia',
      'Niska',
      'Oszczędna',
    ]);
    expect(OPCJE_JAKOSCI.map((o) => o.tryb)).toEqual(['auto', 0, 1, 2, 3, 4]);
    // Tryby stałe pokrywają dokładnie poziomy z tabeli (typ `TrybJakosci` jest wypisany ręcznie).
    expect(OPCJE_JAKOSCI.filter((o) => o.tryb !== 'auto')).toHaveLength(NAJNIZSZY_POZIOM + 1);
  });

  it('każda opcja ma jednoliniowy opis po polsku (bez nowych linii, rozsądnej długości)', () => {
    for (const o of OPCJE_JAKOSCI) {
      expect(o.opis, o.nazwa).toMatch(/\S/);
      expect(o.opis, o.nazwa).not.toContain('\n');
      expect(o.opis.length, o.nazwa).toBeLessThanOrEqual(48);
    }
  });

  it('czyTrybJakosci: auto i całkowite 0…4; reszta nie', () => {
    for (const t of ['auto', 0, 1, 2, 3, 4]) expect(czyTrybJakosci(t), String(t)).toBe(true);
    for (const t of [-1, 5, 1.5, NaN, '1', 'Auto', null, undefined, {}]) {
      expect(czyTrybJakosci(t), String(t)).toBe(false);
    }
  });

  it('tekst ↔ tryb: pełny obieg; złe wartości → auto', () => {
    for (const o of OPCJE_JAKOSCI) expect(trybZTekstu(tekstTrybu(o.tryb))).toBe(o.tryb);
    for (const zle of [null, '', 'ultra', '5', '9', '-1', '1.5', '01', ' 1', '1 ', 'AUTO', 'NaN']) {
      expect(trybZTekstu(zle), `„${zle}”`).toBe('auto');
    }
  });

  it('opcjaTrybu zwraca opcję o tym trybie', () => {
    for (const o of OPCJE_JAKOSCI) expect(opcjaTrybu(o.tryb)).toBe(o);
  });

  it('poziomDlaTrybu: stały poziom albo poziom startowy profilu', () => {
    for (const dotyk of [false, true]) {
      const start = profilJakosci(dotyk).poziomStartowy;
      expect(poziomDlaTrybu('auto', start)).toBe(start);
      for (let p = 0; p <= NAJNIZSZY_POZIOM; p++) {
        expect(poziomDlaTrybu(p as TrybJakosci, start)).toBe(p);
      }
    }
  });

  it('localStorage: brak wpisu, zły wpis, wyjątek albo brak pamięci → auto', () => {
    expect(wczytajTryb(pamiec().p)).toBe('auto');
    expect(wczytajTryb(pamiec({ [KLUCZ_JAKOSCI_3D]: 'nic' }).p)).toBe('auto');
    expect(wczytajTryb(pamiec({}, true).p)).toBe('auto');
    expect(wczytajTryb(undefined)).toBe('auto');
  });

  it('klucz i format zapisu: planer-dzialki-jakosc-3d = auto | 0…4', () => {
    expect(KLUCZ_JAKOSCI_3D).toBe('planer-dzialki-jakosc-3d');
    const { p, dane } = pamiec();
    expect(zapiszTryb(p, 3)).toBe(true);
    expect(dane.get(KLUCZ_JAKOSCI_3D)).toBe('3');
    expect(wczytajTryb(p)).toBe(3);
    expect(zapiszTryb(p, 'auto')).toBe(true);
    expect(dane.get(KLUCZ_JAKOSCI_3D)).toBe('auto');
    expect(wczytajTryb(p)).toBe('auto');
  });

  it('zapis bez pamięci albo z wyjątkiem → false, bez wyjątku', () => {
    expect(zapiszTryb(undefined, 2)).toBe(false);
    expect(zapiszTryb(pamiec({}, true).p, 2)).toBe(false);
  });

  it('własność: zapis i odczyt każdego trybu zwraca ten sam tryb', () => {
    fc.assert(
      fc.property(fc.constantFrom(...OPCJE_JAKOSCI.map((o) => o.tryb)), (tryb) => {
        const { p } = pamiec();
        zapiszTryb(p, tryb);
        expect(wczytajTryb(p)).toBe(tryb);
      }),
    );
  });
});

describe('urzadzenieOgraniczone: pierwszeństwo ?efekty= > wybór ręczny > urządzenie', () => {
  const wejscia = [false, true];
  it('tryb Auto: decyduje urządzenie (telefon albo render programowy → ograniczone)', () => {
    for (const dotyk of wejscia) {
      for (const programowy of wejscia) {
        expect(
          urzadzenieOgraniczone({ dotyk, programowy, wymuszenie: null, reczny: false }),
          `dotyk ${dotyk}, programowy ${programowy}`,
        ).toBe(dotyk || programowy);
      }
    }
  });

  it('wybór ręczny: urządzenie nie jest ograniczone (telefon i render programowy dostają łańcuch)', () => {
    for (const dotyk of wejscia) {
      for (const programowy of wejscia) {
        expect(urzadzenieOgraniczone({ dotyk, programowy, wymuszenie: null, reczny: true })).toBe(
          false,
        );
      }
    }
    // Ultra i Wysoka wybrane ręcznie na telefonie → łańcuch zgodny z tabelą poziomów.
    expect(efektyPoziomu(0, false).lancuch).toBe(true);
    expect(efektyPoziomu(1, false).lancuch).toBe(true);
  });

  it('?efekty= ma pierwszeństwo przed wyborem ręcznym i urządzeniem', () => {
    for (const dotyk of wejscia) {
      for (const programowy of wejscia) {
        for (const reczny of wejscia) {
          expect(urzadzenieOgraniczone({ dotyk, programowy, wymuszenie: true, reczny })).toBe(
            false,
          );
          expect(urzadzenieOgraniczone({ dotyk, programowy, wymuszenie: false, reczny })).toBe(
            true,
          );
        }
      }
    }
  });
});

describe('utrata kontekstu grafiki a tryb jakości', () => {
  it('ręczne Ultra schodzi o poziom (Wysoka); pozostałe tryby bez zmiany', () => {
    expect(trybPoUtracieKontekstu(0)).toBe(1);
    for (const tryb of ['auto', 1, 2, 3, 4] as const) {
      expect(trybPoUtracieKontekstu(tryb), String(tryb)).toBeNull();
    }
  });

  it('niższy tryb jest prawidłowy, a zapamiętany wybór (Ultra) zostaje', () => {
    const { p, dane } = pamiec({ [KLUCZ_JAKOSCI_3D]: '0' });
    const nizszy = trybPoUtracieKontekstu(wczytajTryb(p));
    expect(nizszy !== null && czyTrybJakosci(nizszy)).toBe(true);
    // Funkcja niczego nie zapisuje — zmiana obowiązuje tylko w stanie sceny (sesja).
    expect(dane.get(KLUCZ_JAKOSCI_3D)).toBe('0');
    expect(wczytajTryb(p)).toBe(0);
  });

  it('informacja to jedno zdanie z nazwą nowego trybu', () => {
    const tekst = informacjaPoUtracie(1);
    expect(tekst).toContain('Ultra');
    expect(tekst).toContain(opcjaTrybu(1).nazwa);
    expect(tekst.match(/[.!?]/g)).toHaveLength(1);
  });
});
