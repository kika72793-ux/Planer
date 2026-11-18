/**
 * Statyczne strony produktu (E5-04, ADR-036): HTML bez Reacta, generowany przy budowaniu
 * (wtyczka w vite.config.ts). Adres domeny z VITE_ADRES_STRONY (domyślnie placeholder).
 */

export const ADRES_DOMYSLNY = 'https://planer-dzialki.example';

/** Obraz podglądu linków (og:image): 1200×630, wycinek `public/zrzuty/szeroki.png`. */
export const OBRAZ_OG = { sciezka: '/og-obraz.png', szerokosc: 1200, wysokosc: 630 } as const;

export interface DecyzjaAdresu {
  adres: string;
  /** Błąd przerywający budowanie (hosting bez adresu produkcyjnego). */
  blad?: string;
  ostrzezenie?: string;
}

/**
 * Adres strony do `canonical`/`sitemap` (E23-07). Na hostingu (`VERCEL=1`, `NETLIFY=true`)
 * budowanie produkcyjne bez `VITE_ADRES_STRONY` (albo z domeną `.example`) kończy się błędem — strona
 * z fałszywym adresem kanonicznym trafiłaby do wyszukiwarek. Wyjątek: podglądy (Netlify
 * `CONTEXT` ≠ `production`, Vercel `VERCEL_ENV` ≠ `production`) biorą adres wdrożenia z platformy
 * (`DEPLOY_PRIME_URL`, `VERCEL_URL`), z ostrzeżeniem. Lokalnie i w CI — tylko ostrzeżenie.
 */
export function decyzjaAdresu(
  adresZEnv: string | undefined,
  env: Record<string, string | undefined>,
): DecyzjaAdresu {
  const poprawny = adresZEnv !== undefined && adresZEnv !== '' && !/\.example\b/.test(adresZEnv);
  if (poprawny) return { adres: adresZEnv.replace(/\/$/, '') };
  const powod =
    adresZEnv === undefined || adresZEnv === ''
      ? 'brak VITE_ADRES_STRONY'
      : `VITE_ADRES_STRONY wskazuje domenę .example (${adresZEnv})`;
  const naHostingu = env['VERCEL'] === '1' || env['NETLIFY'] === 'true';
  if (!naHostingu) {
    return {
      adres: (adresZEnv || ADRES_DOMYSLNY).replace(/\/$/, ''),
      ostrzezenie: `${powod} — canonical i sitemap dostaną adres zastępczy (ustaw przed publikacją)`,
    };
  }
  // Bez VITE_ADRES_STRONY: adres nadany przez platformę (podgląd — adres wdrożenia; produkcja — główny adres
  // strony, np. *.netlify.app). Błąd tylko, gdy platforma też go nie podaje (E23-07, test właściciela na Netlify).
  const vercel = (h: string | undefined) => (h ? `https://${h}` : undefined);
  const podglad =
    env['NETLIFY'] === 'true'
      ? env['CONTEXT'] !== undefined && env['CONTEXT'] !== 'production'
        ? env['DEPLOY_PRIME_URL']
        : env['URL']
      : env['VERCEL_ENV'] !== undefined && env['VERCEL_ENV'] !== 'production'
        ? vercel(env['VERCEL_URL'])
        : vercel(env['VERCEL_PROJECT_PRODUCTION_URL']);
  if (podglad) {
    return {
      adres: podglad.replace(/\/$/, ''),
      ostrzezenie: `${powod} — używam adresu z platformy ${podglad} (ustaw własną domenę przed publikacją)`,
    };
  }
  return {
    adres: ADRES_DOMYSLNY,
    blad: `Budowanie na hostingu wymaga VITE_ADRES_STRONY (adres produkcyjny, bez „.example”): ${powod}.`,
  };
}

export interface Strona {
  sciezka: string;
  tytul: string;
  opis: string;
  tresc: string;
}

const SZABLON_PRAWNY =
  '<p class="szablon" role="note"><strong>Szablon — wymaga weryfikacji przez prawnika przed publikacją.</strong> Pola w nawiasach kwadratowych należy uzupełnić.</p>';

export const STRONY: Strona[] = [
  {
    sciezka: '/o-planerze/',
    tytul: 'Planer Działki — planowanie zabudowy działki w przeglądarce',
    opis: 'Planer Działki: rzut 2D z wymiarami w milimetrach, obiekty, widok 3D i spacer, import granicy działki z ULDK, reguły jako pomoc z podstawą prawną, eksport PDF w skali i praca offline.',
    tresc: `<h1>Planer Działki</h1>
<p>Narzędzie w przeglądarce do wstępnego planowania zabudowy działki: rysujesz granicę, ustawiasz budynki i inne obiekty, sprawdzasz odległości.</p>
<p><a class="przycisk" href="/">Otwórz aplikację</a></p>
<h2 id="funkcje">Funkcje</h2>
<ul>
<li><strong>Rzut 2D</strong> z wymiarami w milimetrach.</li>
<li><strong>Obiekty</strong> na działce: budynki, ogrodzenie, zieleń i inne, z edycją wymiarów.</li>
<li><strong>Widok 3D i spacer</strong> po zaplanowanej działce.</li>
<li><strong>Import granicy działki z ULDK</strong> (Usługa Wyszukiwania Działek Ewidencyjnych); gdy usługa jest niedostępna, granicę można narysować ręcznie.</li>
<li><strong>Reguły jako pomoc</strong> — sprawdzanie odległości i wskaźników z podstawą prawną (akt, paragraf, cytat). Zestaw reguł może być niekompletny; wtedy raport wyraźnie tego nie potwierdza.</li>
<li><strong>Eksport PDF w skali</strong>, opcjonalnie z raportem zgodności.</li>
<li><strong>Praca offline</strong> — projekt zapisuje się lokalnie w przeglądarce; podstawowy rzut 2D działa bez sieci.</li>
</ul>
<h2 id="zastrzezenia">Zastrzeżenia</h2>
<p>Planer Działki jest pomocą w planowaniu. Nie jest projektem budowlanym ani opinią prawną czy urbanistyczną i niczego nie gwarantuje. Wiążące są projekt zatwierdzony przez uprawnionego projektanta, miejscowy plan zagospodarowania przestrzennego (MPZP) lub decyzja o warunkach zabudowy (WZ) oraz decyzje urzędu. Dane z ULDK i wyniki reguł zawsze sprawdź w oficjalnych źródłach.</p>`,
  },
  {
    sciezka: '/prywatnosc/',
    tytul: 'Polityka prywatności — Planer Działki',
    opis: 'Polityka prywatności Planera Działki: jakie dane są przetwarzane, gdzie są zapisywane i jakie prawa przysługują użytkownikowi.',
    tresc: `<h1>Polityka prywatności</h1>
${SZABLON_PRAWNY}
<h2>Administrator</h2>
<p>[do uzupełnienia: nazwa, adres i dane rejestrowe administratora]</p>
<h2>Jakie dane przetwarzamy</h2>
<ul>
<li><strong>Projekt</strong> jest zapisywany lokalnie w przeglądarce (IndexedDB) i nie jest wysyłany na nasz serwer.</li>
<li><strong>Wyszukiwanie działki</strong>: zapytania o granicę (np. identyfikator działki) trafiają do ULDK przez nasz serwer. [do uzupełnienia: czy i jak długo przechowujemy logi]</li>
<li><strong>Analityka bez śledzenia</strong>: zliczamy wyłącznie, ile razy wystąpiło zdarzenie — utworzenie nowego projektu, import granicy z ULDK, eksport PDF. Zapisujemy sam dzienny licznik danego rodzaju zdarzenia. Nie stosujemy ciasteczek, identyfikatorów użytkownika ani odcisku przeglądarki, nie zapisujemy adresu IP ani treści projektu; z liczników nie da się ustalić, kim jest użytkownik. Liczniki wygasają po 40 dniach. [do uzupełnienia: nazwa dostawcy magazynu liczników i lokalizacja danych]</li>
<li><strong>Zgłoszenie błędu w przepisie</strong>: dane wysyłamy tylko po kliknięciu „Wyślij zgłoszenie”. Trafia do nas wpisany przez Ciebie opis, numer reguły i wersja zestawu przepisów, jako zgłoszenie (issue) w naszym repozytorium. Projekt nie jest wysyłany. Prosimy nie wpisywać w opisie danych osobowych.</li>
</ul>
<h2>Prawa użytkownika (RODO)</h2>
<p>Przysługuje Ci prawo dostępu do danych, ich sprostowania, usunięcia, ograniczenia przetwarzania, przenoszenia, sprzeciwu oraz skargi do organu nadzorczego. [do uzupełnienia: podstawy prawne przetwarzania, okresy przechowywania, odbiorcy danych]</p>
<h2>Kontakt</h2>
<p>[do uzupełnienia: adres e-mail do spraw prywatności]</p>`,
  },
  {
    sciezka: '/regulamin/',
    tytul: 'Regulamin — Planer Działki',
    opis: 'Regulamin korzystania z Planera Działki: zasady korzystania z narzędzia, zakres odpowiedzialności i kontakt.',
    tresc: `<h1>Regulamin</h1>
${SZABLON_PRAWNY}
<h2>Usługodawca</h2>
<p>[do uzupełnienia: nazwa, adres i dane rejestrowe]</p>
<h2>Zakres usługi</h2>
<p>Planer Działki to narzędzie pomocnicze do wstępnego planowania zabudowy działki. Nie jest projektem budowlanym ani opinią; decyduje projektant oraz MPZP/WZ i decyzje urzędu.</p>
<h2>Zasady korzystania</h2>
<p>[do uzupełnienia: warunki korzystania, odpłatność, zakaz nadużyć]</p>
<h2>Odpowiedzialność</h2>
<p>[do uzupełnienia: zakres i ograniczenia odpowiedzialności — do ustalenia z prawnikiem]</p>
<h2>Reklamacje i kontakt</h2>
<p>[do uzupełnienia: sposób składania reklamacji, adres kontaktowy]</p>
<h2>Zmiany regulaminu</h2>
<p>[do uzupełnienia]</p>`,
  },
];

const STYL = `body{margin:0;font:16px/1.6 system-ui,sans-serif;color:#1c1917;background:#fafaf9}
header,main,footer{max-width:46rem;margin:0 auto;padding:.75rem 1rem}
header a,footer a,main a{color:#166534}
.przycisk{display:inline-block;padding:.5rem 1rem;background:#166534;color:#fff;border-radius:.375rem;text-decoration:none}
main a.przycisk{color:#fff}
.szablon{padding:.75rem;border:2px solid #b45309;background:#fffbeb;color:#78350f}
footer{border-top:1px solid #d6d3d1;font-size:.875rem}
nav a{margin-right:1rem}`;

const esc = (t: string): string => t.replace(/&/g, '&amp;').replace(/"/g, '&quot;');

export function metaTagi(
  adres: string,
  s: { tytul: string; opis: string; sciezka: string },
): string {
  const url = adres + s.sciezka;
  return `<meta name="description" content="${esc(s.opis)}" />
    <link rel="canonical" href="${url}" />
    <meta property="og:type" content="website" />
    <meta property="og:locale" content="pl_PL" />
    <meta property="og:site_name" content="Planer Działki" />
    <meta property="og:title" content="${esc(s.tytul)}" />
    <meta property="og:description" content="${esc(s.opis)}" />
    <meta property="og:url" content="${url}" />
    <meta property="og:image" content="${adres}${OBRAZ_OG.sciezka}" />
    <meta property="og:image:width" content="${OBRAZ_OG.szerokosc}" />
    <meta property="og:image:height" content="${OBRAZ_OG.wysokosc}" />
    <meta property="og:image:alt" content="Planer Działki — rzut działki z budynkiem w widoku 2D" />
    <meta name="twitter:card" content="summary_large_image" />`;
}

/** Dane strukturalne schema.org (blok danych — nie jest skryptem wykonywanym, CSP go nie dotyczy). */
export function jsonLd(adres: string): string {
  const dane = {
    '@context': 'https://schema.org',
    '@type': 'SoftwareApplication',
    name: 'Planer Działki',
    url: `${adres}/`,
    applicationCategory: 'DesignApplication',
    operatingSystem: 'Dowolny (przeglądarka)',
    inLanguage: 'pl',
    image: `${adres}${OBRAZ_OG.sciezka}`,
    description:
      'Planowanie zabudowy działki w przeglądarce: rzut 2D z wymiarami w milimetrach, widok 3D, import granicy działki, eksport PDF w skali.',
    offers: { '@type': 'Offer', price: '0', priceCurrency: 'PLN' },
  };
  // „<” zapisane jako \u003c — treść bloku nie może zamknąć znacznika <script>.
  return JSON.stringify(dane).replace(/</g, '\\u003c');
}

export function stronaHtml(adres: string, s: Strona): string {
  const dane =
    s.sciezka === '/o-planerze/'
      ? `\n    <script type="application/ld+json">${jsonLd(adres)}</script>`
      : '';
  return `<!doctype html>
<html lang="pl">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${s.tytul}</title>
    ${metaTagi(adres, s)}
    <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
    <meta name="theme-color" content="#15803d" />
    <style>${STYL}</style>${dane}
  </head>
  <body>
    <header><nav aria-label="Główna"><a href="/">Aplikacja</a><a href="/o-planerze/">O Planerze</a></nav></header>
    <main>
${s.tresc}
    </main>
    <footer><nav aria-label="Informacje prawne"><a href="/prywatnosc/">Polityka prywatności</a> <a href="/regulamin/">Regulamin</a></nav></footer>
  </body>
</html>
`;
}

export function robots(adres: string): string {
  return `User-agent: *\nAllow: /\n\nSitemap: ${adres}/sitemap.xml\n`;
}

/** `dataIso` = RRRR-MM-DD (data budowania) — `lastmod` każdego adresu. */
export function sitemap(adres: string, dataIso: string): string {
  const adresy = ['/', ...STRONY.map((s) => s.sciezka)];
  const wpisy = adresy
    .map((a) => `  <url><loc>${adres}${a}</loc><lastmod>${dataIso}</lastmod></url>`)
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${wpisy}\n</urlset>\n`;
}
