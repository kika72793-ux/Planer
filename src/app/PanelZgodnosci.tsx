import { memo, useState, useSyncExternalStore } from 'react';
import { funkcjaWlaczona } from './funkcje';
import { useProjekt } from './kontekst';
import { fabryka, Leniwie } from './Leniwe';
import { ZglosBlad } from './ZglosBlad';
import type { MagazynOceny } from './ocenaNaZywo';
import type { OcenaProjektu } from '@/reguly/ocena';
import { komunikatWyniku, NAZWA_STATUSU } from '@/widok2d/zgodnosc';
import { PrzyciskPomocy } from './PrzyciskPomocy';

/** Sekcja „Energia” (E22-06c): osobny leniwy kawałek, tylko przy włączonej funkcji `energia`. */
const panelEnergii = fabryka(
  'PanelEnergii',
  () => import('./PanelEnergii'),
  (m) => m.PanelEnergii,
);

const IKONA = { spelnia: '✓', 'nie-spelnia': '✗', 'wymaga-sprawdzenia': '?', 'brak-danych': '–' };
const KOLOR = {
  spelnia: 'text-sukces',
  'nie-spelnia': 'text-blad',
  'wymaga-sprawdzenia': 'text-ostrzezenie',
  'brak-danych': 'text-tekst-slaby',
};

export const ZASTRZEZENIE =
  'Pomoc w planowaniu, nie opinia projektanta ani interpretacja przepisów.';

/**
 * Sekcja „Zgodność z przepisami” (E4-07): lista wyników oceny (na żywo w trakcie przeciągania),
 * wersja zestawu, „stan prawny na” i stałe zastrzeżenie. Pusty zestaw nie udaje zgodności.
 */
export const PanelZgodnosci = memo(function PanelZgodnosci({
  ocena: zatwierdzona,
  magazyn,
}: {
  /** Ocena zatwierdzonego projektu — z niej podsumowanie (`role="status"`). */
  ocena: OcenaProjektu;
  /** Ocena z podglądu przeciągania — z niej lista (bez roli, nie „gada” co klatkę). */
  magazyn: MagazynOceny;
}) {
  const zywa = useSyncExternalStore(magazyn.subskrybuj, magazyn.pobierz);
  /** Otwarty formularz zgłoszenia: reguła (albo brak = ogólnie). */
  const [zgloszenie, ustawZgloszenie] = useState<{ regulaId?: string } | null>(null);
  const obiekty = useProjekt((st) => st.historia.projekt.objects);
  const ocena = zywa ?? zatwierdzona;
  const { zestaw } = ocena;
  const licz = (o: OcenaProjektu, st: string) => o.wyniki.filter((w) => w.status === st).length;
  const nieSpelnia = licz(zatwierdzona, 'nie-spelnia');
  const sprawdzic = licz(zatwierdzona, 'wymaga-sprawdzenia');
  const brakDanych = licz(zatwierdzona, 'brak-danych');
  const sprawdzone = licz(zatwierdzona, 'spelnia') > 0;
  return (
    <>
      <section
        aria-label="Zgodność z przepisami"
        data-testid="panel-zgodnosci"
        className="karta p-4"
      >
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <h2 className="mr-auto font-semibold">Zgodność z przepisami</h2>
          <PrzyciskPomocy panel="zgodnosc" tytul="Zgodność z przepisami" />
        </div>
        {ocena.liczbaRegul === 0 ? (
          <div className="text-sm" data-testid="zgodnosc-w-przygotowaniu">
            <p>
              Sprawdzanie przepisów jest w przygotowaniu. Na razie pokazujemy wskaźniki z Twojego
              planu miejscowego. Odległości i wymagania potwierdzi projektant lub urząd.
            </p>
            <p className="mt-1 text-xs text-tekst-slaby">
              Zestawy przepisów czekają na zweryfikowane źródła (teksty jednolite aktów), więc
              aplikacja niczego tu nie sprawdza i nie potwierdza zgodności projektu z przepisami.
              Brak komunikatów nie oznacza, że wszystko jest w porządku.
            </p>
          </div>
        ) : (
          <>
            <p role="status" className="text-sm" data-testid="podsumowanie-zgodnosci">
              {nieSpelnia === 0 && sprawdzic === 0 && brakDanych === 0 && sprawdzone
                ? 'Nie znaleziono naruszeń sprawdzonych reguł.'
                : `Niespełnione: ${nieSpelnia}, do sprawdzenia: ${sprawdzic}, bez danych: ${brakDanych}.`}
            </p>
            {!zestaw.kompletny && (
              <p className="mt-1 text-xs text-ostrzezenie">
                Zestaw przepisów niekompletny lub niezweryfikowany — wynik może pomijać reguły.
              </p>
            )}
            <ul className="mt-2 space-y-2" data-testid="lista-zgodnosci" aria-live="off">
              {ocena.wyniki.map((w, i) => (
                <li
                  key={`${w.regulaId}/${w.element ?? w.obiektId ?? ''}/${w.bok ?? ''}/${i}`}
                  className="text-sm"
                  data-status={w.status}
                >
                  <span className={`font-semibold ${KOLOR[w.status]}`}>
                    <span aria-hidden="true">{IKONA[w.status]} </span>
                    {NAZWA_STATUSU[w.status]}:
                  </span>{' '}
                  {komunikatWyniku(w, obiekty)}
                  <details className="text-xs text-tekst-slaby">
                    <summary className="cursor-pointer">Cytat z przepisu</summary>
                    <blockquote className="mt-1 border-l-2 border-obramowanie-mocne pl-2">
                      {w.podstawa.cytat}
                    </blockquote>
                  </details>
                  <button
                    type="button"
                    className="mt-1 text-xs text-tekst-slaby underline"
                    aria-label={`Zgłoś błąd w przepisie: ${w.regulaId}`}
                    onClick={() => ustawZgloszenie({ regulaId: w.regulaId })}
                  >
                    Zgłoś błąd w przepisie
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
        <p className="mt-2 text-xs text-tekst-slaby" data-testid="wersja-zestawu">
          Zestaw {zestaw.id}, wersja {zestaw.wersja} · stan prawny na{' '}
          {zestaw.stanPrawnyNa ?? 'brak danych'}
        </p>
        <p className="mt-1 text-xs font-medium text-tekst-slaby" data-testid="zastrzezenie">
          {ZASTRZEZENIE}
        </p>
        {zgloszenie ? (
          <ZglosBlad
            key={zgloszenie.regulaId ?? 'ogolnie'}
            regulaId={zgloszenie.regulaId}
            zestaw={{ id: zestaw.id, wersja: zestaw.wersja }}
            naZamknij={() => ustawZgloszenie(null)}
          />
        ) : (
          <button
            type="button"
            className="mt-2 text-xs text-tekst-slaby underline"
            onClick={() => ustawZgloszenie({})}
          >
            Zgłoś błąd w przepisie
          </button>
        )}
      </section>
      {funkcjaWlaczona('energia') && (
        <Leniwie opis="energia">
          {(proba) => {
            const Energia = panelEnergii(proba);
            return <Energia />;
          }}
        </Leniwie>
      )}
    </>
  );
});
