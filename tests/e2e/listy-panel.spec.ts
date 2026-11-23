import { readFileSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { klikNaglowka } from './naglowek';

/*
 * E21-05a (ADR-049) — panel „Listy kontrolne” w panelu „Plan budowy”, na wzorcu `listy-dom`: listy
 * fikcyjne (4 etapy) + prawdziwy `stan-zero`, podstawione tylko w trybie e2e przez
 * `window.__PLANER_LISTY__`. Postęp porównujemy z ręcznym `listy-dom.listy-oczekiwane.json`.
 */

const wzor = (n: string) => readFileSync(new URL(`../wzorcowe/${n}`, import.meta.url), 'utf8');
const dane = (n: string) =>
  readFileSync(new URL(`../../dane/budowa/listy/${n}`, import.meta.url), 'utf8');
const PLIK = wzor('listy-dom.planer.json');
const OCZEKIWANE = JSON.parse(wzor('listy-dom.listy-oczekiwane.json')) as {
  postepEtapow: Record<string, { zrobione: number; obowiazujace: number; procent: number }>;
  postepCalosci: { zrobione: number; obowiazujace: number; procent: number };
  filtryStanZero: { 'do-zrobienia': number; moje: string[] };
};
const FIKCYJNE = JSON.parse(wzor('listy-fikcyjne.json')) as unknown[];
interface Punkt {
  id: string;
  tytul: string;
  poziom: string;
  szczegol?: string;
}
const STAN_ZERO = JSON.parse(dane('stan-zero.json')) as { punkty: Punkt[] };
const LISTY = [...FIKCYJNE, STAN_ZERO];
const NAZWY = Object.fromEntries(
  (JSON.parse(dane('indeks.json')) as { etapy: { id: string; nazwa: string }[] }).etapy.map((e) => [
    e.id,
    e.nazwa,
  ]),
) as Record<string, string>;
const tytul = (id: string) => STAN_ZERO.punkty.find((p) => p.id === id)?.tytul ?? id;
const KLUCZ = 'planer-dzialki:funkcje';

async function start(page: Page, preferencja?: unknown) {
  await page.clock.setFixedTime(new Date('2027-06-19T10:00:00'));
  await page.addInitScript(
    ([listy, pref, klucz]) => {
      (window as unknown as Record<string, unknown>).__PLANER_LISTY__ = { listy };
      if (pref !== null && localStorage.getItem(klucz as string) === null)
        localStorage.setItem(klucz as string, JSON.stringify(pref));
    },
    [LISTY, preferencja ?? null, KLUCZ] as const,
  );
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
  await page.getByTestId('wybor-pliku').setInputFiles({
    name: 'listy-dom.planer.json',
    mimeType: 'application/json',
    buffer: Buffer.from(PLIK),
  });
  await expect(page.locator('main').getByRole('status')).toContainText('Otwarto plik');
}

const plan = (page: Page) => page.getByTestId('plan-budowy');
const listy = (page: Page) => page.getByTestId('listy-kontrolne');
const etap = (page: Page, id: string) => page.getByTestId(`etap-listy-${id}`);
const cofnij = (page: Page) => page.getByRole('button', { name: /^Cofnij/ }).click();
const calosc = (page: Page) => listy(page).getByTestId('postep-calosci');

async function otworzListy(page: Page) {
  await plan(page).getByRole('tab', { name: 'Listy kontrolne' }).click();
  await expect(listy(page)).toBeVisible();
  await expect(listy(page).getByRole('list', { name: 'Etapy list kontrolnych' })).toBeVisible();
}

async function otworzEtap(page: Page, id: string): Promise<Locator> {
  const e = etap(page, id);
  const przycisk = e.getByRole('button', { name: new RegExp(`^${NAZWY[id]}`) });
  if ((await przycisk.getAttribute('aria-expanded')) !== 'true') await przycisk.click();
  return e;
}

const opis = (p: { zrobione: number; obowiazujace: number; procent: number }) =>
  `${p.zrobione} z ${p.obowiazujace} (${p.procent}%)`;

test('bez preferencji panel „Plan budowy” otwiera „Harmonogram”; listy są drugą zakładką', async ({
  page,
}) => {
  await start(page);
  const harmonogram = plan(page).getByRole('tab', { name: 'Harmonogram' });
  await expect(harmonogram).toHaveAttribute('aria-selected', 'true');
  await expect(plan(page).getByText('Początek budowy')).toBeVisible();
  await expect(plan(page).getByRole('tab', { name: 'Listy kontrolne' })).toHaveAttribute(
    'aria-selected',
    'false',
  );
  await expect(listy(page)).toHaveCount(0);
});

test('postęp etapów i całości zgodny z ręcznie policzonym wzorcem', async ({ page }) => {
  await start(page);
  await otworzListy(page);
  for (const [id, p] of Object.entries(OCZEKIWANE.postepEtapow)) {
    const e = etap(page, id);
    await expect(e.getByRole('progressbar', { name: `Postęp etapu ${NAZWY[id]}` })).toHaveAttribute(
      'aria-valuenow',
      String(p.procent),
    );
    await expect(e.getByTestId('postep-etapu-listy')).toHaveText(opis(p));
  }
  await expect(calosc(page)).toHaveText(opis(OCZEKIWANE.postepCalosci));
  await expect(
    listy(page).getByRole('progressbar', { name: 'Postęp wszystkich list' }),
  ).toHaveAttribute('aria-valuenow', String(OCZEKIWANE.postepCalosci.procent));
  await expect(listy(page).getByTestId('wersja-robocza')).toHaveCount(0);
  await otworzEtap(page, 'stan-zero');
  await expect(etap(page, 'stan-zero').getByTestId('wersja-robocza')).toContainText(
    'wersja robocza — nie sprawdzone przez osobę z uprawnieniami budowlanymi',
  );
  // Punkt spoza danych (stan bez punktu) trafia do „Punkty wycofane”.
  await expect(listy(page).getByTestId('punkty-wycofane')).toContainText('Punkty wycofane (1)');
});

test('odhaczenie punktu zmienia postęp, jedno „Cofnij” przywraca', async ({ page }) => {
  await start(page);
  await otworzListy(page);
  const e = await otworzEtap(page, 'stan-zero');
  const przed = OCZEKIWANE.postepEtapow['stan-zero'];
  if (!przed) throw new Error('brak wzorca');
  const kratka = e.getByRole('checkbox', { name: tytul('sz-wloty-zabezpieczone'), exact: true });
  await expect(kratka).not.toBeChecked();
  await kratka.check();
  await expect(kratka).toBeChecked();
  const po = { ...przed, zrobione: przed.zrobione + 1 };
  await expect(e.getByTestId('postep-etapu-listy')).toHaveText(
    opis({ ...po, procent: Math.floor((100 * po.zrobione) / po.obowiazujace) }),
  );
  await cofnij(page);
  await expect(kratka).not.toBeChecked();
  await expect(e.getByTestId('postep-etapu-listy')).toHaveText(opis(przed));
  await expect(calosc(page)).toHaveText(opis(OCZEKIWANE.postepCalosci));
});

test('„nie dotyczy” wyłącza punkt z postępu; jedno „Cofnij”', async ({ page }) => {
  await start(page);
  await otworzListy(page);
  const e = await otworzEtap(page, 'stan-zero');
  const przed = OCZEKIWANE.postepEtapow['stan-zero'];
  if (!przed) throw new Error('brak wzorca');
  const nazwa = tytul('sz-wloty-zabezpieczone');
  await e.getByRole('button', { name: `Nie dotyczy: ${nazwa}` }).click();
  await expect(e.getByRole('button', { name: `Nie dotyczy: ${nazwa}` })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(e.getByTestId('postep-etapu-listy')).toHaveText(
    opis({
      zrobione: przed.zrobione,
      obowiazujace: przed.obowiazujace - 1,
      procent: Math.floor((100 * przed.zrobione) / (przed.obowiazujace - 1)),
    }),
  );
  await cofnij(page);
  await expect(e.getByTestId('postep-etapu-listy')).toHaveText(opis(przed));
});

test('punkt z listy kontrolnej procedury (E4-09) jest wspólny z kreatorem procedury — w obie strony', async ({
  page,
}) => {
  await start(page);
  await page
    .getByRole('region', { name: 'Obiekty' })
    .getByRole('button', { name: /dom-1/ })
    .click();
  const kreator = page.getByTestId('lista-kontrolna');
  await kreator.scrollIntoViewIfNeeded();
  const wKreatorze = kreator.getByLabel('Mapa do celów projektowych');
  await expect(wKreatorze).toBeChecked();

  await otworzListy(page);
  const e = await otworzEtap(page, 'dzialka-formalnosci');
  const wListach = e.getByRole('checkbox', { name: 'Mapa do celów projektowych', exact: true });
  await expect(wListach).toBeChecked();
  await wListach.uncheck();
  await expect(wKreatorze).not.toBeChecked();

  // Odwrotnie: odhaczenie w kreatorze pokazuje punkt jako zrobiony w listach.
  await wKreatorze.check();
  await expect(wListach).toBeChecked();
});

test('filtr „moje” pokazuje oczekiwaną liczbę punktów, „do zrobienia” też', async ({ page }) => {
  await start(page);
  await otworzListy(page);
  const e = await otworzEtap(page, 'stan-zero');
  const filtr = listy(page).getByRole('group', { name: 'Filtr punktów' });
  await filtr.getByRole('button', { name: 'Moje' }).click();
  await expect(e.getByTestId('punkt-listy')).toHaveCount(OCZEKIWANE.filtryStanZero.moje.length);
  await expect(e.getByTestId('punkt-listy').first()).toHaveAttribute(
    'data-punkt',
    OCZEKIWANE.filtryStanZero.moje[0] ?? '',
  );
  await filtr.getByRole('button', { name: 'Do zrobienia' }).click();
  await expect(e.getByTestId('punkt-listy')).toHaveCount(OCZEKIWANE.filtryStanZero['do-zrobienia']);
});

test('„Co teraz” pokazuje najwyżej 3 punkty i prowadzi do punktu', async ({ page }) => {
  await start(page);
  await otworzListy(page);
  const teraz = listy(page).getByTestId('co-teraz');
  await expect(teraz.getByRole('listitem')).toHaveCount(3);
  await teraz
    .getByRole('button', { name: /^Pokaż na liście/ })
    .first()
    .click();
  await expect(listy(page).getByRole('checkbox').first()).toBeVisible();
});

test('punkt własny: dodanie, edycja, przeładowanie, usunięcie z potwierdzeniem i cofnięcie', async ({
  page,
}) => {
  await start(page);
  await otworzListy(page);
  await listy(page).getByRole('button', { name: 'Dodaj punkt własny' }).click();
  const f = listy(page).getByRole('form', { name: 'Nowy punkt własny' });
  await f.getByLabel('Tytuł punktu').fill('Zamówić geodetę');
  await f.getByLabel('Etap punktu').selectOption('projekt');
  await f.getByLabel('Dlaczego to ważne (opcjonalnie)').fill('Termin za dwa tygodnie.');
  await f.getByRole('button', { name: 'Dodaj punkt' }).click();
  const e = etap(page, 'projekt');
  const kratka = e.getByRole('checkbox', { name: 'Zamówić geodetę', exact: true });
  await expect(kratka).toBeVisible();
  await expect(calosc(page)).toHaveText(
    opis({
      ...OCZEKIWANE.postepCalosci,
      obowiazujace: OCZEKIWANE.postepCalosci.obowiazujace + 1,
      procent: Math.floor(
        (100 * OCZEKIWANE.postepCalosci.zrobione) / (OCZEKIWANE.postepCalosci.obowiazujace + 1),
      ),
    }),
  );

  // Edycja.
  await e.getByRole('button', { name: 'Edytuj punkt: Zamówić geodetę' }).click();
  const edycja = listy(page).getByRole('form', { name: 'Edycja punktu własnego' });
  await edycja.getByLabel('Tytuł punktu').fill('Zamówić geodetę na wytyczenie');
  await edycja.getByRole('button', { name: 'Zapisz punkt' }).click();
  await expect(
    e.getByRole('checkbox', { name: 'Zamówić geodetę na wytyczenie', exact: true }),
  ).toBeVisible();

  // Przeładowanie: punkt jest.
  await expect(page.locator('footer').getByRole('status')).toHaveText('Zapisano w przeglądarce');
  await page.reload();
  await expect(page.getByTestId('dzialka')).toBeVisible();
  await otworzListy(page);
  const e2 = await otworzEtap(page, 'projekt');
  await expect(
    e2.getByRole('checkbox', { name: 'Zamówić geodetę na wytyczenie', exact: true }),
  ).toBeVisible();

  // Usunięcie z potwierdzeniem; anulowanie niczego nie zmienia, „Cofnij” przywraca.
  await e2.getByRole('button', { name: 'Usuń punkt: Zamówić geodetę na wytyczenie' }).click();
  const okno = page.getByRole('alertdialog');
  await okno.getByRole('button', { name: 'Anuluj' }).click();
  await expect(
    e2.getByRole('checkbox', { name: 'Zamówić geodetę na wytyczenie', exact: true }),
  ).toBeVisible();
  await e2.getByRole('button', { name: 'Usuń punkt: Zamówić geodetę na wytyczenie' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Usuń punkt' }).click();
  await expect(
    e2.getByRole('checkbox', { name: 'Zamówić geodetę na wytyczenie', exact: true }),
  ).toHaveCount(0);
  await cofnij(page);
  await expect(
    e2.getByRole('checkbox', { name: 'Zamówić geodetę na wytyczenie', exact: true }),
  ).toBeVisible();
});

test('„Wyczyść listy”: potwierdzenie, migawka w Historii wersji, „Cofnij” przywraca', async ({
  page,
}) => {
  await start(page);
  await otworzListy(page);
  await listy(page).getByRole('button', { name: 'Wyczyść listy' }).click();
  const okno = page.getByRole('alertdialog');
  await okno.getByRole('button', { name: 'Anuluj' }).click();
  await expect(calosc(page)).toHaveText(opis(OCZEKIWANE.postepCalosci));

  await listy(page).getByRole('button', { name: 'Wyczyść listy' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Wyczyść listy' }).click();
  await expect(listy(page).getByRole('button', { name: 'Wyczyść listy' })).toHaveCount(0);
  await expect(calosc(page)).not.toHaveText(opis(OCZEKIWANE.postepCalosci));

  await klikNaglowka(page, 'Historia wersji');
  await expect(page.getByRole('region', { name: 'Historia wersji' })).toContainText(
    'Przed wyczyszczeniem list',
  );
  await page.keyboard.press('Escape');

  await cofnij(page);
  await expect(calosc(page)).toHaveText(opis(OCZEKIWANE.postepCalosci));
  await expect(listy(page).getByRole('button', { name: 'Wyczyść listy' })).toBeVisible();
});

test('poziom prosty: „Po co?” widoczne, szczegół pod „Jak to zrobić?”, punkty zaawansowane pod „Więcej punktów”', async ({
  page,
}) => {
  await start(page, { v: 1, z: 'prosty', wyl: ['ceny'], p: 'prosty', zz: false });
  await otworzListy(page);
  const e = await otworzEtap(page, 'stan-zero');
  const zaawansowane = STAN_ZERO.punkty.filter((p) => p.poziom === 'zaawansowany').length;
  await expect(e.getByTestId('po-co').first()).toBeVisible();
  await expect(e.getByTestId('szczegol')).toHaveCount(0);
  const wszystkie = await e.getByTestId('punkt-listy').count();
  const wiecejPunktow = e.getByRole('button', { name: `Więcej punktów (${zaawansowane})` });
  await expect(wiecejPunktow).toBeVisible();
  await e.getByRole('button', { name: 'Jak to zrobić?', exact: true }).first().click();
  await expect(e.getByTestId('szczegol')).toHaveCount(1);
  await wiecejPunktow.click();
  await expect(e.getByTestId('punkt-listy')).toHaveCount(wszystkie + zaawansowane);
  // E21-08e: w „Prostym” postęp liczy tylko punkty widoczne na tym poziomie (bez zaawansowanych),
  // więc liczby są mniejsze niż we wzorcu (pełny poziom, `postepEtapow`).
  const p = OCZEKIWANE.postepEtapow['stan-zero'];
  if (p) {
    const licznik = e.getByTestId('postep-etapu-listy');
    await expect(licznik).toHaveText(/^\d+ z \d+ \(\d+%\)$/);
    await expect(licznik).not.toHaveText(opis(p));
  }
});

test('poziom pełny: „Po co?” zwinięte i rozwijane przyciskiem', async ({ page }) => {
  await start(page);
  await otworzListy(page);
  const e = await otworzEtap(page, 'stan-zero');
  await expect(e.getByTestId('po-co')).toHaveCount(0);
  const przycisk = e.getByRole('button', { name: 'Po co?' }).first();
  await expect(przycisk).toHaveAttribute('aria-expanded', 'false');
  await przycisk.click();
  await expect(przycisk).toHaveAttribute('aria-expanded', 'true');
  await expect(e.getByTestId('po-co')).toHaveCount(1);
});

test('ekspert: szczegół w wierszu, j/k przesuwają fokus, x odhacza punkt z fokusem', async ({
  page,
}) => {
  await start(page, {
    v: 1,
    z: 'ekspert',
    wyl: ['asystent', 'podpowiedzi'],
    p: 'ekspert',
    zz: true,
  });
  await otworzListy(page);
  const e = await otworzEtap(page, 'stan-zero');
  await expect(e.getByTestId('szczegol').first()).toBeVisible();
  const kratki = e.getByRole('checkbox');
  await kratki.first().focus();
  await page.keyboard.press('j');
  await expect(kratki.nth(1)).toBeFocused();
  await page.keyboard.press('k');
  await expect(kratki.first()).toBeFocused();
  await page.keyboard.press('j');
  const przed = await kratki.nth(1).isChecked();
  await page.keyboard.press('x');
  expect(await kratki.nth(1).isChecked()).toBe(!przed);
  await expect(kratki.nth(1)).toBeFocused();
  await cofnij(page);
  expect(await kratki.nth(1).isChecked()).toBe(przed);
});

test('wyłączone „listy”: brak zakładki, plik z listami wczytuje się bez błędu', async ({
  page,
}) => {
  await start(page, { v: 1, wyl: ['listy'] });
  await expect(plan(page)).toBeVisible();
  await expect(plan(page).getByRole('tab')).toHaveCount(0);
  await expect(page.getByTestId('listy-kontrolne')).toHaveCount(0);
  await expect(plan(page).getByText('Początek budowy')).toBeVisible();
});

test('wyłączony „plan budowy” przy włączonych listach: osobny panel „Listy kontrolne”', async ({
  page,
}) => {
  await start(page, { v: 1, wyl: ['plan-budowy'] });
  await expect(plan(page)).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Listy kontrolne', level: 2 })).toBeVisible();
  await expect(calosc(page)).toHaveText(opis(OCZEKIWANE.postepCalosci));
});

test('klawiatura i role: zakładki strzałkami, nagłówki etapów, checkbox; cele ≥ 44 px na telefonie', async ({
  page,
}, info) => {
  await start(page);
  const zakladka = plan(page).getByRole('tab', { name: 'Harmonogram' });
  await zakladka.focus();
  await page.keyboard.press('ArrowRight');
  await expect(plan(page).getByRole('tab', { name: 'Listy kontrolne' })).toBeFocused();
  await expect(plan(page).getByRole('tab', { name: 'Listy kontrolne' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(listy(page)).toBeVisible();
  const naglowek = listy(page).getByRole('heading', { name: new RegExp(NAZWY['stan-zero'] ?? '') });
  await expect(naglowek).toBeVisible();
  const przycisk = naglowek.getByRole('button');
  await przycisk.focus();
  await page.keyboard.press('Enter');
  await expect(przycisk).toHaveAttribute('aria-expanded', 'true');
  const kratka = etap(page, 'stan-zero').getByRole('checkbox', {
    name: tytul('sz-wloty-zabezpieczone'),
    exact: true,
  });
  await kratka.focus();
  await page.keyboard.press('Space');
  await expect(kratka).toBeChecked();

  if (info.project.name === 'telefon') {
    for (const cel of [
      przycisk,
      etap(page, 'stan-zero')
        .locator('label')
        .filter({
          has: page.getByRole('checkbox', { name: tytul('sz-wloty-zabezpieczone'), exact: true }),
        }),
      etap(page, 'stan-zero').getByRole('button', { name: 'Po co?' }).first(),
      etap(page, 'stan-zero')
        .getByRole('button', { name: /^Nie dotyczy:/ })
        .first(),
      listy(page).getByRole('button', { name: 'Dodaj punkt własny' }),
    ]) {
      const ramka = await cel.boundingBox();
      expect(ramka?.height ?? 0).toBeGreaterThanOrEqual(43.5);
    }
  }
  const przewija = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth,
  );
  expect(przewija).toBe(false);
});

test('axe: panel list bez poważnych naruszeń (poziom pełny, etap otwarty)', async ({ page }) => {
  await start(page);
  await otworzListy(page);
  await otworzEtap(page, 'stan-zero');
  const wynik = await new AxeBuilder({ page })
    .include('[data-testid="listy-kontrolne"]')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  const ciezkie = wynik.violations
    .filter((n) => n.impact === 'serious' || n.impact === 'critical')
    .map((n) => `${n.id}: ${n.nodes.map((x) => x.target.join(' ')).join(' | ')}`);
  expect(ciezkie).toEqual([]);
});
