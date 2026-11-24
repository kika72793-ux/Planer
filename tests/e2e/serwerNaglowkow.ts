import { createServer, type Server } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { hasheSkryptow, naglowkiBezpieczenstwa, wczytajNaglowki } from '../../naglowki';

/**
 * Prosty serwer statyczny z nagłówkami z `naglowki.json` (E23-07) — odtwarza to, co po wdrożeniu
 * dają `dist/_headers` (Netlify) i `vercel.json`. Hashe CSP liczone z `index.html` serwowanego
 * katalogu. Żądania `/api/*` dostają 404 JSON (usługi zewnętrzne niedostępne — aplikacja ma sobie radzić).
 */
const TYPY: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
};

export async function uruchomSerwer(
  katalog: string,
): Promise<{ adres: string; zamknij: () => Promise<void>; csp: string }> {
  const naglowki = wczytajNaglowki();
  const html = await readFile(join(katalog, 'index.html'), 'utf8');
  const bezpieczenstwa = naglowkiBezpieczenstwa(naglowki, hasheSkryptow(html));
  const serwer: Server = createServer((zadanie, odpowiedz) => {
    void (async () => {
      const sciezka = decodeURIComponent((zadanie.url ?? '/').split('?')[0] ?? '/');
      const wspolne = { ...bezpieczenstwa };
      if (sciezka.startsWith('/api/')) {
        odpowiedz.writeHead(404, {
          ...wspolne,
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
        });
        odpowiedz.end('{"ok":false,"blad":{"komunikat":"brak"}}');
        return;
      }
      let plik = normalize(join(katalog, sciezka));
      if (!plik.startsWith(katalog)) plik = join(katalog, '404.html');
      if (sciezka.endsWith('/')) plik = join(plik, 'index.html');
      try {
        const tresc = await readFile(plik);
        const pamiec = naglowki.pamiec.find((p) =>
          p.sciezka.endsWith('*')
            ? sciezka.startsWith(p.sciezka.slice(0, -1))
            : sciezka === p.sciezka,
        );
        odpowiedz.writeHead(200, {
          ...wspolne,
          'Content-Type': TYPY[extname(plik)] ?? 'application/octet-stream',
          ...(pamiec ? { 'Cache-Control': pamiec.wartosc } : {}),
        });
        odpowiedz.end(tresc);
      } catch {
        odpowiedz.writeHead(404, { ...wspolne, 'Content-Type': 'text/html; charset=utf-8' });
        odpowiedz.end(await readFile(join(katalog, '404.html')).catch(() => 'Nie znaleziono'));
      }
    })();
  });
  await new Promise<void>((ok) => serwer.listen(0, '127.0.0.1', ok));
  const adres = serwer.address();
  if (adres === null || typeof adres === 'string') throw new Error('brak portu serwera');
  return {
    adres: `http://127.0.0.1:${adres.port}`,
    csp: bezpieczenstwa['Content-Security-Policy'] ?? '',
    zamknij: () => new Promise<void>((ok) => serwer.close(() => ok())),
  };
}
