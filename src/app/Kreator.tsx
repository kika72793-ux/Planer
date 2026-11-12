import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { dobierzUklady, type Kreator as DaneKreatora, type Pytanie } from '@/gotowce/kreator';
import type { KatalogGotowcow, OpisUkladu } from '@/gotowce/katalog';
import { Przycisk } from '@/ui/Przycisk';
import { katalogGotowcow } from './daneGotowcow';
import { kreatorDomu } from './daneKreatora';
import { opisKarty } from './gotoweUkladyUi';
import { useProjekt } from './kontekst';
import {
  NIE_MIESCI_SIE,
  bledyBudzetu,
  odpowiedziZeStanu,
  pominBudzet,
  pominPytanie,
  ustawWybor,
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
const POLE =
  'min-w-0 rounded-pole border border-obramowanie-mocne bg-powierzchnia px-2 py-1 max-sm:min-h-11';
const ELEMENTY_FOKUSU =
  'button:not([disabled]), select, input, a[href], [tabindex]:not([tabindex="-1"])';

export interface WlasciwosciKreatora {
  stan: StanKreatora;
  naStan: (s: StanKreatora) => void;
  /** „Ustaw na działce” przy propozycji. */
  naWybor: (o: OpisUkladu) => void;
  /** „Pokaż wszystkie układy” i „Wstecz” z pierwszego pytania. */
  naLista: () => void;
  naZamknij: () => void;
}

interface Dane {
  kreator: DaneKreatora;
  katalog: KatalogGotowcow;
}

function PytanieWyboru({
  pytanie,
  stan,
  naStan,
}: {
  pytanie: Pytanie;
  stan: StanKreatora;
  naStan: (s: StanKreatora) => void;
}) {
  const idTytulu = useId();
  const wybrana = wybranaOpcja(stan, pytanie.id);
  return (
    <div role="radiogroup" aria-labelledby={idTytulu} className="flex flex-col gap-2">
      <span id={idTytulu} className="sr-only">
        {pytanie.tresc}
      </span>
      {pytanie.opcje?.map((o) => (
        <label
          key={o.id}
          className="flex min-h-11 cursor-pointer items-center gap-2 rounded-karta border border-obramowanie px-3 py-2 text-sm"
        >
          <input
            type="radio"
            name={`kreator-${pytanie.id}`}
            checked={wybrana === o.id}
            onChange={() => naStan(ustawWybor(stan, pytanie.id, o.id))}
          />
          {o.etykieta}
        </label>
      ))}
    </div>
  );
}

function PolaBudzetu({ stan, naStan }: { stan: StanKreatora; naStan: (s: StanKreatora) => void }) {
  const bledy = bledyBudzetu(stan);
  const idKwoty = useId();
  const idStawki = useId();
  const pole = (id: string, etykieta: string, nazwa: 'kwota' | 'stawka', podpowiedz: string) => (
    <div className="flex flex-col gap-1 text-sm">
      <label htmlFor={id}>{etykieta}</label>
      <input
        id={id}
        type="text"
        inputMode="decimal"
        autoComplete="off"
        className={POLE}
        value={stan[nazwa]}
        placeholder={podpowiedz}
        aria-invalid={bledy[nazwa] !== undefined}
        aria-describedby={bledy[nazwa] ? `${id}-blad` : undefined}
        onChange={(e) => naStan({ ...stan, [nazwa]: e.target.value })}
      />
      {bledy[nazwa] && (
        <span id={`${id}-blad`} role="alert" className="text-blad">
          {bledy[nazwa]}
        </span>
      )}
    </div>
  );
  return (
    <div className="flex flex-col gap-3">
      {pole(idKwoty, 'Twoja kwota na budowę (zł)', 'kwota', 'Wpisz własną kwotę')}
      {pole(idStawki, 'Twój koszt 1 m² (zł)', 'stawka', 'Wpisz koszt z oferty lub kosztorysu')}
    </div>
  );
}

function Wynik({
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
          className="list-disc rounded-karta border border-ostrzezenie p-3 pl-6 text-sm"
        >
          {wynik.uwagi.map((u) => (
            <li key={u}>{u}</li>
          ))}
        </ul>
      )}
      <ul
        aria-label="Propozycje układów"
        className="grid grid-cols-1 gap-3 min-[640px]:grid-cols-3"
      >
        {wynik.propozycje.map((p) => {
          const opis = dane.katalog.uklady.find((u) => u.id === p.id);
          if (!opis) return null;
          const niespelnia = p.niespelnia.filter((t) => t !== NIE_MIESCI_SIE);
          return (
            <li
              key={p.id}
              data-propozycja={p.id}
              className="flex flex-col gap-2 rounded-karta border border-obramowanie bg-powierzchnia p-3 text-sm"
            >
              <h4 className="font-semibold">{opis.nazwa}</h4>
              <p className="text-xs text-tekst-slaby">{opisKarty(opis)}</p>
              <p data-testid="kreator-dlaczego">{p.dlaczego}</p>
              {p.spelnia.length > 0 && (
                <ul aria-label="Spełnia" className="list-none text-xs">
                  {p.spelnia.map((t) => (
                    <li key={t}>
                      <span aria-hidden="true" className="text-sukces">
                        ✓{' '}
                      </span>
                      Spełnia: {t}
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
                      Nie spełnia: {t}
                    </li>
                  ))}
                </ul>
              )}
              {p.miesciSieNaDzialce === false && (
                <p className="text-xs font-medium text-ostrzezenie">
                  Ten układ nie mieści się na Twojej działce w żadnym położeniu.
                </p>
              )}
              <Przycisk
                wariant="podstawowy"
                className={`mt-auto ${DOTYK}`}
                aria-label={`Ustaw na działce — ${opis.nazwa}`}
                onClick={() => naWybor(opis)}
              >
                Ustaw na działce
              </Przycisk>
            </li>
          );
        })}
      </ul>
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
  // Fokus w <body> (np. po zniknięciu klikniętego przycisku): Esc nadal zamyka okno.
  useEffect(() => {
    const naKlawisz = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && document.activeElement === document.body) naZamknij();
    };
    document.addEventListener('keydown', naKlawisz);
    return () => document.removeEventListener('keydown', naKlawisz);
  }, [naZamknij]);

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
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Escape') {
            naZamknij();
          } else if (e.key === 'Tab') {
            const el = [...(okno.current?.querySelectorAll<HTMLElement>(ELEMENTY_FOKUSU) ?? [])];
            const pierwszy = el[0];
            const ostatni = el[el.length - 1];
            const aktywny = document.activeElement;
            if (e.shiftKey && (aktywny === pierwszy || aktywny === okno.current)) {
              e.preventDefault();
              ostatni?.focus();
            } else if (!e.shiftKey && aktywny === ostatni) {
              e.preventDefault();
              pierwszy?.focus();
            }
          }
        }}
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
