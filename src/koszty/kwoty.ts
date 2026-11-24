import { porazka, sukces, type Wynik } from '@/wspolne/wynik';
import { DZIELNIK_JEDNOSTKI, type JednostkaCennika } from './jednostki';

/**
 * Arytmetyka kwot (E17-02b, ADR-042). Kwoty to grosze (liczby całkowite), stawki VAT — punkty
 * bazowe (12,5 % = 1250). Iloczyny ilości (do 10¹⁵ mm³) i ceny (do 10¹¹ gr) przekraczają 2⁵³,
 * więc liczymy na `BigInt`; zaokrąglenie do grosza następuje raz, połowa w górę. Żadnych
 * liczb zmiennoprzecinkowych.
 */

export const PUNKTY_BAZOWE = 10_000;

/** Największa kwota przyjmowana z klawiatury: 10¹¹ gr (jak w schemacie). */
export const MAKS_KWOTA_WPISANA_GR = 100_000_000_000;

const NBSP = ' ';

/** Dzielenie całkowite z zaokrągleniem połowy w górę (liczniki i mianowniki nieujemne). */
function dzielPolowaWGore(licznik: bigint, mianownik: bigint): bigint {
  return (2n * licznik + mianownik) / (2n * mianownik);
}

/**
 * Wartość pozycji w groszach: `⌊(2·ilość·(10000+zapasBp)·cena + D) / (2D)⌋`, `D = 10000·dzielnik`
 * jednostki (m 10³, m² 10⁶, m³ 10⁹, szt/kpl 1). Wynik może przekroczyć 2⁵³ — stąd `bigint`.
 */
export function mnozKwote(
  ilosc: number,
  jednostka: JednostkaCennika,
  cenaGr: number,
  zapasBp = 0,
): bigint {
  for (const x of [ilosc, cenaGr, zapasBp]) {
    if (!Number.isSafeInteger(x) || x < 0) {
      throw new RangeError(`Liczba całkowita nieujemna oczekiwana (jest ${x})`);
    }
  }
  const D = BigInt(PUNKTY_BAZOWE) * BigInt(DZIELNIK_JEDNOSTKI[jednostka]);
  return dzielPolowaWGore(BigInt(ilosc) * BigInt(PUNKTY_BAZOWE + zapasBp) * BigInt(cenaGr), D);
}

/** VAT od kwoty netto: `⌊(2·netto·st + 10000) / 20000⌋`. */
export function vatOdNetto(nettoGr: bigint, stawkaBp: number): bigint {
  return dzielPolowaWGore(nettoGr * BigInt(stawkaBp), BigInt(PUNKTY_BAZOWE));
}

/** Rozbicie kwoty brutto na netto i VAT: netto = ⌊(2·10⁴·brutto + (10⁴+st)) / (2·(10⁴+st))⌋. */
export function rozbijBrutto(
  bruttoGr: bigint,
  stawkaBp: number,
): { nettoGr: bigint; vatGr: bigint } {
  const nettoGr = dzielPolowaWGore(
    bruttoGr * BigInt(PUNKTY_BAZOWE),
    BigInt(PUNKTY_BAZOWE + stawkaBp),
  );
  return { nettoGr, vatGr: bruttoGr - nettoGr };
}

/** Grosze → „1 234,56 zł” (spacje nierozdzielające, bez `toFixed`). */
export function formatujKwote(gr: number | bigint): string {
  const w = BigInt(gr);
  const znak = w < 0n ? '-' : '';
  const abs = w < 0n ? -w : w;
  const zl = (abs / 100n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, NBSP);
  return `${znak}${zl},${(abs % 100n).toString().padStart(2, '0')}${NBSP}zł`;
}

const SEPARATOR_TYSIECY = /^\d{1,3}(?:[ \u00a0\u202f]\d{3})+$/;

/**
 * Tekst → grosze, na cyfrach: spacje tysięcy, przecinek lub kropka dziesiętna (najwyżej 2 miejsca),
 * opcjonalne „zł”/„PLN”. „1 234,56” → 123456; „1,234” (3 miejsca) i „-5” odrzucone; kwota > 10¹¹ gr
 * odrzucona.
 */
export function parsujKwote(tekst: string): Wynik<number> {
  const t = tekst
    .trim()
    .replace(/\s*(zł|PLN)$/i, '')
    .trim();
  if (t === '') return porazka('Wpisz kwotę.');
  if (t.startsWith('-') || t.startsWith('−')) return porazka('Kwota nie może być ujemna.');
  const [calkowita, ulamek, ...reszta] = t.split(/[,.]/);
  if (reszta.length > 0 || calkowita === undefined) return porazka('Niepoprawna kwota.');
  if (!/^\d+$/.test(calkowita) && !SEPARATOR_TYSIECY.test(calkowita)) {
    return porazka('Niepoprawna kwota.');
  }
  if (ulamek === '') return porazka('Niepoprawna kwota.'); // „12.” albo „12,” — brak cyfr po znaku
  if (ulamek !== undefined && !/^\d{1,2}$/.test(ulamek)) {
    return porazka('Najwyżej 2 miejsca po przecinku.');
  }
  const gr = BigInt(calkowita.replace(/\D/g, '')) * 100n + BigInt((ulamek ?? '').padEnd(2, '0'));
  if (gr > BigInt(MAKS_KWOTA_WPISANA_GR)) return porazka('Kwota jest za duża.');
  return sukces(Number(gr));
}
