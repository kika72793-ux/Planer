import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { klikNaglowka } from './naglowek';
import { tekstPdf } from './tekstPdf';

/*
 * E22-08d — galeria „Zdjęcia przed / po” w etapie planu budowy i „Raport postępu” w oknie „Eksport”.
 * Wzorzec `listy-dom-pietrowy` (galeria = `model-wg-list.oczekiwane.json`, postęp = `listy-dom-pietrowy.oczekiwane.json`)
 * i `finanse-dom` (wersja „dla banku”). Zdjęcia wstawiane do magazynu IndexedDB tej przeglądarki.
 */

const wzor = (n: string) => readFileSync(new URL(`../wzorcowe/${n}`, import.meta.url), 'utf8');
const PIETROWY = wzor('listy-dom-pietrowy.planer.json');
const FINANSE = wzor('finanse-dom.projekt.json');
const CENNIK: unknown = JSON.parse(wzor('kosztorys-dom.ceny-fikcyjne.json'));
const WARIANTY: unknown = JSON.parse(wzor('kosztorys-dom.warianty-fikcyjne.json'));
const ZALOZENIA = {
  id: 'zalozenia-testowe',
  wersja: '0.1.0',
  zweryfikowane: false,
  uwaga: 'Założenia testowe.',
  lawaSzerokoscMm: 500,
  lawaWysokoscMm: 300,
  scianaFundamentowaGruboscMm: 250,
  scianaFundamentowaWysokoscMm: 600,
  gruboscScianBudynkowMm: 250,
};
interface Galeria {
  przed: { id: string; data: string | null }[];
  po: { id: string; data: string | null }[];
}
const OCZEKIWANE = JSON.parse(wzor('model-wg-list.oczekiwane.json')) as {
  galeriaZPlanem: Record<string, Galeria>;
};
const POSTEP = (
  JSON.parse(wzor('listy-dom-pietrowy.oczekiwane.json')) as {
    postepCalosci: { zrobione: number; obowiazujace: number; procent: number };
  }
).postepCalosci;
const KLUCZ = 'planer-dzialki:funkcje';
const DZIEN = '2027-09-15';

interface Opcje {
  plik?: string;
  pref?: unknown;
  share?: boolean;
}

async function otworz(page: Page, o: Opcje = {}) {
  await page.clock.setFixedTime(new Date(`${DZIEN}T10:00:00`));
  await page.addInitScript(
    ([pref, share, d]) => {
      const w = window as unknown as Record<string, unknown>;
      w.__PLANER_KOSZTORYS__ = d;
      w.__udostepnione = [];
      if (pref !== null && localStorage.getItem('planer-dzialki:funkcje') === null)
        localStorage.setItem('planer-dzialki:funkcje', JSON.stringify(pref));
      if (share) {
        Object.defineProperty(navigator, 'canShare', { value: () => true, configurable: true });
        Object.defineProperty(navigator, 'share', {
          configurable: true,
          value: async (dane: { files?: File[] }) => {
            for (const f of dane.files ?? [])
              (w.__udostepnione as unknown[]).push({ nazwa: f.name, typ: f.type, rozmiar: f.size });
          },
        });
      }
    },
    [
      o.pref ?? null,
      o.share ?? false,
      { cennik: CENNIK, zalozenia: ZALOZENIA, warianty: WARIANTY },
    ] as const,
  );
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
  await page.getByTestId('wybor-pliku').setInputFiles({
    name: 'projekt.planer.json',
    mimeType: 'application/json',
    buffer: Buffer.from(o.plik ?? PIETROWY),
  });
  await expect(page.locator('main').getByRole('status')).toContainText('Otwarto plik');
}

/** Wstawia do magazynu zdjęć prawdziwe JPEG-i (jeden duży z szumem — musi zostać zmniejszony). */
async function wstawZdjecia(page: Page, idy: string[]) {
  await page.evaluate(async (ids) => {
    const jpeg = async (szer: number, wys: number, szum: boolean) => {
      const p = document.createElement('canvas');
      p.width = szer;
      p.height = wys;
      const c = p.getContext('2d') as CanvasRenderingContext2D;
      c.fillStyle = '#4a7';
      c.fillRect(0, 0, szer, wys);
      if (szum) {
        const d = c.getImageData(0, 0, szer, wys);
        for (let i = 0; i < d.data.length; i += 4) {
          d.data[i] = Math.random() * 255;
          d.data[i + 1] = Math.random() * 255;
          d.data[i + 2] = Math.random() * 255;
        }
        c.putImageData(d, 0, 0);
      }
      return new Promise<Blob>((ok) => p.toBlob((b) => ok(b as Blob), 'image/jpeg', 0.95));
    };
    const baza = await new Promise<IDBDatabase>((ok, blad) => {
      const r = indexedDB.open('planer-dzialki-zdjecia');
      r.onupgradeneeded = () => r.result.createObjectStore('zdjecia');
      r.onsuccess = () => ok(r.result);
      r.onerror = () => blad(r.error);
    });
    for (const [i, id] of ids.entries()) {
      const duze = i === 0;
      const obraz = await jpeg(duze ? 2400 : 400, duze ? 1600 : 300, duze);
      const miniatura = await jpeg(duze ? 320 : 160, duze ? 213 : 120, false);
      await new Promise<void>((ok, blad) => {
        const t = baza.transaction('zdjecia', 'readwrite');
        t.objectStore('zdjecia').put(
          {
            id,
            szerokoscPx: duze ? 2400 : 400,
            wysokoscPx: duze ? 1600 : 300,
            miniaturaSzerokoscPx: duze ? 320 : 160,
            miniaturaWysokoscPx: duze ? 213 : 120,
            typ: 'image/jpeg',
            bajty: obraz.size + miniatura.size,
            dodano: new Date().toISOString(),
            obraz,
            miniatura,
          },
          id,
        );
        t.oncomplete = () => ok();
        t.onerror = () => blad(t.error);
      });
    }
    baza.close();
  }, idy);
}

const plan = (page: Page) => page.getByTestId('plan-budowy');

async function rozwinEtap(page: Page, etap: string) {
  const przycisk = plan(page).getByTestId(`etap-${etap}`).getByRole('button').first();
  if ((await przycisk.getAttribute('aria-expanded')) !== 'true') await przycisk.click();
}

async function otworzOkno(page: Page) {
  await klikNaglowka(page, 'Eksport');
  const okno = page.getByTestId('okno-eksportu');
  await expect(okno).toBeVisible();
  return okno;
}

async function pobierz(page: Page, klik: () => Promise<void>) {
  const pobranie = page.waitForEvent('download');
  await klik();
  const plik = await pobranie;
  return { nazwa: plik.suggestedFilename(), bajty: readFileSync((await plik.path()) ?? '') };
}

const idyZdjec = (g: Galeria) => [...g.przed, ...g.po].map((z) => z.id);

test.describe('galeria „Zdjęcia przed / po”', () => {
  test('etapy planu: kolejność i podział = oczekiwane; brak zdjęcia = zastępnik', async ({
    page,
  }) => {
    await otworz(page);
    await expect(plan(page)).toBeVisible();
    let sprawdzone = 0;
    for (const [etap, g] of Object.entries(OCZEKIWANE.galeriaZPlanem)) {
      if ((await plan(page).getByTestId(`etap-${etap}`).count()) === 0) continue;
      await rozwinEtap(page, etap);
      const galeria = plan(page).getByTestId(`etap-${etap}`).getByTestId('galeria-etapu');
      const oczekiwane = idyZdjec(g);
      if (oczekiwane.length === 0) {
        await expect(galeria).toHaveCount(0);
        continue;
      }
      await expect(galeria.getByTestId('galeria-zdjecie')).toHaveCount(oczekiwane.length);
      expect(
        await galeria
          .getByTestId('galeria-zdjecie')
          .evaluateAll((l) => l.map((e) => (e as HTMLElement).dataset.id)),
      ).toEqual(oczekiwane);
      // Podział: grupy „Przed…” i „Po” mają właściwą liczbę miniatur.
      const przed = galeria.getByRole('list', { name: /^Przed zakryciem/ });
      await expect(przed.getByTestId('galeria-zdjecie')).toHaveCount(g.przed.length);
      const po = galeria.getByRole('list', { name: /^Po odbiorze \(/ });
      await expect(po.getByTestId('galeria-zdjecie')).toHaveCount(g.po.length);
      // E22-14f2: jedna linia zbiorcza zamiast podpisu przy każdym zdjęciu.
      await expect(galeria.getByTestId('zdjecie-brak')).toHaveCount(0);
      await expect(galeria.getByTestId('galeria-brak')).toContainText(
        `${oczekiwane.length} ${oczekiwane.length === 1 ? 'zdjęcie' : oczekiwane.length < 5 ? 'zdjęcia' : 'zdjęć'} na innym urządzeniu`,
      );
      sprawdzone++;
    }
    expect(sprawdzone).toBeGreaterThanOrEqual(5);
  });

  test('zdjęcia z magazynu: miniatury i podgląd (Esc oddaje fokus)', async ({ page }) => {
    await otworz(page);
    const g = OCZEKIWANE.galeriaZPlanem['stan-zero'] as Galeria;
    await wstawZdjecia(page, idyZdjec(g));
    await rozwinEtap(page, 'stan-zero');
    const galeria = plan(page).getByTestId('etap-stan-zero').getByTestId('galeria-etapu');
    await expect(galeria.getByTestId('miniatura')).toHaveCount(3);
    await expect(galeria.getByTestId('zdjecie-brak')).toHaveCount(0);
    const pierwsza = galeria.getByRole('button', { name: 'Powiększ zdjęcie' }).first();
    await pierwsza.click();
    await expect(page.getByRole('dialog', { name: 'Podgląd zdjęcia' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog', { name: 'Podgląd zdjęcia' })).toHaveCount(0);
    await expect(pierwsza).toBeFocused();
  });

  test('funkcja „Raport postępu” wyłączona: bez galerii i bez sekcji w oknie „Eksport”', async ({
    page,
  }) => {
    await otworz(page, { pref: { v: 1, f: 2, z: 'wlasny', wyl: ['raport-postepu'] } });
    await rozwinEtap(page, 'stan-zero');
    await expect(plan(page).getByTestId('galeria-etapu')).toHaveCount(0);
    const okno = await otworzOkno(page);
    await expect(okno.getByTestId('eksport-raportu')).toHaveCount(0);
  });
});

test.describe('„Raport postępu” w oknie „Eksport”', () => {
  test('dla rodziny: PDF z postępem, bez kwot; zdjęcia zmniejszone (PDF < 3 MB)', async ({
    page,
  }) => {
    await otworz(page);
    const g = OCZEKIWANE.galeriaZPlanem['stan-zero'] as Galeria;
    await wstawZdjecia(page, idyZdjec(g));
    const okno = await otworzOkno(page);
    const raport = okno.getByTestId('eksport-raportu');
    await expect(raport).toBeVisible();
    // Domyślnie: wersja „dla rodziny”, wszystkie etapy ze zdjęciami wybrane.
    await expect(raport.getByRole('radio', { name: /^Dla rodziny/ })).toBeChecked();
    await expect(raport.getByRole('checkbox', { name: /^Stan zero/ })).toBeChecked();
    const wszystkie = Object.values(OCZEKIWANE.galeriaZPlanem).reduce(
      (s, e) => s + e.przed.length + e.po.length,
      0,
    );
    await expect(raport.getByTestId('raport-liczba-zdjec')).toContainText(
      `Zdjęć w raporcie: ${Math.min(24, wszystkie)}`,
    );
    const plik = await pobierz(page, async () => {
      await raport.getByRole('button', { name: 'Pobierz PDF: raport postępu' }).click();
      // Zdjęcia w raporcie → ostrzeżenie RODO z potwierdzeniem.
      const dialog = page.getByRole('alertdialog');
      await expect(dialog).toContainText('Zdjęcia z budowy');
      await dialog.getByRole('button', { name: 'Pobierz raport' }).click();
    });
    expect(plik.nazwa).toBe(`raport-postepu-dla-rodziny-projekt-${DZIEN}.pdf`);
    expect(plik.bajty.subarray(0, 5).toString()).toBe('%PDF-');
    expect(plik.bajty.length).toBeLessThan(3_000_000);
    expect(plik.bajty.toString('latin1')).toMatch(/\/Subtype\s*\/Image/);
    const tekst = await tekstPdf(plik.bajty);
    expect(tekst).toContain('Raport postępu budowy');
    expect(tekst).toContain(
      `Postęp całości: ${POSTEP.zrobione} z ${POSTEP.obowiazujace} zrobione (${POSTEP.procent} %`,
    );
    expect(tekst).toContain('nie jest protokołem odbioru i nie zastępuje dokumentów');
    expect(tekst).not.toContain('zł');
    expect(tekst).not.toContain('Transze i braki');
    await expect(raport.getByTestId('stan-raportu')).toContainText('Zapisano raport-postepu-');
  });

  test('bez zdjęć i bez zgody: pobranie bez pytania; nazwa i adres tylko po zgodzie', async ({
    page,
  }) => {
    const projekt = {
      ...(JSON.parse(PIETROWY) as Record<string, unknown>),
      info: { name: 'Dom Żółty', address: 'ul. Polna 7, Łódź' },
    };
    await otworz(page, { plik: JSON.stringify(projekt) });
    const okno = await otworzOkno(page);
    const raport = okno.getByTestId('eksport-raportu');
    // Wyłącz wszystkie etapy ze zdjęciami — raport bez zdjęć.
    await expect(raport.getByRole('checkbox', { name: /^Stan zero/ })).toBeVisible();
    for (const pole of await raport.getByRole('checkbox', { name: /\(\d+\)$/ }).all())
      await pole.uncheck();
    await expect(raport.getByTestId('raport-liczba-zdjec')).toContainText('Zdjęć w raporcie: 0');
    const bez = await pobierz(page, () =>
      raport.getByRole('button', { name: 'Pobierz PDF: raport postępu' }).click(),
    );
    expect(bez.nazwa).toBe(`raport-postepu-dla-rodziny-projekt-${DZIEN}.pdf`);
    const tekstBez = await tekstPdf(bez.bajty);
    expect(tekstBez).not.toContain('Polna');
    expect(tekstBez).not.toContain('Żółty');

    await raport.getByRole('checkbox', { name: 'Dołącz nazwę projektu i adres' }).check();
    await expect(raport.getByTestId('raport-ostrzezenie')).toContainText('adres');
    const z = await pobierz(page, async () => {
      await raport.getByRole('button', { name: 'Pobierz PDF: raport postępu' }).click();
      const dialog = page.getByRole('alertdialog');
      await expect(dialog).toContainText('Nazwa projektu i adres');
      await dialog.getByRole('button', { name: 'Pobierz raport' }).click();
    });
    expect(z.nazwa).toBe(`raport-postepu-dla-rodziny-Dom_Zolty-${DZIEN}.pdf`);
    const tekst = await tekstPdf(z.bajty);
    expect(tekst).toContain('Polna 7');
    expect(tekst).toContain('Dom Żółty');
  });

  test('„Udostępnij” tylko przy Web Share; plik PDF trafia do arkusza', async ({ page }) => {
    await otworz(page);
    const okno = await otworzOkno(page);
    // Bez podstawki — brak przycisku.
    await expect(okno.getByRole('button', { name: 'Udostępnij raport postępu' })).toHaveCount(
      await page.evaluate(() => (typeof navigator.canShare === 'function' ? 1 : 0)),
    );
  });
});

test.describe('„Raport postępu” z Web Share', () => {
  test('Udostępnij: potwierdzenie RODO, potem arkusz z plikiem PDF', async ({ page }) => {
    await otworz(page, { share: true });
    const okno = await otworzOkno(page);
    const udostepnij = okno.getByRole('button', { name: 'Udostępnij raport postępu' });
    await expect(udostepnij).toBeVisible();
    await udostepnij.click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Udostępnij raport' }).click();
    await expect
      .poll(async () =>
        page.evaluate(
          () => (window as unknown as { __udostepnione: unknown[] }).__udostepnione.length,
        ),
      )
      .toBe(1);
    const lista = await page.evaluate(
      () =>
        (window as unknown as { __udostepnione: { nazwa: string; typ: string }[] }).__udostepnione,
    );
    expect(lista[0]?.nazwa).toBe(`raport-postepu-dla-rodziny-projekt-${DZIEN}.pdf`);
    expect(lista[0]?.typ).toBe('application/pdf');
  });
});

test.describe('„Raport postępu” a finanse', () => {
  test('zestaw „Prosty”: raport dostępny, ale tylko „dla rodziny” (finanse wyłączone)', async ({
    page,
  }) => {
    await otworz(page, { pref: { v: 1, z: 'prosty', wyl: ['ceny'] } });
    const okno = await otworzOkno(page);
    const raport = okno.getByTestId('eksport-raportu');
    await expect(raport).toBeVisible();
    // Jedna wersja — bez wyboru wersji (radio jednopozycyjnego nie ma).
    await expect(raport.getByRole('radio')).toHaveCount(0);
  });

  test('„dla banku”: kwoty, transze i braki z finansów; „dla rodziny” bez kwot', async ({
    page,
  }) => {
    await otworz(page, { plik: FINANSE });
    const okno = await otworzOkno(page);
    const raport = okno.getByTestId('eksport-raportu');
    await expect(raport.getByRole('radio', { name: /^Z kwotami/ })).toBeVisible();
    await raport.getByRole('radio', { name: /^Z kwotami/ }).check();
    await expect(raport.getByTestId('raport-ostrzezenie')).toContainText('finansowe');
    for (const pole of await raport.getByRole('checkbox', { name: /\(\d+\)$/ }).all())
      await pole.uncheck();
    const bank = await pobierz(page, async () => {
      await raport.getByRole('button', { name: 'Pobierz PDF: raport postępu' }).click();
      await page.getByRole('alertdialog').getByRole('button', { name: 'Pobierz raport' }).click();
    });
    expect(bank.nazwa).toBe(`raport-postepu-dla-banku-projekt-${DZIEN}.pdf`);
    const tekst = await tekstPdf(bank.bajty);
    expect(tekst).toContain('Transze i braki');
    expect(tekst).toContain('Transza 1');
    expect(tekst).toContain('zł');

    await raport.getByRole('radio', { name: /^Dla rodziny/ }).check();
    const rodzina = await pobierz(page, () =>
      raport.getByRole('button', { name: 'Pobierz PDF: raport postępu' }).click(),
    );
    const tekstRodziny = await tekstPdf(rodzina.bajty);
    expect(tekstRodziny).not.toContain('zł');
    expect(tekstRodziny).not.toContain('Transza 1');
  });
});

test.afterEach(async ({ page }) => {
  await page.evaluate((k) => localStorage.removeItem(k), KLUCZ).catch(() => undefined);
});
