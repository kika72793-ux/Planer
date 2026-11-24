import type { Panel } from '@/asystent/pomoc';

/**
 * Mapowanie paneli z `PANELE` (ADR-046) na elementy interfejsu (E12-03c): selektory regionu panelu
 * (pierwszy istniejący wygrywa) i — gdy panel nie ma nagłówka — element, który dostaje fokus. Test
 * `pomocPaneli.test.ts` pilnuje, że każdy panel z `PANELE` ma wpis i że wpis nie dotyczy panelu spoza listy.
 * Tylko w leniwych kawałkach (poza JS startowym).
 */
export interface CelPanelu {
  readonly region: readonly string[];
  /** Selektor elementu do fokusu (domyślnie nagłówek regionu); klik, gdy nie jest wciśnięty. */
  readonly fokus?: string;
}

export const CELE_PANELI: Readonly<Record<Panel, CelPanelu>> = {
  dzialka: { region: ['section[aria-label="Działka"]'] },
  paleta: { region: ['section[aria-label="Paleta obiektów"]'] },
  schowek: { region: ['section[aria-label="Schowek i zaznaczanie"]'] },
  'na-start': { region: ['section[aria-label="Na start"]'] },
  wymiary: { region: ['section[aria-label="Wymiary"]'] },
  'lista-obiektow': { region: ['section[aria-label="Obiekty"]'] },
  'plan-miejscowy': { region: ['[data-testid="plan-miejscowy"]'] },
  'podklad-i-geoportal': {
    region: [
      'section[aria-label="Zdjęcie i teren z geoportalu"]',
      'section[aria-label="Podkład (rzut wnętrza)"]',
    ],
  },
  zgodnosc: { region: ['[data-testid="panel-zgodnosci"]'] },
  procedury: { region: ['[data-testid="lista-kontrolna"]'] },
  kondygnacje: { region: ['[data-testid="panel-kondygnacji"]'] },
  pomieszczenia: { region: ['[data-testid="panel-pomieszczen"]'] },
  obiekt: { region: ['[data-testid="panel-obiektu"]'] },
  'plan-budowy': { region: ['[data-testid="plan-budowy"]'] },
  notatnik: { region: ['[data-testid="notatnik-budowy"]'] },
  kosztorys: { region: ['[data-testid="kosztorys"]'] },
  'ceny-sklepy': { region: ['[data-testid="ceny-sklepy"]'] },
  'lista-zakupow': { region: ['[data-testid="lista-zakupow"]'] },
  'eksport-pdf': { region: ['[data-testid="panel-eksportu-pdf"]'] },
  'historia-wersji': { region: ['section[aria-label="Historia wersji"]'] },
  listy: { region: ['[data-testid="listy-kontrolne"]'] },
  ustawienia: { region: ['[data-testid="ustawienia-funkcji"]'] },
  // E22-14e: cele nowych paneli i okien (przyciski „?” w samych panelach — osobne zadanie).
  eksport: { region: ['[data-testid="okno-eksportu"]', '[data-testid="eksport-dxf"]'] },
  finanse: { region: ['[data-testid="finanse-budowy"]'] },
  energia: { region: ['[data-testid="panel-energii"]'] },
  warianty: { region: ['[data-testid="sekcja-wariantow-projektu"]', '[data-testid="warianty"]'] },
  protokoly: { region: ['[data-testid="protokoly"]', '[data-testid="przypomnienia-okresowe"]'] },
  przerwy: { region: ['[data-testid="przerwy-kroku"]', '[data-testid="rezerwa-pogodowa"]'] },
  // Widok 3D nie ma nagłówka: cel to przycisk „3D” w grupie „Widok” (wciśnięcie przełącza widok).
  'widok-3d': {
    region: ['[data-testid="widok-3d"]', '[role="group"][aria-label="Widok"]'],
    fokus: '[role="group"][aria-label="Widok"] button:nth-of-type(2)',
  },
};

const widoczny = (el: Element): el is HTMLElement =>
  el instanceof HTMLElement && el.getClientRects().length > 0;

/**
 * Prowadzi do panelu: rozwija zwinięty panel (telefon), przełącza widok 3D i daje fokus nagłówkowi
 * panelu. `true`, gdy znaleziono cel; inaczej fokus trafia na kolumnę paneli.
 */
export function przejdzDoPanelu(panel: Panel, dokument: Document = document): boolean {
  const wlasciciel = dokument.querySelector<HTMLButtonElement>(
    'button[aria-controls="panel-tresc"]',
  );
  if (wlasciciel?.getAttribute('aria-expanded') === 'false') wlasciciel.click();
  // „Listy kontrolne” osadzone w „Planie budowy” to zakładka; „Ustawienia” to okno otwierane przyciskiem paska.
  if (panel === 'listy') {
    const zakladka = dokument.querySelector<HTMLElement>('[role="tab"][id$="-zakladka-listy"]');
    if (zakladka?.getAttribute('aria-selected') === 'false') zakladka.click();
  } else if (
    panel === 'ustawienia' &&
    dokument.querySelector('[data-testid="ustawienia-funkcji"]') === null
  ) {
    dokument.querySelector<HTMLElement>('[data-wejscie-ustawien]')?.click();
  }
  const cel = CELE_PANELI[panel];
  if (cel.fokus !== undefined) {
    const el = dokument.querySelector<HTMLElement>(cel.fokus);
    if (el) {
      if (el.getAttribute('aria-pressed') === 'false') el.click();
      el.focus();
      return true;
    }
  }
  for (const s of cel.region) {
    const region = [...dokument.querySelectorAll(s)].find(widoczny);
    if (!region) continue;
    const naglowek = region.querySelector<HTMLElement>('h1, h2, h3, h4') ?? region;
    if (!naglowek.hasAttribute('tabindex')) naglowek.setAttribute('tabindex', '-1');
    naglowek.scrollIntoView({ block: 'nearest' });
    naglowek.focus();
    return true;
  }
  dokument.getElementById('panel')?.focus();
  return false;
}
