import { useEffect, useRef, useState } from 'react';
import { listaMigawek, type OpisMigawki, type PowodMigawki } from '@/zapis/autozapis';
import { Przycisk } from '@/ui/Przycisk';
import { useOknoModalne } from '@/ui/useOknoModalne';
import { PrzyciskPomocy } from './PrzyciskPomocy';

export const OPIS_POWODU: Record<PowodMigawki, string> = {
  reczna: 'zapisana ręcznie',
  okresowa: 'automatyczna',
  'przed-wczytaniem': 'przed otwarciem pliku',
  'przed-przywroceniem': 'przed przywróceniem wersji',
  'przed-migracja': 'sprzed aktualizacji aplikacji',
  'przed-importem': 'przed importem działki',
  'przed-gotowcem': 'przed wstawieniem gotowego układu',
  'przed-rysowaniem-granicy': 'przed narysowaniem nowej granicy',
  'przed-planem-z-mapy': 'przed wstawieniem planu miejscowego z mapy',
  'przed-asystentem': 'przed zmianą przez asystenta',
  'przed-importem-cen': 'Przed importem cen',
  'uszkodzony-autozapis': 'uszkodzony autozapis',
  'konflikt-kart': 'z innej karty przeglądarki',
};

/**
 * Panel „Historia wersji” — osobny plik, doczytywany dopiero po kliknięciu przycisku w pasku
 * (budżet JS startowego, E9-11b).
 */
export function HistoriaWersji({
  naPrzywroc,
  naZamknij,
}: {
  naPrzywroc: (id: string) => void;
  naZamknij: () => void;
}) {
  // Po zamknięciu fokus wraca do przycisku, który otworzył okno (E23-01b); Tab nie jest pułapką.
  useOknoModalne({ okno: useRef(null), naZamknij, zwrocFokus: true });
  const [migawki, ustawMigawki] = useState<OpisMigawki[] | string | null>(null);
  useEffect(() => {
    void listaMigawek().then((w) => ustawMigawki(w.ok ? w.wartosc : w.blad));
  }, []);
  return (
    <section
      aria-label="Historia wersji"
      onKeyDown={(e) => {
        if (e.key === 'Escape' && !(e.target instanceof HTMLInputElement)) naZamknij();
      }}
      className="karta p-4"
    >
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <h2 className="mr-auto font-semibold">Historia wersji</h2>
        <Przycisk onClick={naZamknij}>Zamknij</Przycisk>
        <PrzyciskPomocy panel="historia-wersji" tytul="Historia wersji" />
      </div>
      {migawki === null && <p className="text-tekst-slaby">Wczytywanie…</p>}
      {typeof migawki === 'string' && <p className="text-blad">{migawki}</p>}
      {Array.isArray(migawki) && migawki.length === 0 && (
        <p className="text-tekst-slaby">Brak zapisanych wersji.</p>
      )}
      {Array.isArray(migawki) && migawki.length > 0 && (
        <ul className="divide-y divide-obramowanie">
          {migawki.map((m) => (
            <li key={m.id} className="flex items-center justify-between gap-2 py-2">
              <span>
                {new Date(m.zapisano).toLocaleString('pl-PL')} —{' '}
                <span className="text-tekst-slaby">{OPIS_POWODU[m.powod]}</span>
              </span>
              <Przycisk onClick={() => naPrzywroc(m.id)}>Przywróć</Przycisk>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
