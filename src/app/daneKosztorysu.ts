import type { Proces } from '@/budowa/proces';
import { wczytajCennik, wczytajZalozenia, type Cennik, type Zalozenia } from '@/koszty/cennik';
import { wczytajWarianty, type DaneWariantow } from '@/koszty/warianty';
import type { Zestaw } from '@/reguly/schemat';
import { wczytajZestaw } from '@/reguly/zestaw';
import { wczytajKatalogMebli, type KatalogMebli } from '@/wnetrza/katalogMebli';
import { porazka, sukces, type Wynik } from '@/wspolne/wynik';
import { wczytajProcesBudowy } from './daneBudowy';

/**
 * Dane kosztorysu (E17-02c, ADR-042): cennik i założenia z `dane/ceny`, stawki VAT z `reguly/VAT.json`,
 * proces budowy (nazwy etapów) i — gdy projekt ma meble — katalog mebli. Wszystko dynamicznym
 * `import()` z leniwego panelu (nic z tego nie wchodzi do JS startowego). Udane wczytanie jest
 * pamiętane, nieudane — nie (ponowienie ładuje od nowa). W trybie e2e test może podstawić cennik,
 * założenia i warianty przez `window.__PLANER_KOSZTORYS__`.
 */

export interface DaneKosztorysu {
  proces: Proces;
  cennik: Cennik;
  zalozenia: Zalozenia;
  /** Warianty materiałowe (`dane/ceny/warianty.json`); `null` — nie wczytano (kosztorys działa bez nich). */
  warianty: DaneWariantow | null;
  /** Zestaw stawek VAT; `null`, gdy go nie wczytano (stawki wpisuje wtedy użytkownik). */
  vat: Zestaw | null;
}

interface PodmianaE2e {
  cennik?: unknown;
  zalozenia?: unknown;
  warianty?: unknown;
}

const podmiana = (): PodmianaE2e | undefined =>
  import.meta.env.MODE === 'e2e'
    ? (window as unknown as { __PLANER_KOSZTORYS__?: PodmianaE2e }).__PLANER_KOSZTORYS__
    : undefined;

async function zaladuj(): Promise<Wynik<DaneKosztorysu, string[]>> {
  const proces = await wczytajProcesBudowy();
  if (!proces.ok) return proces;
  const p = podmiana();
  const etapy = proces.wartosc.etapy.filter((e) => e.wycofany !== true).map((e) => e.id);
  const cennik = await wczytajCennik(
    () => (p?.cennik !== undefined ? Promise.resolve(p.cennik) : import('@dane/ceny/cennik.json')),
    etapy,
  );
  if (!cennik.ok) return cennik;
  const zalozenia = await wczytajZalozenia(() =>
    p?.zalozenia !== undefined ? Promise.resolve(p.zalozenia) : import('@dane/ceny/zalozenia.json'),
  );
  if (!zalozenia.ok) return zalozenia;
  // Warianty: błąd danych nie blokuje kosztorysu (elementy liczone ze wszystkich pozycji cennika).
  const warianty = await wczytajWarianty(
    () =>
      p?.warianty !== undefined ? Promise.resolve(p.warianty) : import('@dane/ceny/warianty.json'),
    cennik.wartosc,
  );
  // Brak zestawu VAT nie blokuje kosztorysu: stawki wpisuje użytkownik, a pozycje bez stawki są w netto.
  const vat = await import('@reguly-dane/VAT.json').then(
    (m) => {
      const w = wczytajZestaw(m.default);
      return w.ok ? w.wartosc : null;
    },
    () => null,
  );
  return sukces({
    proces: proces.wartosc,
    cennik: cennik.wartosc,
    zalozenia: zalozenia.wartosc,
    warianty: warianty.ok ? warianty.wartosc : null,
    vat,
  });
}

let dane: Promise<Wynik<DaneKosztorysu, string[]>> | null = null;

/** Dane kosztorysu; nieudane wczytanie nie jest zapamiętywane. */
export function wczytajDaneKosztorysu(): Promise<Wynik<DaneKosztorysu, string[]>> {
  const d = (dane ??= zaladuj().catch((e: unknown) =>
    porazka([`Nie udało się wczytać danych kosztorysu: ${e instanceof Error ? e.message : e}`]),
  ));
  void d.then((w) => {
    if (!w.ok && dane === d) dane = null;
  });
  return d;
}

/** Katalog mebli do przedmiaru (tylko dla projektu z meblami); błąd → `null` (meble z ostrzeżeniem). */
export async function wczytajKatalogDoKosztorysu(): Promise<KatalogMebli | null> {
  try {
    return await wczytajKatalogMebli(() => import('@dane/meble/katalog.json'));
  } catch {
    return null;
  }
}
