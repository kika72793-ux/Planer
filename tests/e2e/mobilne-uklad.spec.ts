import { expect, test, type Page } from '@playwright/test';
import { klikNaglowka, przyciskNaglowka } from './naglowek';

/*
 * E20-01a (ADR-048) — układ dotykowy w 6 rozmiarach ekranu (profile `telefon` i `tablet`). Dla
 * każdego widoku (start 2D, panel obiektu, 3D orbita, spacer, okna Poradniki, Kreator, Eksport PDF)
 * wymusza: brak poziomego przewijania (`scrollWidth ≤ innerWidth`), każdy widoczny element
 * interaktywny ≥ 44 × 44 px (`boundingBox`) i żaden nie jest przykryty (`elementFromPoint` w środku
 * = element). Element w przewijanym panelu przewijamy do widoku przed pomiarem (przykrycie
 * mierzymy po przewinięciu — poza widokiem „przykrywa” go brzeg przewijanego obszaru). Rzut w
 * widoku 2D zajmuje ≥ 50 % obszaru roboczego (między nagłówkiem a stopką). Obrót ekranu w trakcie
 * edycji nie przemontowuje rzutu i zachowuje zaznaczenie, fokus i historię. Panel aplikacji nie
 * ma zakładek — jest jednym przewijanym panelem z sekcjami.
 *
 * Wyjątki (jawna lista `WYJATKI`): link „Przejdź do panelu” — niewidoczny (`sr-only`), pojawia się
 * dopiero z fokusem klawiatury.
 */

/** Jawna lista wyjątków od progu 44 px (opis w nagłówku pliku). */
const WYJATKI = [/^a «Przejdź do panelu»/];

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
      await page.locator('[aria-label="Obiekty"] [data-obiekt-id="dom-1"]').click();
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
      await klikNaglowka(page, 'Poradniki');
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
    korzen: '[data-testid="panel-eksportu-pdf"], [data-testid="okno-eksportu"]',
    otworz: async (page) => {
      // Na tablecie (sm–lg) w nagłówku jest tylko „Eksport” (okno z PDF) — E22-14f1.
      const pdf = await przyciskNaglowka(page, 'Eksport PDF');
      if (await pdf.isVisible()) await pdf.click();
      else await klikNaglowka(page, 'Eksport');
      await expect(
        page.locator('[data-testid="panel-eksportu-pdf"], [data-testid="okno-eksportu"]'),
      ).toBeVisible();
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
    const et = (e as HTMLInputElement).labels?.[0];
    const celPrzewiniecia = et && e.matches('[type=checkbox],[type=radio]') ? et : e;
    celPrzewiniecia.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    let r = e.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) continue;
    // Pole wyboru/radio ukryte pod etykietą: liczy się etykieta.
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
  test(`układ dotyku: ${rozmiar.nazwa}`, async ({ context, isMobile, browserName }) => {
    test.skip(!isMobile || browserName !== 'chromium', 'układ dotykowy (Chromium, dotyk)');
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
      // Doczytywane sekcje (leniwe kawałki) muszą się pojawić przed audytem.
      await expect(page.getByText('Ładowanie:')).toHaveCount(0);
      const w = await page.evaluate(zmierz, widok.korzen);
      const gdzie = `${rozmiar.nazwa} / ${widok.nazwa}`;
      expect(w.liczba, `${gdzie}: audyt nic nie zmierzył`).toBeGreaterThan(0);
      expect(w.przewijaPoziomo, `${gdzie}: poziomy przesuw ${w.scrollWidth}/360`).toBe(false);
      const uwagi = (w.uwagi as Uwaga[]).filter((u) => !WYJATKI.some((re) => re.test(u.element)));
      expect(
        uwagi.map((u) => `${u.rodzaj} ${u.w}x${u.h} ${u.element}`),
        `${gdzie}: cele < 44 px lub przykryte`,
      ).toEqual([]);
      await page.close();
    }
  });
}

test.describe('rzut i obrót ekranu', () => {
  test.beforeEach(({ isMobile, browserName }) => {
    test.skip(!isMobile || browserName !== 'chromium', 'układ dotykowy (Chromium, dotyk)');
  });

  for (const rozmiar of ROZMIARY) {
    test(`rzut ≥ 50 % obszaru roboczego: ${rozmiar.nazwa}`, async ({ page }) => {
      await page.setViewportSize({ width: rozmiar.width, height: rozmiar.height });
      await page.goto('/');
      await expect(page.getByTestId('dzialka')).toBeVisible();
      const [rzut, glowny] = await Promise.all([
        page.getByTestId('rzut').boundingBox(),
        page.locator('main').boundingBox(),
      ]);
      if (!rzut || !glowny) throw new Error('brak rzutu lub obszaru roboczego');
      const udzial = (rzut.width * rzut.height) / (glowny.width * glowny.height);
      expect(udzial, `udział rzutu ${udzial.toFixed(2)}`).toBeGreaterThanOrEqual(0.5);
    });
  }

  test('telefon poziomo: panel obok rzutu, nagłówek ≤ 48 px', async ({ page }) => {
    await page.setViewportSize({ width: 780, height: 360 });
    await page.goto('/');
    await expect(page.getByTestId('dzialka')).toBeVisible();
    const [rzut, panel, naglowek] = await Promise.all([
      page.getByTestId('rzut').boundingBox(),
      page.getByTestId('panel').boundingBox(),
      page.locator('header').boundingBox(),
    ]);
    if (!rzut || !panel || !naglowek) throw new Error('brak rzutu, panelu lub nagłówka');
    expect(panel.x).toBeGreaterThanOrEqual(rzut.x + rzut.width - 1);
    expect(naglowek.height).toBeLessThanOrEqual(48);
  });

  test('obrót ekranu w trakcie edycji nie przemontowuje rzutu i zachowuje stan', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 412, height: 839 });
    await page.goto('/');
    await expect(page.getByTestId('dzialka')).toBeVisible();
    await page.locator('[aria-label="Obiekty"] [data-obiekt-id="dom-1"]').click();
    const panel = page.getByTestId('panel-obiektu');
    await expect(panel).toBeVisible();
    const pole = panel.locator('input:not([type=checkbox]):not([type=radio])').first();
    await pole.focus();
    // Sekcje panelu doczytują się leniwie po jednej (E20-05) — porównujemy treść już ustaloną.
    let opisZaznaczenia = '';
    await expect
      .poll(
        async () => {
          const teraz = await panel.innerText();
          const stala = teraz === opisZaznaczenia;
          opisZaznaczenia = teraz;
          return stala;
        },
        { intervals: [500] },
      )
      .toBe(true);
    const historia = () =>
      page
        .getByText(/zmian w historii: \d+/)
        .first()
        .innerText();
    const historiaPrzed = await historia();
    await page.evaluate(() => {
      (window as unknown as { __rzut: Element | null }).__rzut =
        document.querySelector('[data-testid="rzut"]');
    });
    for (const [width, height] of [
      [863, 360],
      [412, 839],
    ] as const) {
      await page.setViewportSize({ width, height });
      await page.waitForTimeout(200);
      await expect(panel).toBeVisible();
      expect(await panel.innerText()).toBe(opisZaznaczenia);
      await expect(pole).toBeFocused();
      expect(await historia()).toBe(historiaPrzed);
      expect(
        await page.evaluate(
          () =>
            (window as unknown as { __rzut: Element | null }).__rzut ===
            document.querySelector('[data-testid="rzut"]'),
        ),
        'rzut przemontowany po obrocie',
      ).toBe(true);
    }
  });
});
