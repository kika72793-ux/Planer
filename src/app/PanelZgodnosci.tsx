import { memo } from 'react';
import type { OcenaProjektu } from '@/reguly/ocena';
import { komunikatWyniku, NAZWA_STATUSU } from '@/widok2d/zgodnosc';

const IKONA = { spelnia: '✓', 'nie-spelnia': '✗', 'wymaga-sprawdzenia': '?', 'brak-danych': '–' };
const KOLOR = {
  spelnia: 'text-green-800',
  'nie-spelnia': 'text-red-700',
  'wymaga-sprawdzenia': 'text-orange-700',
  'brak-danych': 'text-stone-600',
};

export const ZASTRZEZENIE =
  'Pomoc w planowaniu, nie opinia projektanta ani interpretacja przepisów.';

/**
 * Sekcja „Zgodność z przepisami” (E4-07): lista wyników oceny (na żywo w trakcie przeciągania),
 * wersja zestawu, „stan prawny na” i stałe zastrzeżenie. Pusty zestaw nie udaje zgodności.
 */
export const PanelZgodnosci = memo(function PanelZgodnosci({ ocena }: { ocena: OcenaProjektu }) {
  const { zestaw } = ocena;
  const nieSpelnia = ocena.wyniki.filter((w) => w.status === 'nie-spelnia').length;
  const sprawdzic = ocena.wyniki.filter((w) => w.status === 'wymaga-sprawdzenia').length;
  return (
    <section
      aria-label="Zgodność z przepisami"
      data-testid="panel-zgodnosci"
      className="rounded border border-stone-200 bg-white p-4"
    >
      <h2 className="mb-2 font-semibold">Zgodność z przepisami</h2>
      {ocena.liczbaRegul === 0 ? (
        <p className="text-sm font-medium text-orange-800" data-testid="zestaw-niekompletny">
          Zestaw przepisów niekompletny — brak reguł do sprawdzenia. Brak komunikatów nie oznacza
          zgodności.
        </p>
      ) : (
        <>
          <p role="status" className="text-sm" data-testid="podsumowanie-zgodnosci">
            {nieSpelnia === 0 && sprawdzic === 0
              ? 'Nie znaleziono naruszeń sprawdzonych reguł.'
              : `Niespełnione: ${nieSpelnia}, do sprawdzenia: ${sprawdzic}.`}
          </p>
          {!zestaw.kompletny && (
            <p className="mt-1 text-xs text-orange-800">
              Zestaw przepisów niekompletny lub niezweryfikowany — wynik może pomijać reguły.
            </p>
          )}
          <ul className="mt-2 space-y-2" data-testid="lista-zgodnosci">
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
                {komunikatWyniku(w)}
                <details className="text-xs text-stone-600">
                  <summary className="cursor-pointer">Cytat z przepisu</summary>
                  <blockquote className="mt-1 border-l-2 border-stone-300 pl-2">
                    {w.podstawa.cytat}
                  </blockquote>
                </details>
              </li>
            ))}
          </ul>
        </>
      )}
      <p className="mt-2 text-xs text-stone-600" data-testid="wersja-zestawu">
        Zestaw {zestaw.id}, wersja {zestaw.wersja} · stan prawny na{' '}
        {zestaw.stanPrawnyNa ?? 'brak danych'}
      </p>
      <p className="mt-1 text-xs font-medium text-stone-700" data-testid="zastrzezenie">
        {ZASTRZEZENIE}
      </p>
    </section>
  );
});
