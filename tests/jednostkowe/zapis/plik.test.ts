import { describe, expect, it } from 'vitest';
import { projektDemo } from '@/projekt/demo';
import { nowaHistoria, wykonaj } from '@/projekt/historia';
import { MAKS_ROZMIAR_PLIKU, nazwaPliku, serializuj, wczytajTekst } from '@/zapis/plik';
import { pierwszyDom } from '../pomocnicze';

describe('serializuj i wczytajTekst', () => {
  it('zapis → odczyt daje identyczny projekt', () => {
    expect(wczytajTekst(serializuj(projektDemo()))).toEqual({
      ok: true,
      wartosc: { projekt: projektDemo(), migracje: [] },
    });
  });

  it('test kontrolny: dom na 4,00 m od granicy po zapisie i wczytaniu nadal 4000 mm', () => {
    const op = { type: 'move', id: 'dom-1', to: [4000, 12000] };
    const stan = wykonaj(nowaHistoria(projektDemo()), op, new Date('2026-10-27T12:00:00Z'));
    if (!stan.ok) throw new Error('operacja odrzucona');
    const tekst = serializuj(stan.wartosc.projekt);
    const w = wczytajTekst(tekst);
    if (!w.ok) throw new Error(w.blad.komunikat);
    expect(w.wartosc.projekt).toEqual(stan.wartosc.projekt);
    expect(pierwszyDom(w.wartosc.projekt)?.pos[0]).toBe(4000);
    // W pliku jest liczba całkowita, nie 4 ani 4.0.
    expect(JSON.parse(tekst).objects[0].pos[0]).toBe(4000);
  });

  it('uszkodzony plik daje komunikat zamiast wyjątku', () => {
    const w = wczytajTekst('{"schemaVersion": 1, "site": ');
    expect(w.ok).toBe(false);
    if (!w.ok) {
      expect(w.blad.komunikat).toMatch(/uszkodzony/);
      expect(w.blad.szczegoly).toHaveLength(1);
    }
  });

  it('błędne dane: komunikat i ścieżki pól', () => {
    const demo = projektDemo();
    const zly = { ...demo, objects: [{ ...demo.objects[0], height: 2.5 }] };
    const w = wczytajTekst(JSON.stringify(zly));
    expect(w.ok).toBe(false);
    if (!w.ok) {
      expect(w.blad.komunikat).toBe('Plik zawiera błędne dane projektu');
      expect(w.blad.szczegoly[0]).toMatch(/^objects\[0\]\.height: /);
    }
  });

  it('plik z nowszej wersji i za duży plik', () => {
    const nowszy = wczytajTekst(JSON.stringify({ ...projektDemo(), schemaVersion: 99 }));
    expect(!nowszy.ok && nowszy.blad.komunikat).toMatch(/nowszej wersji/);
    expect(!nowszy.ok && nowszy.blad.rodzaj).toBe('nowsza-wersja');
    const zlaWersja = wczytajTekst(JSON.stringify({ ...projektDemo(), schemaVersion: 'x' }));
    expect(!zlaWersja.ok && zlaWersja.blad.rodzaj).toBe('wersja');
    const duzy = wczytajTekst(' '.repeat(MAKS_ROZMIAR_PLIKU + 1));
    expect(!duzy.ok && duzy.blad.komunikat).toMatch(/za duży/);
  });

  it('wyjątek inny niż Error przy parsowaniu też daje komunikat', () => {
    const parse = JSON.parse;
    JSON.parse = () => {
      throw 'awaria';
    };
    try {
      const w = wczytajTekst('{}');
      expect(!w.ok && w.blad.szczegoly).toEqual(['awaria']);
    } finally {
      JSON.parse = parse;
    }
  });
});

describe('nazwaPliku', () => {
  it('zawiera identyfikator działki i datę', () => {
    const p = projektDemo();
    const data = new Date('2026-10-27T10:00:00Z');
    expect(nazwaPliku(p, data)).toBe('dzialka-projekt-2026-10-27.planer.json');
    p.site.parcelId = '141201_1.0001.4769';
    expect(nazwaPliku(p, data)).toBe('dzialka-141201_1.0001.4769-2026-10-27.planer.json');
    p.site.parcelId = 'a/b c';
    expect(nazwaPliku(p, data)).toBe('dzialka-a_b_c-2026-10-27.planer.json');
    expect(nazwaPliku(p)).toMatch(/^dzialka-a_b_c-\d{4}-\d{2}-\d{2}\.planer\.json$/);
  });
});

describe('nazwaPliku: data lokalna', () => {
  it('o 00:30 w Warszawie data jest dzisiejsza (nie wczorajsza z UTC)', () => {
    const dawna = process.env.TZ;
    process.env.TZ = 'Europe/Warsaw';
    try {
      const data = new Date(2026, 10, 18, 0, 30);
      expect(data.toISOString().slice(0, 10)).toBe('2026-11-17'); // UTC — dzień wcześniej
      expect(nazwaPliku(projektDemo(), data)).toContain('-2026-11-18.planer.json');
    } finally {
      if (dawna === undefined) delete process.env.TZ;
      else process.env.TZ = dawna;
    }
  });
});
