import { useEffect, useMemo, useRef, useState } from 'react';
import {
  czyProponowacCzyszczenie,
  plikBezHistorii,
  ustawPlikBezHistorii,
} from '@/zapis/bezHistorii';
import { zLiczba, type FormyLiczebnika } from '@/wspolne/liczebniki';
import { serializuj } from '@/zapis/plikLekki';
import type * as PlikProjektu from './plikProjektu';
import { useProjekt } from './kontekst';
import { Potwierdzenie } from './Potwierdzenie';
import { listaMigawek, type OpisMigawki, type PowodMigawki } from '@/zapis/autozapis';
import { Przycisk } from '@/ui/Przycisk';
import { useOknoModalne } from '@/ui/useOknoModalne';
import { PrzyciskPomocy } from './PrzyciskPomocy';

const WPISY: FormyLiczebnika = ['wpis', 'wpisy', 'wpisów'];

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
  'przed-wyczyszczeniem-historii': 'Przed wyczyszczeniem historii zmian',
  'przed-wyczyszczeniem-list': 'Przed wyczyszczeniem list',
  'przed-przywroceniem-wariantu': 'Przed przywróceniem wariantu',
  'uszkodzony-autozapis': 'uszkodzony autozapis',
  'konflikt-kart': 'z innej karty przeglądarki',
};

/**
 * Panel „Historia wersji” — osobny plik, doczytywany dopiero po kliknięciu przycisku w pasku
 * (budżet JS startowego, E9-11b).
 */
export function HistoriaWersji({
  naPlik,
  naZamknij,
}: {
  /** Wykonuje działanie z doczytanym `plikProjektu` (z ponowieniem po nieudanym doczytaniu). */
  naPlik: <T>(
    dzialanie: (m: typeof PlikProjektu, z: PlikProjektu.Zaleznosci) => Promise<T>,
  ) => Promise<unknown>;
  naZamknij: () => void;
}) {
  // Po zamknięciu fokus wraca do przycisku, który otworzył okno (E23-01b); Tab nie jest pułapką.
  useOknoModalne({ okno: useRef(null), naZamknij, zwrocFokus: true });
  const projekt = useProjekt((s) => s.historia.projekt);
  const [migawki, ustawMigawki] = useState<OpisMigawki[] | string | null>(null);
  const [potwierdzenie, ustawPotwierdzenie] = useState(false);
  const [bezHistorii, ustawBezHistorii] = useState(plikBezHistorii);
  const [odswiez, ustawOdswiez] = useState(0);
  useEffect(() => {
    void listaMigawek().then((w) => ustawMigawki(w.ok ? w.wartosc : w.blad));
  }, [odswiez]);
  const wpisy = projekt.history.length;
  // Rozmiar zwartego tekstu projektu (znaki) — liczony tylko przy zmianie projektu w otwartym panelu.
  const rozmiar = useMemo(() => serializuj(projekt, true).length, [projekt]);
  const kb = Math.ceil(rozmiar / 1000);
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
      <p className="mb-2 text-sm" data-testid="historia-rozmiar">
        Historia zmian: {zLiczba(wpisy, WPISY)}; projekt zajmuje ok. {kb} kB.
      </p>
      {czyProponowacCzyszczenie(wpisy, rozmiar) && (
        <p role="note" className="mb-2 text-sm" data-testid="historia-propozycja">
          Historia zmian jest bardzo duża. Wyczyszczenie jej zmniejszy plik i przyspieszy zapis;
          obecny stan projektu się nie zmieni, a wcześniejszą wersję zachowa migawka.
        </p>
      )}
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <Przycisk onClick={() => ustawPotwierdzenie(true)} disabled={wpisy === 0}>
          Wyczyść historię zmian
        </Przycisk>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={bezHistorii}
            onChange={(e) => {
              ustawBezHistorii(e.target.checked);
              ustawPlikBezHistorii(e.target.checked);
            }}
          />
          Zapisuj plik bez historii zmian (mniejszy plik)
        </label>
      </div>
      <p className="mb-2 text-sm text-tekst-slaby">
        Po odświeżeniu strony zmiany przywrócisz z Historii wersji, nie przyciskiem Cofnij.
      </p>
      {potwierdzenie && (
        <Potwierdzenie
          tytul="Wyczyścić historię zmian?"
          opis="Obecny stan projektu zostanie bez zmian. Przycisków Cofnij i Ponów nie da się już użyć dla dotychczasowych zmian. Przed wyczyszczeniem powstanie migawka, z której można przywrócić projekt razem z historią."
          pozycje={[`Wpisów w historii: ${wpisy}`]}
          zatwierdz="Wyczyść historię"
          naAnuluj={() => ustawPotwierdzenie(false)}
          naZgode={() => {
            ustawPotwierdzenie(false);
            void naPlik((m, z) => m.wyczyscHistorie(z)).then(() => ustawOdswiez((n) => n + 1));
          }}
        />
      )}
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
              <Przycisk
                onClick={() =>
                  void naPlik((p, z) =>
                    p.przywrocWersje(m.id, { ...z, zamknijHistorie: naZamknij }),
                  )
                }
              >
                Przywróć
              </Przycisk>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
