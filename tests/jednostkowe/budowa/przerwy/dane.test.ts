import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import surowyProces from '@dane/budowa/proces.json';
import surowePrzerwy from '@dane/budowa/przerwy.json';
import { schematProcesu } from '@/budowa/proces';
import {
  bledyPrzerw,
  schematDanychPrzerw,
  schematPrzerwy,
  wczytajPrzerwy,
  type DanePrzerw,
} from '@/budowa/przerwy';

const proces = schematProcesu.parse(surowyProces);
const dane: DanePrzerw = schematDanychPrzerw.parse(surowePrzerwy);
const baza = {
  id: 'p-1',
  po: 'a',
  przed: 'b',
  rodzaj: 'schniecie',
  opis: 'Opis przerwy.',
  doUzupelnienia: 'Wpisz z karty.',
} as const;
const zrodlo = { opis: 'Karta', url: 'https://example.org/k', dostep: '2026-11-23' };

describe('dane/budowa/przerwy.json', () => {
  it('przechodzą schemat i spójność z procesem (po/przed istnieją, przed zależy od po)', () => {
    expect(dane.status).toBe('do-recenzji');
    expect(dane.przerwy.length).toBeGreaterThan(0);
    expect(bledyPrzerw(dane, proces)).toEqual([]);
  });
  it('id unikalne', () => {
    const ids = dane.przerwy.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
  it('bez źródła nie ma wartości: dni puste, każda przerwa z „doUzupelnienia”', () => {
    for (const p of dane.przerwy) {
      expect(p.dni, p.id).toBeUndefined();
      expect(p.zrodla, p.id).toBeUndefined();
      expect(p.doUzupelnienia, p.id).toBeTruthy();
      expect(p.warunekTemperatury?.miesiace, p.id).toBeUndefined();
    }
  });
  it('dni tylko przy źródle (karta albo https + data dostępu)', () => {
    for (const p of dane.przerwy) {
      if (p.dni !== undefined) {
        expect(p.zrodla?.length, p.id).toBeGreaterThan(0);
        for (const z of p.zrodla ?? []) {
          expect(z.karta === true || /^https:\/\//.test(z.url ?? ''), p.id).toBe(true);
          if (z.karta !== true) expect(z.dostep, p.id).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        }
      }
    }
  });
  it('opis bez liczb i jednostek (liczby tylko ze źródłem w polu dni)', () => {
    for (const p of dane.przerwy) {
      expect(p.opis, p.id).not.toMatch(/\d/);
      expect(p.opis, p.id).not.toMatch(/\b(dni|dób|tygodni\w*|godzin\w*|°C|stopni\w*)\b/i);
      expect(p.opis, p.id).not.toMatch(/\bmarka\b/i);
    }
  });
  it('proces.json bez zmian (suma kontrolna)', () => {
    const suma = createHash('sha256')
      .update(readFileSync(new URL('../../../../dane/budowa/proces.json', import.meta.url)))
      .digest('hex');
    expect(suma).toBe('fdf8521b954ef4b247f8f4fa570fa66506c18e92bb32fdd4946e778ef140c254');
  });
});

describe('schematPrzerwy', () => {
  it('przyjmuje przerwę bez dni z „doUzupelnienia”', () => {
    expect(schematPrzerwy.safeParse(baza).success).toBe(true);
  });
  it('odrzuca dni bez źródła, brak dni bez „doUzupelnienia”, te same kroki, dni poza 0…365', () => {
    expect(schematPrzerwy.safeParse({ ...baza, dni: 5 }).success).toBe(false);
    const { doUzupelnienia: _, ...bez } = baza;
    expect(schematPrzerwy.safeParse(bez).success).toBe(false);
    expect(schematPrzerwy.safeParse({ ...baza, przed: 'a' }).success).toBe(false);
    for (const dni of [-1, 366, 1.5]) {
      expect(schematPrzerwy.safeParse({ ...baza, dni, zrodla: [zrodlo] }).success, `${dni}`).toBe(
        false,
      );
    }
    for (const dni of [0, 365]) {
      expect(schematPrzerwy.safeParse({ ...baza, dni, zrodla: [zrodlo] }).success, `${dni}`).toBe(
        true,
      );
    }
  });
  it('źródło: karta albo https z datą; http, brak daty i zła data odrzucone', () => {
    const ok = (z: unknown) => schematPrzerwy.safeParse({ ...baza, dni: 3, zrodla: [z] }).success;
    expect(ok({ opis: 'k', karta: true })).toBe(true);
    expect(ok(zrodlo)).toBe(true);
    expect(ok({ ...zrodlo, url: 'http://example.org' })).toBe(false);
    expect(ok({ opis: 'k', url: 'https://example.org' })).toBe(false);
    expect(ok({ ...zrodlo, dostep: '2026-02-30' })).toBe(false);
  });
  it('warunek temperatury: miesiące tylko ze źródłem, bez powtórzeń, w 1…12', () => {
    const w = (warunekTemperatury: unknown) =>
      schematPrzerwy.safeParse({ ...baza, warunekTemperatury }).success;
    expect(w({ doUzupelnienia: 'x' })).toBe(true);
    expect(w({ zrodla: [zrodlo], miesiace: [12, 1] })).toBe(true);
    expect(w({ doUzupelnienia: 'x', miesiace: [1] })).toBe(false);
    expect(w({ zrodla: [zrodlo], miesiace: [1, 1] })).toBe(false);
    expect(w({ zrodla: [zrodlo], miesiace: [13] })).toBe(false);
    expect(w({})).toBe(false);
    expect(w({ zrodla: [zrodlo], doUzupelnienia: 'x' })).toBe(false);
  });
  it('opis ≤ 300, dodatkowe pola odrzucone', () => {
    expect(schematPrzerwy.safeParse({ ...baza, opis: 'a'.repeat(301) }).success).toBe(false);
    expect(schematPrzerwy.safeParse({ ...baza, inne: 1 }).success).toBe(false);
  });
});

describe('bledyPrzerw', () => {
  const przerwa = (p: Partial<DanePrzerw['przerwy'][number]>) =>
    schematPrzerwy.parse({ ...baza, po: 'lawy-fundamentowe', przed: 'sciany-fundamentowe', ...p });
  const wDanych = (...przerwy: DanePrzerw['przerwy']): DanePrzerw => ({ ...dane, przerwy });
  it('powtórzone id, nieznane kroki, brak zależności', () => {
    expect(bledyPrzerw(wDanych(przerwa({}), przerwa({})), proces).join()).toMatch(/Powtórzona/);
    expect(bledyPrzerw(wDanych(przerwa({ po: 'nie-ma' })), proces).join()).toMatch(/nieznany krok/);
    expect(bledyPrzerw(wDanych(przerwa({ przed: 'nie-ma' })), proces).join()).toMatch(
      /nieznany krok/,
    );
    expect(
      bledyPrzerw(
        wDanych(przerwa({ po: 'sciany-fundamentowe', przed: 'lawy-fundamentowe' })),
        proces,
      ),
    ).toHaveLength(1);
  });
  it('zależność pośrednia wystarcza', () => {
    expect(
      bledyPrzerw(wDanych(przerwa({ po: 'lawy-fundamentowe', przed: 'plyta-posadzkowa' })), proces),
    ).toEqual([]);
  });
});

describe('wczytajPrzerwy', () => {
  it('sukces, także z modułem { default }, ze spójnością z procesem', async () => {
    const a = await wczytajPrzerwy(() => Promise.resolve(surowePrzerwy), proces);
    expect(a.ok).toBe(true);
    const b = await wczytajPrzerwy(() => Promise.resolve({ default: surowePrzerwy }));
    expect(b.ok).toBe(true);
  });
  it('błąd źródła, schematu i spójności → porażka z komunikatami', async () => {
    const a = await wczytajPrzerwy(() => Promise.reject(new Error('x')));
    expect(a.ok).toBe(false);
    const b = await wczytajPrzerwy(() => Promise.resolve({ wersja: 'x' }));
    expect(b.ok).toBe(false);
    const c = await wczytajPrzerwy(() => Promise.resolve(null));
    expect(c.ok).toBe(false);
    const zle = { ...surowePrzerwy, przerwy: [{ ...surowePrzerwy.przerwy[0], po: 'nie-ma' }] };
    const d = await wczytajPrzerwy(() => Promise.resolve(zle), proces);
    expect(d.ok).toBe(false);
  });
});
