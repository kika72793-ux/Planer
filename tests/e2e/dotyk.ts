import type { CDPSession, Locator, Page } from '@playwright/test';

/*
 * E20-00b (ADR-048) — wspólny pomocnik gestów dotykowych. Wszystko przez CDP
 * `Input.dispatchTouchEvent`, więc przeglądarka wysyła prawdziwe zdarzenia `pointer*` z
 * `pointerType: 'touch'` (tylko Chromium, profile `telefon` i `tablet`). Współrzędne w pikselach CSS
 * widoku (jak `boundingBox`). Funkcje biorą sesję CDP (`sesjaDotyku(page)`) — jedną na test.
 */

export interface Punkt {
  x: number;
  y: number;
}

type TypDotyku = 'touchStart' | 'touchMove' | 'touchEnd' | 'touchCancel';

/** Sesja CDP do wysyłania dotyku na stronie. */
export const sesjaDotyku = (page: Page): Promise<CDPSession> => page.context().newCDPSession(page);

/** Niskopoziomowe zdarzenie dotyku; `punkty` = wszystkie aktualnie dotykające palce (id = indeks + 1). */
export async function dotyk(cdp: CDPSession, typ: TypDotyku, punkty: Punkt[]): Promise<void> {
  await cdp.send('Input.dispatchTouchEvent', {
    type: typ,
    touchPoints: punkty.map((p, i) => ({ x: p.x, y: p.y, id: i + 1 })),
  });
}

/** Środek widocznego elementu (piksele CSS widoku). */
export async function srodekElementu(cel: Locator): Promise<Punkt> {
  const box = await cel.boundingBox();
  if (!box) throw new Error('element bez obwiedni (niewidoczny?)');
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

const czekaj = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Krótkie dotknięcie. */
export async function stuknij(cdp: CDPSession, p: Punkt): Promise<void> {
  await dotyk(cdp, 'touchStart', [p]);
  await dotyk(cdp, 'touchEnd', []);
}

/** Dotknięcie przytrzymane `ms` milisekund (długie naciśnięcie), bez ruchu. */
export async function przytrzymaj(cdp: CDPSession, p: Punkt, ms: number): Promise<void> {
  await dotyk(cdp, 'touchStart', [p]);
  await czekaj(ms);
  await dotyk(cdp, 'touchEnd', []);
}

/** Przeciągnięcie jednym palcem z `od` do `do` w `kroki` równych krokach (domyślnie 8). */
export async function przeciagnij(
  cdp: CDPSession,
  od: Punkt,
  doP: Punkt,
  kroki = 8,
): Promise<void> {
  await dotyk(cdp, 'touchStart', [od]);
  for (let i = 1; i <= kroki; i++) {
    await dotyk(cdp, 'touchMove', [
      { x: od.x + ((doP.x - od.x) * i) / kroki, y: od.y + ((doP.y - od.y) * i) / kroki },
    ]);
  }
  await dotyk(cdp, 'touchEnd', []);
}

/** Dwa palce na poziomej osi przez `srodek`, w odległości `odstep` (px). */
const palce = (srodek: Punkt, odstep: number): [Punkt, Punkt] => [
  { x: srodek.x - odstep / 2, y: srodek.y },
  { x: srodek.x + odstep / 2, y: srodek.y },
];

/**
 * Szczypnięcie: dwa palce wokół `srodek`, odległość zmienia się z `odstep` (domyślnie 120 px) na
 * `odstep × skala` (skala > 1 — rozsuwanie, < 1 — zsuwanie), w `kroki` krokach.
 */
export async function szczypnij(
  cdp: CDPSession,
  srodek: Punkt,
  skala: number,
  { odstep = 120, kroki = 10 }: { odstep?: number; kroki?: number } = {},
): Promise<void> {
  await dotyk(cdp, 'touchStart', [palce(srodek, odstep)[0]]);
  await dotyk(cdp, 'touchStart', palce(srodek, odstep));
  for (let i = 1; i <= kroki; i++) {
    await dotyk(cdp, 'touchMove', palce(srodek, odstep * (1 + ((skala - 1) * i) / kroki)));
  }
  await dotyk(cdp, 'touchEnd', []);
}

/** Obrót dwoma palcami o `katStopnie` wokół `srodek` (promień `odstep / 2`, domyślnie 60 px). */
export async function obrocDwomaPalcami(
  cdp: CDPSession,
  srodek: Punkt,
  katStopnie: number,
  { odstep = 120, kroki = 10 }: { odstep?: number; kroki?: number } = {},
): Promise<void> {
  const r = odstep / 2;
  const para = (stopnie: number): [Punkt, Punkt] => {
    const a = (stopnie * Math.PI) / 180;
    const dx = r * Math.cos(a);
    const dy = r * Math.sin(a);
    return [
      { x: srodek.x - dx, y: srodek.y - dy },
      { x: srodek.x + dx, y: srodek.y + dy },
    ];
  };
  await dotyk(cdp, 'touchStart', [para(0)[0]]);
  await dotyk(cdp, 'touchStart', para(0));
  for (let i = 1; i <= kroki; i++) await dotyk(cdp, 'touchMove', para((katStopnie * i) / kroki));
  await dotyk(cdp, 'touchEnd', []);
}

/** Przesunięcie dwoma palcami (stała odległość) o `delta` względem `srodek`, w `kroki` krokach. */
export async function przesunDwomaPalcami(
  cdp: CDPSession,
  srodek: Punkt,
  delta: Punkt,
  { odstep = 120, kroki = 10 }: { odstep?: number; kroki?: number } = {},
): Promise<void> {
  await dotyk(cdp, 'touchStart', [palce(srodek, odstep)[0]]);
  await dotyk(cdp, 'touchStart', palce(srodek, odstep));
  for (let i = 1; i <= kroki; i++) {
    await dotyk(
      cdp,
      'touchMove',
      palce({ x: srodek.x + (delta.x * i) / kroki, y: srodek.y + (delta.y * i) / kroki }, odstep),
    );
  }
  await dotyk(cdp, 'touchEnd', []);
}

const poczatkoweRozmiary = new WeakMap<Page, { width: number; height: number }>();

/**
 * Klawiatura ekranowa: zmniejsza widok do `ulamek` wysokości początkowej (np. 0,5) i wysyła
 * `resize` na `visualViewport` (tak jak robi to Chrome na Androidzie). `ulamek` = 1 przywraca
 * pierwotny rozmiar. Zwraca wysokość widoku po zmianie (px).
 */
export async function klawiaturaEkranowa(page: Page, ulamek: number): Promise<number> {
  if (!(ulamek > 0 && ulamek <= 1)) throw new Error('ulamek musi być w (0, 1]');
  const start = poczatkoweRozmiary.get(page) ?? page.viewportSize();
  if (!start) throw new Error('brak rozmiaru widoku');
  poczatkoweRozmiary.set(page, start);
  const wysokosc = Math.round(start.height * ulamek);
  await page.setViewportSize({ width: start.width, height: wysokosc });
  await page.evaluate(() => {
    window.visualViewport?.dispatchEvent(new Event('resize'));
  });
  if (ulamek === 1) poczatkoweRozmiary.delete(page);
  return wysokosc;
}
