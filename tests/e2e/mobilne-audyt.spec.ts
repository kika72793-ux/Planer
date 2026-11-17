import { expect, test, type Page } from '@playwright/test';

/*
 * E20-00b (ADR-048) — jednorazowy audyt układu dotykowego, wejście dla E20-01a…01d. Dla każdego
 * widoku (start 2D, panel obiektu, 3D orbita, spacer, okna Poradniki, Kreator, Eksport PDF) w 6
 * rozmiarach ekranu zbiera: elementy interaktywne < 44 × 44 px, poziome przewijanie strony i
 * elementy przykryte (`elementFromPoint` w środku ≠ element). Wynik trafia do załącznika
 * `audyt-dotyk.json` i do wyjścia (linie `AUDYT|…`) — audyt NIE wymusza progu (braki są wejściem do
 * dziennika); asercje pilnują tylko, że widok się otworzył i audyt coś zmierzył. Próg 44 px
 * wymusi `mobilne-uklad.spec.ts` (E20-01a). Panel aplikacji nie ma zakładek — jest jednym
 * przewijanym panelem z sekcjami, więc „zakładką panelu” jest tu panel działki i panel obiektu.
 */

const ROZMIARY = [
  { nazwa: 'telefon pion 360x780', width: 360, height: 780 },
  { nazwa: 'telefon poziom 780x360', width: 780, height: 360 },
  { nazwa: 'telefon duży pion 412x839', width: 412, height: 839 },
  { nazwa: 'telefon duży poziom 863x360', width: 863, height: 360 },
  { nazwa: 'tablet pion 712x1138', width: 712, height: 1138 },
  { nazwa: 'tablet poziom 1138x712', width: 1138, height: 712 },
] as const;

interface Widok {
  nazwa: string;
  /** Selektor korzenia audytu (okno modalne) albo `body`. */
  korzen: string;
  otworz: (page: Page) => Promise<void>;
}

const WIDOKI: Widok[] = [
  {
    nazwa: 'start 2D',
    korzen: 'body',
    otworz: async (page) => {
      await expect(page.getByTestId('dzialka')).toBeVisible();
    },
  },
  {
    nazwa: 'panel obiektu',
    korzen: 'body',
    otworz: async (page) => {
      await page.getByRole('button', { name: 'dom „dom-1”' }).click();
      await expect(page.getByTestId('panel-obiektu')).toBeVisible();
    },
  },
  {
    nazwa: '3D orbita',
    korzen: 'body',
    otworz: async (page) => {
      await page.getByRole('button', { name: '3D', exact: true }).click();
      await expect(page.getByTestId('scena-3d')).toBeVisible();
    },
  },
  {
    nazwa: 'spacer',
    korzen: 'body',
    otworz: async (page) => {
      await page.getByRole('button', { name: '3D', exact: true }).click();
      await expect(page.getByTestId('scena-3d')).toBeVisible();
      await page.getByRole('button', { name: 'Spacer', exact: true }).click();
      await expect(page.getByRole('button', { name: 'Zakończ spacer', exact: true })).toBeVisible();
    },
  },
  {
    nazwa: 'okno Poradniki',
    korzen: '[role="dialog"]',
    otworz: async (page) => {
      await page.locator('header').getByRole('button', { name: 'Poradniki', exact: true }).click();
      await expect(page.getByRole('dialog', { name: 'Poradniki i słownik' })).toBeVisible();
    },
  },
  {
    nazwa: 'okno Kreator (Gotowe układy)',
    korzen: '[data-testid="kreator-ukladu"]',
    otworz: async (page) => {
      await page.getByRole('button', { name: 'Gotowe układy', exact: true }).click();
      await page.getByRole('button', { name: 'Dobierz układ pytaniami', exact: true }).click();
      await expect(page.getByTestId('kreator-ukladu')).toBeVisible();
    },
  },
  {
    nazwa: 'okno Eksport PDF',
    korzen: '[data-testid="panel-eksportu-pdf"]',
    otworz: async (page) => {
      await page.getByRole('button', { name: 'Eksport PDF' }).click();
      await expect(page.getByTestId('panel-eksportu-pdf')).toBeVisible();
    },
  },
];

interface Uwaga {
  rodzaj: 'maly' | 'przykryty';
  element: string;
  w: number;
  h: number;
}

/** Wykonywane w przeglądarce: elementy interaktywne korzenia poza progiem / przykryte / poziomy przesuw. */
function zmierz(korzenSel: string) {
  const SEL =
    'button, a[href], input:not([type=hidden]), select, textarea, summary, ' +
    '[role=button], [role=tab], [role=menuitem], [role=checkbox], [role=radio], [role=switch], [role=option]';
  const korzen = document.querySelector(korzenSel) ?? document.body;
  const opis = (el: Element) => {
    const e = el as HTMLElement;
    const tekst =
      e.getAttribute('aria-label') ??
      e.getAttribute('title') ??
      (e.textContent ?? '').trim().replace(/\s+/g, ' ') ??
      '';
    const klasy = (e.getAttribute('class') ?? '').split(/\s+/).slice(0, 4).join('.');
    return `${e.tagName.toLowerCase()}${e.getAttribute('type') ? `[${e.getAttribute('type')}]` : ''} «${tekst.slice(0, 40)}» .${klasy}`;
  };
  const uwagi: { rodzaj: 'maly' | 'przykryty'; element: string; w: number; h: number }[] = [];
  let liczba = 0;
  for (const el of Array.from(korzen.querySelectorAll(SEL))) {
    const e = el as HTMLElement;
    const st = getComputedStyle(e);
    if (st.visibility === 'hidden' || st.display === 'none' || st.pointerEvents === 'none')
      continue;
    if ((e as HTMLInputElement).disabled && e.tagName !== 'BUTTON') continue;
    let r = e.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) continue;
    // Pole wyboru/radio ukryte pod etykietą: liczy się etykieta.
    const et = (e as HTMLInputElement).labels?.[0];
    if (et && (e.matches('[type=checkbox],[type=radio]') || st.opacity === '0')) {
      r = et.getBoundingClientRect();
    }
    liczba++;
    const w = Math.round(r.width);
    const h = Math.round(r.height);
    if (r.width < 43.5 || r.height < 43.5) uwagi.push({ rodzaj: 'maly', element: opis(e), w, h });
    const cx = r.x + r.width / 2;
    const cy = r.y + r.height / 2;
    if (cx >= 0 && cy >= 0 && cx < window.innerWidth && cy < window.innerHeight) {
      const gora = document.elementFromPoint(cx, cy);
      if (gora && gora !== e && !e.contains(gora) && !gora.contains(e) && !et?.contains(gora)) {
        uwagi.push({ rodzaj: 'przykryty', element: `${opis(e)} ← ${opis(gora)}`, w, h });
      }
    }
  }
  const de = document.documentElement;
  return {
    liczba,
    uwagi,
    przewijaPoziomo: de.scrollWidth > de.clientWidth || document.body.scrollWidth > de.clientWidth,
    scrollWidth: Math.max(de.scrollWidth, document.body.scrollWidth),
    innerWidth: window.innerWidth,
  };
}

test.describe.configure({ timeout: 120_000 });

for (const rozmiar of ROZMIARY) {
  test(`audyt dotyku: ${rozmiar.nazwa}`, async ({ context, isMobile, browserName }, testInfo) => {
    test.skip(!isMobile || browserName !== 'chromium', 'audyt układu dotykowego (Chromium, dotyk)');
    const wyniki: Record<string, unknown> = {};
    for (const widok of WIDOKI) {
      // Nowa karta na widok (ADR-026: ostatni widok jest zapamiętywany).
      const page = await context.newPage();
      // Widok 3D zapamiętany w localStorage (wspólnym dla kart kontekstu) — czysty start każdego widoku.
      await page.addInitScript(() => localStorage.clear());
      await page.setViewportSize({ width: rozmiar.width, height: rozmiar.height });
      await page.goto('/');
      await expect(page.getByTestId('dzialka')).toBeVisible();
      await widok.otworz(page);
      await page.waitForTimeout(300);
      const w = await page.evaluate(zmierz, widok.korzen);
      expect(w.liczba, `${widok.nazwa}: audyt nic nie zmierzył`).toBeGreaterThan(0);
      wyniki[widok.nazwa] = w;
      const uwagi = w.uwagi as Uwaga[];
      console.warn(
        `AUDYT|${rozmiar.nazwa}|${widok.nazwa}|elementów ${w.liczba}|poziomy przesuw ${w.przewijaPoziomo} (${w.scrollWidth}/${w.innerWidth})|<44 px: ${uwagi.filter((u) => u.rodzaj === 'maly').length}|przykryte: ${uwagi.filter((u) => u.rodzaj === 'przykryty').length}`,
      );
      for (const u of uwagi)
        console.warn(
          `AUDYT-POZ|${rozmiar.nazwa}|${widok.nazwa}|${u.rodzaj}|${u.w}x${u.h}|${u.element}`,
        );
      await page.close();
    }
    await testInfo.attach('audyt-dotyk.json', {
      body: JSON.stringify(wyniki, null, 2),
      contentType: 'application/json',
    });
  });
}
