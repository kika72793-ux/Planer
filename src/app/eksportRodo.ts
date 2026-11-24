import type { Operacja, Projekt } from '@/projekt/schemat';
import { SKANY, WYDATKI, ZDJECIA, zLiczba } from '@/wspolne/liczebniki';

/**
 * Ostrzeżenie przy eksporcie pliku (RODO): kontakty wykonawców są w pliku, zdjęcia nie (tylko ich
 * id — zostają w tej przeglądarce). Plik niesie też `history`: usunięty wykonawca albo wpis notatnika
 * nadal są w dzienniku operacji, więc sprawdzamy i jego. Wydatki oraz baza cen (sklepy, notowania) —
 * też. Brak tych danych → `null`.
 */

/** Operacje z historii (z rozwinięciem `batch`). */
function operacje(op: Operacja): Operacja[] {
  return op.type === 'batch' ? op.ops.flatMap(operacje) : [op];
}

export function ostrzezenieEksportu(
  projekt: Pick<Projekt, 'construction'> &
    Partial<Pick<Projekt, 'history' | 'costs' | 'checks' | 'info'>>,
): string | null {
  const b = projekt.construction;
  const zHistorii = (projekt.history ?? []).flatMap((h) => operacje(h.op));
  const kontaktWHistorii = zHistorii.some(
    (o) => o.type === 'setContractor' && o.contractor.contact,
  );
  const wpisyWHistorii = zHistorii.some((o) => o.type === 'setJournalEntry');
  const wydatkiWHistorii = zHistorii.some((o) => o.type === 'setExpense');
  const bazaCenWHistorii = zHistorii.some((o) =>
    ['setShop', 'removeShop', 'setPriceQuote', 'removePriceQuote', 'mergePriceBook'].includes(
      o.type,
    ),
  );
  // Finanse budowy (E22-03b): transze, rata i zmiany zakresu — kwoty kredytu i umów; w historii także po usunięciu.
  const finWHistorii = zHistorii.some((o) =>
    ['setTranche', 'removeTranche', 'setLoan', 'setScopeChange', 'removeScopeChange'].includes(
      o.type,
    ),
  );
  const finansow =
    (projekt.costs?.tranches?.length ?? 0) +
    (projekt.costs?.changes?.length ?? 0) +
    (projekt.costs?.loan ? 1 : 0);
  // Listy kontrolne (E21-05b): „kto” i notatki punktów to dane osobowe; w historii także po usunięciu.
  const stanyList = Object.values(projekt.checks?.state ?? {});
  const osobowyStan = (s: (typeof stanyList)[number]) =>
    s.who !== undefined ||
    s.notes !== undefined ||
    (s.protocols?.some((p) => p.signedBy !== undefined || p.notes !== undefined) ?? false);
  const wpisyList = stanyList.filter(osobowyStan).length;
  const zdjeciaList = stanyList.reduce(
    (s, x) => s + (x.photos?.length ?? 0) + (x.coveredPhotos?.length ?? 0),
    0,
  );
  const listyWHistorii = zHistorii.some(
    (o) => o.type === 'setCheckState' && o.state !== null && osobowyStan(o.state),
  );
  // Karta „Projekt” (E21-06c): inwestor, adres i autor to dane osobowe; w historii także po usunięciu.
  const osoboweInfo = (i: { investor?: string; address?: string; author?: string } | null) =>
    [
      i?.investor !== undefined && 'inwestor',
      i?.address !== undefined && 'adres',
      i?.author !== undefined && 'autor',
    ].filter((c): c is string => c !== false);
  const infoWHistorii = zHistorii.some(
    (o) => o.type === 'setProjectInfo' && osoboweInfo(o.info).length > 0,
  );
  const czesci: string[] = [];
  const zInfo = osoboweInfo(projekt.info ?? null);
  if (zInfo.length > 0 || infoWHistorii) {
    czesci.push(
      `Plik zawiera dane z karty „Projekt”${
        zInfo.length > 0 ? ` (${zInfo.join(', ')})` : ''
      } — dane osobowe, także w historii zmian. Przed udostępnieniem pliku pamiętaj o RODO.`,
    );
  }
  if (b?.contractors.some((w) => w.contact) || kontaktWHistorii) {
    czesci.push(
      'Plik zawiera dane kontaktowe wykonawców (dane osobowe) — także w historii zmian. Przed udostępnieniem pliku pamiętaj o RODO.',
    );
  }
  const zdjecia = b?.journal.reduce((s, w) => s + w.photos.length, 0) ?? 0;
  if (zdjecia > 0 || wpisyWHistorii) {
    czesci.push(
      zdjecia > 0
        ? `Wpisy notatnika mają ${zLiczba(zdjecia, ZDJECIA)} — zdjęcia zostają w tej przeglądarce i nie są w pliku; treść wpisów jest w pliku (także w historii zmian).`
        : 'Plik zawiera treść wpisów notatnika w historii zmian.',
    );
  }
  // Wydatki (E17-03b): kwoty, sprzedawcy i numery dokumentów — dane finansowe i osobowe; skanów w pliku nie ma.
  const wydatki = projekt.costs?.expenses ?? [];
  if (wydatki.length > 0 || wydatkiWHistorii) {
    const skany = wydatki.reduce((s, w) => s + w.photos.length, 0);
    czesci.push(
      `Plik zawiera wydatki (kwoty, sprzedawców, numery dokumentów) — dane finansowe i osobowe, także w historii zmian${
        skany > 0
          ? `; ${zLiczba(skany, SKANY)} — skany zostają w tej przeglądarce i nie są w pliku`
          : ''
      }.`,
    );
  }
  // Baza cen (E18, ADR-047): sklepy (nazwy, regiony, notatki, szablony adresów) i notowania cen
  // z notatkami o źródle — w pliku projektu, także w historii zmian.
  const sklepy = projekt.costs?.shops?.length ?? 0;
  const notowania = projekt.costs?.quotes?.length ?? 0;
  if (sklepy > 0 || notowania > 0 || bazaCenWHistorii) {
    czesci.push(
      `Plik zawiera bazę cen (sklepy: ${sklepy}, notowania: ${notowania} — nazwy sklepów, ceny, notatki o źródłach), także w historii zmian. Przed udostępnieniem pliku pamiętaj o RODO.`,
    );
  }
  if (finansow > 0 || finWHistorii) {
    czesci.push(
      'Plik zawiera dane finansowe budowy (transze kredytu, ratę, zmiany zakresu i aneksy) — także w historii zmian. Przed udostępnieniem pliku pamiętaj o RODO.',
    );
  }
  if (wpisyList > 0 || listyWHistorii) {
    czesci.push(
      `Plik zawiera notatki, wykonawców i podpisujących protokoły przy punktach list kontrolnych${
        wpisyList > 0 ? ` (${wpisyList})` : ''
      } — dane osobowe, także w historii zmian${
        zdjeciaList > 0
          ? `; zdjęcia z list (${zLiczba(zdjeciaList, ZDJECIA)}) zostają w tej przeglądarce i nie są w pliku`
          : ''
      }. Przed udostępnieniem pliku pamiętaj o RODO.`,
    );
  }
  // Dane z historii: wskazujemy wyjście (E23-06a) — plik bez historii albo jej wyczyszczenie.
  if (
    czesci.length > 0 &&
    (kontaktWHistorii ||
      wpisyWHistorii ||
      wydatkiWHistorii ||
      bazaCenWHistorii ||
      finWHistorii ||
      listyWHistorii ||
      infoWHistorii)
  ) {
    czesci.push(
      'Historię zmian możesz wyczyścić w Historii wersji albo zapisać plik bez niej (opcja w Historii wersji).',
    );
  }
  return czesci.length > 0 ? czesci.join(' ') : null;
}

/**
 * Ostrzeżenie przy eksporcie wydatków do CSV (E17-05c): plik niesie sprzedawców i numery dokumentów
 * (bez historii zmian i bez skanów). Brak wydatków → `null`.
 */
export function ostrzezenieEksportuWydatkow(
  projekt: Partial<Pick<Projekt, 'costs'>>,
): string | null {
  const ile = projekt.costs?.expenses.length ?? 0;
  return ile > 0
    ? `Plik zawiera ${zLiczba(ile, WYDATKI)} (kwoty, sprzedawców, numery dokumentów) — dane finansowe i osobowe. Skanów w pliku nie ma. Przed udostępnieniem pliku pamiętaj o RODO.`
    : null;
}

/**
 * Ostrzeżenie przy eksporcie PDF list kontrolnych (E21-06b): wydruk niesie „kto” i skróconą notatkę
 * punktów z wybranego zakresu (`idPunktow`; `null` = wszystkie) — dane osobowe. Bez historii zmian
 * i bez zdjęć. Brak takich wpisów → `null`.
 */
export function ostrzezenieEksportuListyPdf(
  checks: Projekt['checks'],
  idPunktow: ReadonlySet<string> | null,
): string | null {
  const ile = Object.entries(checks?.state ?? {}).filter(
    ([id, s]) =>
      (idPunktow === null || idPunktow.has(id)) && (s.who !== undefined || s.notes !== undefined),
  ).length;
  return ile > 0
    ? `PDF zawiera notatki i wykonawców przy punktach list kontrolnych (${ile}) — dane osobowe. Zdjęć i historii zmian w nim nie ma. Przed udostępnieniem pliku pamiętaj o RODO.`
    : null;
}
