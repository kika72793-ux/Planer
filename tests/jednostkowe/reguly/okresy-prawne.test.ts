import { describe, expect, it } from 'vitest';
import kc from '@reguly-dane/KC.json';
import pb from '@reguly-dane/PB-procedury.json';
import pit from '@reguly-dane/PIT-ulgi.json';
import vat from '@reguly-dane/VAT.json';
import wt from '@reguly-dane/WT-2024.json';
import { KIERUNEK_PROGU, OPIS_RODZAJU } from '@/reguly/rodzaje';
import type { Zestaw } from '@/reguly/schemat';
import { informacjaOZestawie, wczytajZestaw } from '@/reguly/zestaw';

// E21-03d: terminy i progi używane przez listy kontrolne — wpisy „doUzupelnienia” bez liczb.
function wczytaj(surowe: unknown): Zestaw {
  const w = wczytajZestaw(surowe);
  if (!w.ok) throw new Error(w.blad.join('\n'));
  return w.wartosc;
}

const KLUCZE_KC = [
  'kc-roboty-budowlane-umowa',
  'kc-roboty-budowlane-wynagrodzenie',
  'kc-roboty-budowlane-odbior',
  'kc-roboty-budowlane-podwykonawcy',
  'kc-kary-umowne',
  'kc-rekojmia-okres',
  'kc-rekojmia-roboty-budowlane',
  'kc-gwarancja-jakosci',
];
const KLUCZE_PIT = [
  'pit-ulga-mieszkaniowa',
  'pit-ulga-termomodernizacyjna',
  'pit-ulga-termomodernizacyjna-okres',
];
const KLUCZE_PB_NOWE = [
  'pb-przeglad-roczny-budynku',
  'pb-przeglad-piecioletni-budynku',
  'pb-przeglad-kominiarski',
  'pb-przeglad-gazowy',
  'pb-przeglad-elektryczny',
  'pb-edb-obowiazek-data',
  'pb-zakonczenie-budowy-sciezka',
];

const ZESTAW_KC = wczytaj(kc);
const ZESTAW_PIT = wczytaj(pit);
const ZESTAW_PB = wczytaj(pb);

function surowy(doUzupelnienia: unknown[], reguly: unknown[] = []): Record<string, unknown> {
  return {
    id: 'TEST',
    nazwa: 'Zestaw próbny',
    wersja: '0.0.1',
    stanPrawnyNa: null,
    tekstyJednolite: [],
    doUzupelnienia,
    reguly,
  };
}
const wpis = (zmiany: Record<string, unknown> = {}) => ({
  klucz: 'okres-probny',
  opis: 'Okres próbny do wpisania z tekstu jednolitego',
  zadanie: 'E21-03d',
  rodzaj: 'okres-prawny',
  progiDoWpisania: [{ nazwa: 'okres-lata', jednostka: 'lata' }],
  ...zmiany,
});
const bledy = (s: unknown): string => {
  const w = wczytajZestaw(s);
  return w.ok ? '' : w.blad.join('\n');
};

describe('schemat: okresy prawne (lata, miesiące)', () => {
  it('wpis z progiem w latach i w miesiącach przechodzi; pole rozbieżności opcjonalne', () => {
    expect(bledy(surowy([wpis()]))).toBe('');
    expect(
      bledy(
        surowy([
          wpis({
            progiDoWpisania: [{ nazwa: 'okres-miesiace', jednostka: 'miesiace' }],
            rozbieznosc: 'Źródła podają różne okresy',
          }),
        ]),
      ),
    ).toBe('');
  });

  it('jednostka niezgodna z nazwą progu albo pusta rozbieżność jest odrzucona', () => {
    expect(
      bledy(surowy([wpis({ progiDoWpisania: [{ nazwa: 'okres-lata', jednostka: 'dni' }] })])),
    ).toContain('doUzupelnienia.0.progiDoWpisania.0');
    expect(bledy(surowy([wpis({ rozbieznosc: '  ' })]))).toContain('doUzupelnienia.0.rozbieznosc');
  });

  it('reguła „okres-prawny”: całkowita wartość ≥ 0, dokładnie jeden próg; ułamek i minus odrzucone', () => {
    const regula = (progi: unknown[]) => ({
      id: 'okres-1',
      klucz: 'okres-probny',
      nazwa: 'Okres próbny',
      rodzaj: 'okres-prawny',
      akt: { publikator: 'Dz.U.', rok: 2000, pozycja: 1, tytul: 'Akt fikcyjny' },
      jednostka: { artykul: '1' },
      cytat: 'Fikcyjny cytat do testu schematu.',
      progi,
      obowiazujeOd: '2000-01-01',
      obowiazujeDo: null,
      weryfikacja: { status: 'niezweryfikowana' },
    });
    expect(
      bledy(surowy([], [regula([{ nazwa: 'okres-lata', wartosc: 3, jednostka: 'lata' }])])),
    ).toBe('');
    expect(
      bledy(surowy([], [regula([{ nazwa: 'okres-lata', wartosc: 2.5, jednostka: 'lata' }])])),
    ).not.toBe('');
    expect(
      bledy(surowy([], [regula([{ nazwa: 'okres-lata', wartosc: -1, jednostka: 'lata' }])])),
    ).not.toBe('');
    expect(bledy(surowy([], [regula([])]))).toContain('dokładnie jeden próg');
    expect(
      bledy(
        surowy(
          [],
          [
            regula([
              { nazwa: 'okres-lata', wartosc: 1, jednostka: 'lata' },
              { nazwa: 'okres-miesiace', wartosc: 1, jednostka: 'miesiace' },
            ]),
          ],
        ),
      ),
    ).toContain('dokładnie jeden próg');
  });

  it('każdy próg rodzaju „okres-prawny” ma kierunek', () => {
    for (const nazwa of Object.keys(OPIS_RODZAJU['okres-prawny'].progiOpcjonalne ?? {})) {
      expect(KIERUNEK_PROGU[nazwa], nazwa).toBeDefined();
    }
  });
});

describe('dane: KC, PIT-ulgi i nowe klucze PB-procedury', () => {
  it('KC i PIT-ulgi: dokładnie klucze z planu, unikalne, bez reguł, bez daty stanu prawnego', () => {
    expect(ZESTAW_KC.id).toBe('KC');
    expect(ZESTAW_PIT.id).toBe('PIT-ULGI');
    expect(ZESTAW_KC.doUzupelnienia.map((d) => d.klucz)).toEqual(KLUCZE_KC);
    expect(ZESTAW_PIT.doUzupelnienia.map((d) => d.klucz)).toEqual(KLUCZE_PIT);
    for (const z of [ZESTAW_KC, ZESTAW_PIT]) {
      expect(z.reguly).toEqual([]);
      expect(z.stanPrawnyNa).toBeNull();
      expect(informacjaOZestawie(z)).toMatchObject({ kompletny: false, liczbaRegul: 0 });
    }
  });

  it('PB-procedury: nowe klucze są, nie zaczynają się od „termin-”, brak reguł', () => {
    const klucze = ZESTAW_PB.doUzupelnienia.map((d) => d.klucz);
    expect(new Set(klucze).size).toBe(klucze.length);
    for (const k of KLUCZE_PB_NOWE) {
      expect(klucze, k).toContain(k);
      expect(k.startsWith('termin-')).toBe(false);
    }
    expect(klucze).toContain('termin-zawiadomienie-zakonczenie');
    expect(ZESTAW_PB.reguly).toEqual([]);
  });

  it('nowe wpisy: akt bez roku i pozycji, miejsce do potwierdzenia, daty puste, zadanie E21-03d', () => {
    const nowe = [
      ...ZESTAW_KC.doUzupelnienia,
      ...ZESTAW_PIT.doUzupelnienia,
      ...ZESTAW_PB.doUzupelnienia.filter((d) => d.zadanie === 'E21-03d'),
    ];
    expect(nowe).toHaveLength(KLUCZE_KC.length + KLUCZE_PIT.length + KLUCZE_PB_NOWE.length);
    for (const d of nowe) {
      expect(d.akt?.rok, d.klucz).toBeNull();
      expect(d.akt?.pozycja, d.klucz).toBeNull();
      expect(d.miejsce?.doPotwierdzenia, d.klucz).toBeTruthy();
      expect(d.obowiazujeOd, d.klucz).toBeNull();
      expect(d.obowiazujeDo, d.klucz).toBeNull();
      expect(d.zadanie).toBe('E21-03d');
    }
  });

  it('rozbieżności źródeł: EDB, rękojmia (sprzedaż i roboty), kominiarski, ulgi dla nowego domu', () => {
    const rozb = (z: Zestaw, k: string) => z.doUzupelnienia.find((d) => d.klucz === k)?.rozbieznosc;
    for (const k of ['pb-edb-obowiazek-data', 'pb-przeglad-kominiarski']) {
      expect(rozb(ZESTAW_PB, k), k).toBeTruthy();
    }
    for (const k of ['kc-rekojmia-okres', 'kc-rekojmia-roboty-budowlane']) {
      expect(rozb(ZESTAW_KC, k), k).toBeTruthy();
    }
    for (const k of ['pit-ulga-mieszkaniowa', 'pit-ulga-termomodernizacyjna']) {
      expect(rozb(ZESTAW_PIT, k), k).toBeTruthy();
    }
  });

  it('progi do wpisania tylko z rodzaju „okres-prawny”, bez wartości i cytatów', () => {
    for (const z of [ZESTAW_KC, ZESTAW_PIT, ZESTAW_PB]) {
      for (const d of z.doUzupelnienia.filter((x) => x.rodzaj === 'okres-prawny')) {
        expect(d.progiDoWpisania, d.klucz).toHaveLength(1);
      }
    }
    for (const s of [kc, pit]) expect(JSON.stringify(s)).not.toMatch(/"wartosc"|"cytat"/);
  });

  it('brak liczb w nazwie, opisach, rozbieżnościach i tytułach (nic z pamięci)', () => {
    const zakazane = [/\d/, /%/, /procent/i, /§/, /\bm²|\bm2\b/i, /\bpoz\./i, /\bzł\b/i];
    const nowe = [
      ...ZESTAW_KC.doUzupelnienia,
      ...ZESTAW_PIT.doUzupelnienia,
      ...ZESTAW_PB.doUzupelnienia.filter((d) => d.zadanie === 'E21-03d'),
    ];
    const teksty = [
      ZESTAW_KC.nazwa,
      ZESTAW_PIT.nazwa,
      ...nowe.flatMap((d) => [d.opis, d.rozbieznosc ?? '', d.akt?.tytul ?? '']),
      ...nowe.flatMap((d) => d.miejsce?.doPotwierdzenia ?? ''),
    ];
    for (const t of teksty) for (const w of zakazane) expect(t, `${w} w „${t}”`).not.toMatch(w);
  });

  it('numery artykułów tylko w jednostce redakcyjnej i oznaczone „potwierdzić”', () => {
    for (const z of [ZESTAW_KC, ZESTAW_PIT, ZESTAW_PB]) {
      for (const d of z.doUzupelnienia.filter((x) => x.miejsce?.jednostka)) {
        expect(d.miejsce?.doPotwierdzenia, d.klucz).toMatch(/potwierdzić/);
      }
    }
  });

  it('pozostałe zestawy bez nowych kluczy okresów (WT-2024, VAT)', () => {
    for (const s of [wt, vat]) {
      const z = wczytaj(s);
      expect(z.doUzupelnienia.some((d) => d.rodzaj === 'okres-prawny')).toBe(false);
    }
  });
});
