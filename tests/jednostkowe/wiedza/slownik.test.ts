import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { hasloPojecia, przeczytajSlownik, schematSlownika, type Slownik } from '@/wiedza/slownik';

const surowy = (): Slownik =>
  structuredClone(
    JSON.parse(readFileSync('tests/wzorcowe/poradniki-fikcyjne/slownik.json', 'utf8')) as Slownik,
  );
function el<T>(t: readonly T[], i: number): T {
  const w = t[i];
  if (w === undefined) throw new Error('brak elementu');
  return w;
}
const blad = (s: unknown): string => {
  const w = przeczytajSlownik(s);
  return w.ok ? '' : w.blad;
};

describe('słownik — schemat', () => {
  it('fikcyjny słownik jest poprawny', () => {
    expect(przeczytajSlownik(surowy()).ok).toBe(true);
  });
  it('powtórzone id, termin i skrót po normalizacji', () => {
    const a = surowy();
    a.hasla.push({ ...el(a.hasla, 0) });
    expect(blad(a)).toMatch(/Powtórzone hasło/);
    const b = surowy();
    el(b.hasla, 1).skrot = 'sso';
    expect(blad(b)).toMatch(/powtarza się po normalizacji/);
    const c = surowy();
    el(c.hasla, 2).termin = 'STROP gęstożebrowy';
    expect(blad(c)).toMatch(/powtarza się/);
  });
  it('status i definicja: do-uzupelnienia ⇔ brak definicji, wpis doUzupelnienia', () => {
    const a = surowy();
    el(a.hasla, 6).definicja = { tekst: 'Coś.', zrodla: ['urzad-a'] };
    expect(blad(a)).toMatch(/nie ma mieć definicji/);
    const b = surowy();
    b.doUzupelnienia = [];
    expect(blad(b)).toMatch(/wymaga wpisu doUzupelnienia/);
    const c = surowy();
    delete el(c.hasla, 0).definicja;
    expect(blad(c)).toMatch(/wymaga definicji/);
  });
  it('źródła: nieznane, nieużyte, tylko forum, data dostępu', () => {
    const a = surowy();
    el(a.hasla, 0).definicja = { tekst: 'Coś.', zrodla: ['nie-ma'] };
    expect(blad(a)).toMatch(/nieznane źródło/);
    const b = surowy();
    b.zrodla.push({ ...el(b.zrodla, 0), id: 'inne' });
    expect(blad(b)).toMatch(/nie jest użyte/);
    const c = surowy();
    el(c.zrodla, 1).rodzaj = 'forum';
    expect(blad(c)).toMatch(/uzupełniającym/);
    const d = surowy();
    el(d.zrodla, 0).dostep = '2026-12-01';
    expect(blad(d)).toMatch(/późniejsza/);
    const e = surowy();
    e.zrodla.push({ ...el(e.zrodla, 0) });
    expect(blad(e)).toMatch(/Powtórzony identyfikator/);
    const f = surowy();
    el(f.zrodla, 0).url = 'http://przyklad.example/x';
    expect(schematSlownika.safeParse(f).success).toBe(false);
  });
  it('gotowy wymaga recenzji człowieka', () => {
    const a = surowy();
    el(a.hasla, 0).status = 'gotowy';
    expect(blad(a)).toMatch(/recenzji człowieka/);
    el(a.hasla, 0).recenzja = [{ rola: 'recenzent', data: '2026-11-10', zakres: 'x' }];
    expect(blad(a)).toMatch(/recenzji człowieka/);
    el(a.hasla, 0).recenzja = [
      { rola: 'kierownik budowy z uprawnieniami', data: '2026-11-10', zakres: 'x' },
    ];
    expect(przeczytajSlownik(a).ok).toBe(true);
  });
  it('granice: definicja 300/301, synonimów 5/6', () => {
    const d = (n: number) => {
      const a = surowy();
      el(a.hasla, 0).definicja = { tekst: 'a'.repeat(n), zrodla: ['urzad-a'] };
      return schematSlownika.safeParse(a).success;
    };
    expect([d(300), d(301)]).toEqual([true, false]);
    const s = (n: number) => {
      const a = surowy();
      el(a.hasla, 0).synonimy = Array.from({ length: n }, (_, i) => `syn ${i}`);
      return schematSlownika.safeParse(a).success;
    };
    expect([s(5), s(6)]).toEqual([true, false]);
  });
  it('reguły treści: kwoty, liczby prawne, firmy; niepoprawny kształt', () => {
    for (const t of ['Kosztuje 5 zł.', 'Ustawa wymaga 30 cm.', 'Produkty Knauf.', 'Trwa 5 dni.']) {
      const a = surowy();
      el(a.hasla, 0).definicja = { tekst: t, zrodla: ['urzad-a'] };
      expect(blad(a), t).not.toBe('');
    }
    const b = surowy();
    el(b.hasla, 0).synonimy = ['Cena 5 zł'];
    expect(blad(b)).toMatch(/synonim/);
    const c = surowy();
    el(c.hasla, 0).termin = 'Termin 5 zł';
    expect(blad(c)).toMatch(/termin/);
    expect(blad({})).not.toBe('');
  });
  it('opisy doUzupelnienia: ścieżki, pliki, „j.w.”, „z sesji”', () => {
    for (const opis of ['Zob. dane/x', 'plik a.json', 'j.w.', 'z sesji', 'Cena 5 zł']) {
      const a = surowy();
      el(a.doUzupelnienia, 0).opis = opis;
      expect(blad(a), opis).toMatch(/doUzupelnienia\/haslo-wieniec/);
    }
  });
  it('rola agenta po normalizacji nie daje statusu gotowy', () => {
    const a = surowy();
    el(a.hasla, 0).status = 'gotowy';
    el(a.hasla, 0).recenzja = [{ rola: ' Tester ', data: '2026-11-10', zakres: 'x' }];
    expect(blad(a)).toMatch(/recenzji człowieka/);
  });
  it('pusty słownik przechodzi', () => {
    const a = surowy();
    a.hasla = [];
    a.zrodla = [];
    a.doUzupelnienia = [];
    expect(przeczytajSlownik(a).ok).toBe(true);
  });
});

describe('hasloPojecia', () => {
  it('po id przez Map; prototyp i nieznane → null', () => {
    const s = surowy();
    expect(hasloPojecia(s, 'sso')?.termin).toBe('Stan surowy otwarty');
    expect(hasloPojecia(s, 'sso')).toBe(hasloPojecia(s, 'sso'));
    for (const id of ['constructor', '__proto__', 'toString', 'nie-ma'])
      expect(hasloPojecia(s, id)).toBeNull();
  });
});
