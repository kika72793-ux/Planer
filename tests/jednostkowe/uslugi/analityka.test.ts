import { describe, expect, it, vi } from 'vitest';
import { analitykaAktywna, wyslijZdarzenie } from '@/uslugi/analityka';
import { WERSJA_APLIKACJI } from '@/wspolne/wersja';
import { wyslijZgloszenie } from '@/uslugi/zgloszenie';

describe('wyslijZdarzenie', () => {
  it('w testach (nie produkcja) jest domyślnie wyłączone', () => {
    expect(analitykaAktywna()).toBe(false);
    const f = vi.fn();
    wyslijZdarzenie('eksport-pdf', undefined, f as unknown as typeof fetch);
    expect(f).not.toHaveBeenCalled();
  });
  it('aktywne: tylko rodzaj, keepalive, bez ciasteczek', () => {
    const f = vi.fn(async () => new Response(null, { status: 202 }));
    wyslijZdarzenie('import-uldk', true, f as unknown as typeof fetch);
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/zdarzenie');
    expect(init.body).toBe('{"rodzaj":"import-uldk"}');
    expect(init.keepalive).toBe(true);
    expect(init.credentials).toBe('omit');
  });
  it('ciche błędy: odrzucony fetch i wyjątek synchroniczny', async () => {
    expect(() =>
      wyslijZdarzenie('eksport-pdf', true, (() => Promise.reject(new Error('x'))) as typeof fetch),
    ).not.toThrow();
    expect(() =>
      wyslijZdarzenie('eksport-pdf', true, (() => {
        throw new Error('x');
      }) as typeof fetch),
    ).not.toThrow();
    await Promise.resolve();
  });
});

describe('wyslijZgloszenie', () => {
  const z = { zestaw: { id: 'WT-2024', wersja: '1.0.0' }, opis: 'Opis błędu w przepisie' };
  const odp = (status: number) =>
    (async () => new Response('{}', { status })) as unknown as typeof fetch;
  it('sukces i mapowanie błędów na komunikaty', async () => {
    expect((await wyslijZgloszenie(z, odp(201))).ok).toBe(true);
    expect(await wyslijZgloszenie(z, odp(429))).toMatchObject({
      ok: false,
      blad: expect.stringContaining('Zbyt wiele'),
    });
    expect(await wyslijZgloszenie(z, odp(400))).toMatchObject({
      ok: false,
      blad: expect.stringContaining('10'),
    });
    expect(await wyslijZgloszenie(z, odp(502))).toMatchObject({
      ok: false,
      blad: expect.stringContaining('Nie udało się'),
    });
    expect(
      (await wyslijZgloszenie(z, (() => Promise.reject(new Error('x'))) as typeof fetch)).ok,
    ).toBe(false);
  });
  it('dołącza wersję aplikacji (E23-15), nie projekt', async () => {
    const f = vi.fn(async () => new Response('{}', { status: 201 }));
    await wyslijZgloszenie(z, f as unknown as typeof fetch);
    const init = (f.mock.calls[0] as unknown as [string, RequestInit])[1];
    expect(JSON.parse(init.body as string)).toEqual({ ...z, aplikacja: WERSJA_APLIKACJI });
  });
});
