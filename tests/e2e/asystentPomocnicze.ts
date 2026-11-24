import { readFileSync } from 'node:fs';
import { expect, type Page } from '@playwright/test';
import { klikNaglowka } from './naglowek';

/* Wspólne pomocnicze testów e2e asystenta (E12-01d, E12-04): fikstura ULDK, podłączenie sieci, lokatory panelu. */

export const DEMO = 'tests/wzorcowe/demo-20x48.planer.json';
export const WLASNY = 'tests/wzorcowe/geoportal-dzialka.planer.json';
export const SCENARIUSZ = JSON.parse(readFileSync('dane/scenariusze/asystent.json', 'utf8')) as {
  kroki: { id: string; tresc: string }[];
};
export const tresc = (id: string) => SCENARIUSZ.kroki.find((k) => k.id === id)?.tresc ?? '';
export const KREATOR = JSON.parse(readFileSync('dane/scenariusze/kreator-domu.json', 'utf8')) as {
  pytania: { id: string; rodzaj: string; opcje?: { id: string; etykieta: string }[] }[];
};

export const DZIALKA = {
  ok: true,
  dzialka: {
    teryt: '146501_8.0101.12',
    geometriaWkt:
      'POLYGON((500000 400000,500020 400000,500020 400030,500000 400030,500000 400000))',
    srid: 2180,
    numer: '12',
    obreb: '0101',
    gmina: 'Przykładowa',
    powiat: 'przykładowy',
    wojewodztwo: 'mazowieckie',
  },
};

export interface Zapisany {
  site: {
    source?: string;
    boundary: number[][];
    road?: { edge: number };
    rules: { local?: { kind: string } };
  };
  objects: { id: string; type: string; pos?: [number, number]; size?: [number, number] }[];
}

export async function podlacz(page: Page, status = 200, dzialka: unknown = DZIALKA) {
  const obce: string[] = [];
  // na kontekście (nie na stronie): łapie też żądania service workera
  page.context().on('request', (r) => {
    const u = new URL(r.url());
    const swoje = u.hostname === 'localhost';
    if (!swoje || (u.pathname.startsWith('/api/') && !u.pathname.startsWith('/api/uldk'))) {
      obce.push(r.url());
    }
  });
  await page.route('**/api/uldk**', (r) =>
    status === 200
      ? r.fulfill({ json: dzialka })
      : r.fulfill({
          status,
          json: { ok: false, blad: { kod: 'usluga-niedostepna', komunikat: 'x' } },
        }),
  );
  return obce;
}

export async function otworz(page: Page, plik: string | null = DEMO) {
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
  if (plik) {
    await page.getByTestId('wybor-pliku').setInputFiles(plik);
    await expect(page.locator('main').getByRole('status')).toContainText('Otwarto plik');
  }
}

export async function zapiszTekst(page: Page): Promise<string> {
  const pobieranie = page.waitForEvent('download');
  await klikNaglowka(page, 'Zapisz plik');
  return readFileSync((await (await pobieranie).path()) ?? '', 'utf8');
}
export const zapisz = async (page: Page) => JSON.parse(await zapiszTekst(page)) as Zapisany;
/** Po Cofnij kolejność kluczy w pliku może się różnić (łatki), więc porównujemy zawartość (`toEqual`). */
export const rowneProjektowi = async (page: Page, oczekiwany: string) =>
  expect(JSON.parse(await zapiszTekst(page))).toEqual(JSON.parse(oczekiwany));

export const panel = (page: Page) => page.getByTestId('asystent');
export const naglowek = (page: Page) => page.getByTestId('asystent-naglowek');
export const postep = (page: Page) => page.getByTestId('asystent-postep');
export const wejscie = (page: Page) =>
  page
    .getByRole('region', { name: 'Na start' })
    .getByRole('button', { name: 'Asystent — krok po kroku' });
export const cofnij = (page: Page) => page.getByRole('button', { name: 'Cofnij', exact: true });
export const przycisk = (page: Page, nazwa: string) =>
  panel(page).getByRole('button', { name: nazwa, exact: true });

export async function otworzAsystenta(page: Page) {
  await wejscie(page).click();
  await expect(panel(page)).toBeVisible();
  await expect(naglowek(page)).toBeFocused();
}

/** Działka z ULDK jako pierwsza odpowiedź (pole poprzedzone fokusem). */
export async function dzialkaZUldk(page: Page) {
  const pole = panel(page).getByLabel('Identyfikator działki');
  await pole.focus();
  await pole.fill('146501_8.0101.12');
  await panel(page).getByRole('button', { name: 'Szukaj' }).click();
  await panel(page).getByRole('button', { name: 'Importuj granicę' }).click();
}

export async function wymiary(page: Page, szer: string, gl: string) {
  await przycisk(page, 'Podaję wymiary').click();
  const s = panel(page).getByLabel('Szerokość działki');
  await s.focus();
  await s.fill(szer);
  const g = panel(page).getByLabel('Głębokość działki');
  await g.focus();
  await g.fill(gl);
  await przycisk(page, 'Ustaw działkę i dalej').click();
}

export const powodyMigawek = (page: Page): Promise<string[]> =>
  page.evaluate(
    () =>
      new Promise<string[]>((resolve, reject) => {
        const otwarcie = indexedDB.open('planer-dzialki');
        otwarcie.onerror = () => reject(otwarcie.error);
        otwarcie.onsuccess = () => {
          const odczyt = otwarcie.result
            .transaction('autozapis', 'readonly')
            .objectStore('autozapis')
            .get('migawki:indeks');
          odczyt.onerror = () => reject(odczyt.error);
          odczyt.onsuccess = () =>
            resolve(((odczyt.result ?? []) as { powod: string }[]).map((m) => m.powod));
        };
      }),
  );

/** Odpowiada na pytania kreatora (opcja z `odpowiedzi` po id pytania, domyślnie pierwsza; budżet — „Pomiń”). */
export async function kreatorPierwszeOpcje(
  page: Page,
  ekran: () => Promise<void>,
  odpowiedzi: Record<string, string> = {},
) {
  for (const p of KREATOR.pytania) {
    await ekran();
    if (p.rodzaj === 'kwota') await przycisk(page, 'Pomiń').click();
    else {
      const opcja = p.opcje?.find((o) => o.id === odpowiedzi[p.id]) ?? p.opcje?.[0];
      await panel(page)
        .getByLabel(opcja?.etykieta ?? '', { exact: true })
        .check();
      await przycisk(page, 'Dalej').click();
    }
  }
}
