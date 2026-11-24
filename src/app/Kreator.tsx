import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { dobierzUklady, type Kreator as DaneKreatora } from '@/gotowce/kreator';
import type { KatalogGotowcow, OpisUkladu } from '@/gotowce/katalog';
import { Przycisk } from '@/ui/Przycisk';
import { useOknoModalne } from '@/ui/useOknoModalne';
import { katalogGotowcow } from './daneGotowcow';
import { kreatorDomu } from './daneKreatora';
import { useProjekt } from './kontekst';
import { KartaUkladu } from './KartaUkladu';
import { PolaBudzetu, PytanieWyboru } from './KreatorPytania';
import {
  NIE_MIESCI_SIE,
  bledyBudzetu,
  odpowiedziZeStanu,
  pominBudzet,
  pominPytanie,
  wybranaOpcja,
  type StanKreatora,
} from './kreatorUi';

/**
 * Kreator „dobierz gotowy układ” (E14-03c, ADR-043): pytania krok po kroku, potem do 3 propozycji
 * z „dlaczego”. Wejście do tego samego przepływu co lista — „Ustaw na działce” przechodzi do
 * `UstawienieGotowca`. Stan (`StanKreatora`) trzyma wołający (stan widoku — nie projekt, nie
 * localStorage), więc „Wstecz” i powrót z ustawienia zachowują odpowiedzi.
 */

const DOTYK = 'max-sm:min-h-11';

/** Pierwsze zdanie opisu propozycji; kryteria pokazuje lista pod nim (E23-25: raz, nie dwa razy). */
function wstepDlaczego(dlaczego: string): string {
  const i = dlaczego.indexOf('. ');
  return i < 0 ? dlaczego : dlaczego.slice(0, i + 1);
}
export interface WlasciwosciKreatora {
  stan: StanKreatora;
  naStan: (s: StanKreatora) => void;
  /** „Ustaw na działce” przy propozycji. */
  naWybor: (o: OpisUkladu) => void;
  /** „Pokaż wszystkie układy” i „Wstecz” z pierwszego pytania. */
  naLista: () => void;
  naZamknij: () => void;
}

export interface Dane {
  kreator: DaneKreatora;
  katalog: KatalogGotowcow;
}

export function Wynik({
  dane,
  stan,
  naWybor,
  naLista,
}: {
  dane: Dane;
  stan: StanKreatora;
  naWybor: (o: OpisUkladu) => void;
  naLista: () => void;
}) {
  const projekt = useProjekt((s) => s.historia.projekt);
  const wynik = useMemo(
    () => dobierzUklady(dane.katalog, dane.kreator, odpowiedziZeStanu(stan, dane.kreator), projekt),
    [dane, stan, projekt],
  );
  return (
    <div className="flex flex-col gap-3">
      {wynik.uwagi.length > 0 && (
        <ul
          aria-label="Uwagi do wyniku"
          data-testid="kreator-uwagi"
          className="list-disc pl-5 text-sm text-tekst-slaby"
        >
          {wynik.uwagi.map((u) => (
            <li key={u}>{u}</li>
          ))}
        </ul>
      )}
      <div className="@container">
        <ul
          aria-label="Propozycje układów"
          className="grid grid-cols-1 gap-3 @min-[600px]:grid-cols-3"
        >
          {wynik.propozycje.map((p) => {
            const opis = dane.katalog.uklady.find((u) => u.id === p.id);
            if (!opis) return null;
            const niespelnia = p.niespelnia.filter((t) => t !== NIE_MIESCI_SIE);
            return (
              <KartaUkladu
                key={p.id}
                opis={opis}
                naWybor={naWybor}
                naglowek="h4"
                znacznik={{ 'data-propozycja': p.id }}
              >
                <p data-testid="kreator-dlaczego">{wstepDlaczego(p.dlaczego)}</p>
                {p.spelnia.length > 0 && (
                  <ul aria-label="Spełnia" className="list-none text-xs">
                    {p.spelnia.map((t) => (
                      <li key={t}>
                        <span aria-hidden="true" className="text-sukces">
                          ✓{' '}
                        </span>
                        {t}
                      </li>
                    ))}
                  </ul>
                )}
                {niespelnia.length > 0 && (
                  <ul aria-label="Nie spełnia" className="list-none text-xs">
                    {niespelnia.map((t) => (
                      <li key={t}>
                        <span aria-hidden="true" className="text-blad">
                          ✗{' '}
                        </span>
                        {t}
                      </li>
                    ))}
                  </ul>
                )}
                {p.miesciSieNaDzialce === false && (
                  <p className="text-xs font-medium text-ostrzezenie">
                    Ten układ nie mieści się na Twojej działce w żadnym położeniu.
                  </p>
                )}
              </KartaUkladu>
            );
          })}
        </ul>
      </div>
      <div>
        <Przycisk className={DOTYK} onClick={naLista}>
          Pokaż wszystkie układy
        </Przycisk>
      </div>
    </div>
  );
}

export default function Kreator({
  stan,
  naStan,
  naWybor,
  naLista,
  naZamknij,
}: WlasciwosciKreatora) {
  const [dane, ustawDane] = useState<Dane | 'blad' | null>(null);
  const [proba, ustawProbe] = useState(0);
  const okno = useRef<HTMLDivElement>(null);
  const naglowek = useRef<HTMLHeadingElement>(null);
  const idTytulu = useId();

  useEffect(() => {
    let zywy = true;
    Promise.all([kreatorDomu(), katalogGotowcow()]).then(
      ([kreator, katalog]) => zywy && ustawDane({ kreator, katalog }),
      () => zywy && ustawDane('blad'),
    );
    return () => {
      zywy = false;
    };
  }, [proba]);

  const gotowe = dane !== null && dane !== 'blad';
  const liczba = gotowe ? dane.kreator.pytania.length : 0;
  const krok = stan.krok;
  const wynik = gotowe && krok >= liczba;
  const pytanie = gotowe && !wynik ? dane.kreator.pytania[krok] : undefined;

  // Fokus na nagłówku kroku przy każdej zmianie kroku (i po doczytaniu danych).
  useEffect(() => {
    if (gotowe) naglowek.current?.focus();
    else okno.current?.focus();
  }, [gotowe, krok]);
  const { naKlawisz } = useOknoModalne({
    okno,
    naZamknij,
    zatrzymajKlawisze: true,
    // Fokus w <body> (np. po zniknięciu klikniętego przycisku): Esc nadal zamyka okno.
    escGdyFokusWBody: true,
  });

  const idzDo = (k: number) => naStan({ ...stan, krok: k });
  const budzetPoprawny = Object.keys(bledyBudzetu(stan)).length === 0;
  const moznaDalej =
    pytanie !== undefined &&
    (pytanie.rodzaj === 'kwota' ? budzetPoprawny : wybranaOpcja(stan, pytanie.id) !== undefined);

  const pomin = () => {
    if (!pytanie) return;
    const bez = pytanie.rodzaj === 'kwota' ? pominBudzet(stan) : pominPytanie(stan, pytanie.id);
    naStan({ ...bez, krok: krok + 1 });
  };

  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/40 sm:items-center sm:p-4">
      <div
        ref={okno}
        role="dialog"
        aria-modal="true"
        aria-labelledby={idTytulu}
        tabIndex={-1}
        data-testid="kreator-ukladu"
        className="flex max-h-full w-full max-w-4xl flex-col rounded-t-karta bg-powierzchnia shadow-wyskakujace outline-none sm:rounded-karta"
        onKeyDown={naKlawisz}
      >
        <div className="flex items-center justify-between gap-2 border-b border-obramowanie p-3 sm:p-4">
          <h2 id={idTytulu} className="font-semibold">
            Dobierz gotowy układ
          </h2>
          <Przycisk className={DOTYK} onClick={naZamknij}>
            Zamknij
          </Przycisk>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-3 sm:p-4">
          {dane === null && <p aria-live="polite">Wczytywanie pytań…</p>}
          {dane === 'blad' && (
            <div
              role="alert"
              className="rounded-karta border border-blad-obw bg-blad-tlo p-3 text-sm"
            >
              <p>Nie udało się wczytać pytań (brak sieci?).</p>
              <Przycisk
                className={`mt-2 ${DOTYK}`}
                onClick={() => {
                  ustawDane(null);
                  ustawProbe((p) => p + 1);
                }}
              >
                Spróbuj ponownie
              </Przycisk>
            </div>
          )}

          {gotowe && (
            <div className="flex flex-col gap-3">
              <div
                role="progressbar"
                aria-label="Postęp kreatora"
                aria-valuemin={0}
                aria-valuemax={liczba}
                aria-valuenow={Math.min(krok, liczba)}
                aria-valuetext={wynik ? 'Wynik' : `Pytanie ${krok + 1} z ${liczba}`}
                className="h-2 w-full overflow-hidden rounded-pole bg-powierzchnia-2"
              >
                <div
                  className="h-full bg-akcent"
                  style={{ width: `${(Math.min(krok + 1, liczba) / liczba) * 100}%` }}
                />
              </div>

              <h3
                ref={naglowek}
                tabIndex={-1}
                data-testid="kreator-naglowek"
                className="text-base font-semibold outline-none"
              >
                {pytanie ? (
                  <>
                    <span className="block text-xs font-normal text-tekst-slaby">
                      Pytanie {krok + 1} z {liczba}
                    </span>
                    {pytanie.tresc}
                  </>
                ) : (
                  'Propozycje dla Ciebie'
                )}
              </h3>

              {pytanie && (
                <>
                  {pytanie.pomoc && <p className="text-sm text-tekst-slaby">{pytanie.pomoc}</p>}
                  {pytanie.rodzaj === 'kwota' ? (
                    <PolaBudzetu stan={stan} naStan={naStan} />
                  ) : (
                    <PytanieWyboru pytanie={pytanie} stan={stan} naStan={naStan} />
                  )}
                  <div className="flex flex-wrap gap-2">
                    <Przycisk
                      className={DOTYK}
                      onClick={() => (krok === 0 ? naLista() : idzDo(krok - 1))}
                    >
                      Wstecz
                    </Przycisk>
                    <Przycisk className={DOTYK} onClick={pomin}>
                      Pomiń
                    </Przycisk>
                    <Przycisk
                      wariant="podstawowy"
                      className={DOTYK}
                      disabled={!moznaDalej}
                      onClick={() => idzDo(krok + 1)}
                    >
                      Dalej
                    </Przycisk>
                  </div>
                </>
              )}

              {wynik && (
                <>
                  <Wynik dane={dane} stan={stan} naWybor={naWybor} naLista={naLista} />
                  <div>
                    <Przycisk className={DOTYK} onClick={() => idzDo(liczba - 1)}>
                      Wstecz
                    </Przycisk>
                  </div>
                </>
              )}
              <p className="text-xs text-tekst-slaby">
                Odpowiedzi służą tylko do dobrania układów — nie są zapisywane w projekcie.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
