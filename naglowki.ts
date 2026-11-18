/**
 * Nagłówki bezpieczeństwa z jednego źródła (E23-07, ADR-050 p. 7): `naglowki.json` → `dist/_headers`
 * (Netlify, wtyczka w vite.config.ts) i `vercel.json` (sprawdzany testem zgodności). Bez zależności
 * od Vite — uruchamiane też przez `scripts/zapisz-vercel.ts` (Node z usuwaniem typów).
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

export interface Naglowki {
  csp: Record<string, string[]>;
  naglowki: Record<string, string>;
  pamiec: { sciezka: string; wartosc: string }[];
}

export const ZNACZNIK_HASHY = '{hashe-skryptow}';

export function wczytajNaglowki(sciezka = new URL('./naglowki.json', import.meta.url)): Naglowki {
  const dane = JSON.parse(readFileSync(sciezka, 'utf8')) as Naglowki;
  return { csp: dane.csp, naglowki: dane.naglowki, pamiec: dane.pamiec };
}

/** Skrypty wykonywane, wbudowane w stronę (bez `src`; bez bloków danych, np. JSON-LD). */
export function skryptyWbudowane(html: string): string[] {
  const wynik: string[] = [];
  for (const m of html.matchAll(/<script(\s[^>]*)?>([\s\S]*?)<\/script>/gi)) {
    const atrybuty = m[1] ?? '';
    if (/\ssrc\s*=/i.test(atrybuty)) continue;
    const typ = /\stype\s*=\s*["']?([^"'\s>]+)/i.exec(atrybuty)?.[1]?.toLowerCase();
    if (typ !== undefined && typ !== 'module' && typ !== 'text/javascript') continue;
    wynik.push(m[2] ?? '');
  }
  return wynik;
}

/** Źródła CSP `'sha256-…'` dla skryptów wbudowanych — posortowane, bez powtórzeń. */
export function hasheSkryptow(html: string): string[] {
  const hashe = skryptyWbudowane(html).map(
    (s) => `'sha256-${createHash('sha256').update(s, 'utf8').digest('base64')}'`,
  );
  return [...new Set(hashe)].sort();
}

export function zbudujCsp(csp: Record<string, string[]>, hashe: string[]): string {
  return Object.entries(csp)
    .map(([dyrektywa, zrodla]) =>
      [dyrektywa, ...zrodla.flatMap((z) => (z === ZNACZNIK_HASHY ? hashe : [z]))].join(' '),
    )
    .join('; ');
}

/** Wszystkie nagłówki bezpieczeństwa (w tym CSP) dla każdej ścieżki. */
export function naglowkiBezpieczenstwa(n: Naglowki, hashe: string[]): Record<string, string> {
  return { ...n.naglowki, 'Content-Security-Policy': zbudujCsp(n.csp, hashe) };
}

/** Zawartość `dist/_headers` (Netlify). */
export function plikHeaders(n: Naglowki, hashe: string[]): string {
  const blok = (sciezka: string, wartosci: Record<string, string>) =>
    `${sciezka}\n${Object.entries(wartosci)
      .map(([k, v]) => `  ${k}: ${v}`)
      .join('\n')}\n`;
  return [
    blok('/*', naglowkiBezpieczenstwa(n, hashe)),
    ...n.pamiec.map((p) => blok(p.sciezka, { 'Cache-Control': p.wartosc })),
  ].join('\n');
}

/** Pożądana zawartość `vercel.json` (klucze w stałej kolejności). */
export function konfiguracjaVercel(n: Naglowki, hashe: string[]): object {
  const lista = (w: Record<string, string>) =>
    Object.entries(w).map(([key, value]) => ({ key, value }));
  return {
    $schema: 'https://openapi.vercel.sh/vercel.json',
    headers: [
      { source: '/(.*)', headers: lista(naglowkiBezpieczenstwa(n, hashe)) },
      ...n.pamiec.map((p) => ({
        source: p.sciezka.replace(/\*$/, '(.*)'),
        headers: lista({ 'Cache-Control': p.wartosc }),
      })),
    ],
    // Mapy źródeł nie są publikowane (build je wyprowadza z dist/); reguła chroni też przed pomyłką.
    rewrites: [{ source: '/:sciezka*.map', destination: '/404.html' }],
  };
}
