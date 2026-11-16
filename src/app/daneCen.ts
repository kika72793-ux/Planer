import { wczytajUstawieniaBazyCen, type UstawieniaBazyCen } from '@/koszty/bazaCen';
import { wczytajMaterialy, type ZestawMaterialow } from '@/koszty/materialy';
import { porazka, sukces, type Wynik } from '@/wspolne/wynik';

/**
 * Dane sekcji „Ceny i sklepy” (E18-01e, ADR-047): ustawienia bazy cen (próg „może być nieaktualna”)
 * i materiały — dynamicznym `import()` z leniwej sekcji, nic z tego nie wchodzi do JS startowego.
 * Materiały są dodatkiem: błąd ich danych nie blokuje bazy cen. Udane wczytanie jest pamiętane.
 */
export interface DaneCen {
  ustawienia: UstawieniaBazyCen;
  materialy: ZestawMaterialow | null;
}

async function zaladuj(): Promise<Wynik<DaneCen, string[]>> {
  const m = await import('@dane/ceny/baza-cen.json');
  const ustawienia = wczytajUstawieniaBazyCen((m as { default?: unknown }).default ?? m);
  if (!ustawienia.ok) return porazka([ustawienia.blad]);
  const materialy = await wczytajMaterialy(() => import('@dane/ceny/materialy.json')).catch(
    () => null,
  );
  return sukces({
    ustawienia: ustawienia.wartosc,
    materialy: materialy?.ok ? materialy.wartosc : null,
  });
}

let dane: Promise<Wynik<DaneCen, string[]>> | null = null;

/** Dane bazy cen; nieudane wczytanie nie jest zapamiętywane. */
export function wczytajDaneCen(): Promise<Wynik<DaneCen, string[]>> {
  const d = (dane ??= zaladuj().catch((e: unknown) =>
    porazka([`Nie udało się wczytać danych cen: ${e instanceof Error ? e.message : String(e)}`]),
  ));
  void d.then((w) => {
    if (!w.ok && dane === d) dane = null;
  });
  return d;
}
