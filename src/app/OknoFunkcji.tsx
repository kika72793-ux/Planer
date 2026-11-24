import { useId, useRef, useState, type KeyboardEvent as KlawiszReact } from 'react';
import { Przycisk } from '@/ui/Przycisk';
import { useOknoModalne } from '@/ui/useOknoModalne';
import { useProjekt } from './kontekst';
import { PrzyciskPomocy } from './PrzyciskPomocy';
import {
  danePrzyFunkcji,
  DLA_FACHOWCA,
  FUNKCJE,
  funkcjaWdrozona,
  preferencjaZestawu,
  przelaczFunkcje,
  wczytajPreferencje,
  zapiszPreferencje,
  ZESTAWY,
  wylaczoneRazem,
  type IdZestawu,
  type Preferencja,
} from './funkcjeZestawy';

/**
 * Okno „Ustawienia → Funkcje” (E21-01b, ADR-049): zestawy, przełączniki funkcji, poziom szczegółów.
 * To ustawienia interfejsu per urządzenie — okno tylko czyta projekt (plakietki „są dane”) i nie wysyła
 * operacji, więc nie tworzy wpisów historii ani migawek. Zmiana odświeża panele przez `naZmiana`.
 */

const CEL = 'min-h-11';
const nazwaFunkcji = (id: string) => FUNKCJE.find((f) => f.id === id)?.nazwa ?? id;
const NAZWY_POZIOMOW: readonly [IdZestawu, string, string][] = [
  ['prosty', 'Krótko', 'Mniej punktów, „Po co?” zawsze widać'],
  ['pelny', 'Normalnie', 'Wszystkie punkty, objaśnienia po kliknięciu'],
  ['ekspert', 'Zwięźle', 'Szczegóły od razu i skróty klawiszy, bez objaśnień'],
];

/** Grupa przycisków `radio` z fokusem strzałkami (wzorzec radiogroup). */
function Radia<T extends string>({
  etykieta,
  opcje,
  wartosc,
  naWybor,
}: {
  etykieta: string;
  opcje: readonly { id: T; nazwa: string; opis?: string }[];
  wartosc: T | null;
  naWybor: (id: T) => void;
}) {
  const korzen = useRef<HTMLDivElement>(null);
  const klawisz = (e: KlawiszReact) => {
    const krok =
      e.key === 'ArrowRight' || e.key === 'ArrowDown'
        ? 1
        : e.key === 'ArrowLeft' || e.key === 'ArrowUp'
          ? -1
          : 0;
    if (!krok) return;
    e.preventDefault();
    e.stopPropagation();
    const i = opcje.findIndex((o) => o.id === wartosc);
    const n = opcje[(Math.max(i, 0) + krok + opcje.length) % opcje.length];
    if (!n) return;
    naWybor(n.id);
    requestAnimationFrame(() =>
      korzen.current?.querySelector<HTMLElement>(`[data-id="${n.id}"]`)?.focus(),
    );
  };
  return (
    <div
      ref={korzen}
      role="radiogroup"
      aria-label={etykieta}
      onKeyDown={klawisz}
      className="grid gap-2 sm:grid-cols-3"
    >
      {opcje.map((o) => {
        const wybrany = o.id === wartosc;
        return (
          <button
            key={o.id}
            type="button"
            role="radio"
            data-id={o.id}
            aria-checked={wybrany}
            aria-pressed={undefined}
            tabIndex={wybrany || (wartosc === null && o === opcje[0]) ? 0 : -1}
            onClick={() => naWybor(o.id)}
            className={`przycisk ${wybrany ? 'przycisk-podstawowy' : 'przycisk-drugorzedny'} ${CEL} flex-col items-start text-left`}
          >
            <span className="font-medium">{o.nazwa}</span>
            {o.opis && <span className="text-xs font-normal">{o.opis}</span>}
          </button>
        );
      })}
    </div>
  );
}

export function OknoFunkcji({
  naZamknij,
  naZmiana,
  naWidok3D,
}: {
  naZamknij: () => void;
  naZmiana: () => void;
  naWidok3D: () => void;
}) {
  const projekt = useProjekt((s) => s.historia.projekt);
  const [pref, ustawPref] = useState<Preferencja>(wczytajPreferencje);
  const [info, ustawInfo] = useState('');
  const okno = useRef<HTMLDivElement>(null);
  const idTytulu = useId();
  const { naKlawisz, naKlikTla } = useOknoModalne({
    okno,
    naZamknij,
    fokusStartowy: 'okno',
    zwrocFokus: () => document.querySelector<HTMLElement>('[data-wejscie-ustawien]'),
    zatrzymajKlawisze: true,
    escGdyFokusWBody: true,
  });

  const zapisz = (n: Preferencja) => {
    ustawPref(n);
    zapiszPreferencje(n);
    naZmiana();
  };
  const wybierzZestaw = (id: IdZestawu) => {
    ustawInfo('');
    zapisz(preferencjaZestawu(id));
  };
  const przelacz = (id: (typeof FUNKCJE)[number]['id'], wlacz: boolean) => {
    const wyl = przelaczFunkcje(pref.wyl, id, wlacz);
    const razem = wlacz ? [] : wylaczoneRazem(pref.wyl, id);
    ustawInfo(
      razem.length
        ? `Wyłączono też ${razem.map((f) => f.nazwa).join(', ')} — wymagają funkcji „${nazwaFunkcji(id)}”.`
        : '',
    );
    zapisz({ ...pref, z: 'wlasny', wyl });
  };

  const wiersz = (f: (typeof FUNKCJE)[number]) => {
    const wdrozona = funkcjaWdrozona(f.id);
    const brakWymaganej = f.wymaga !== undefined && pref.wyl.includes(f.wymaga);
    const wlaczona = wdrozona && !pref.wyl.includes(f.id) && !brakWymaganej;
    const dane = danePrzyFunkcji(f.id, projekt);
    const idOpisu = `${idTytulu}-${f.id}`;
    return (
      <li
        key={f.id}
        className="flex items-start justify-between gap-3 rounded-karta border border-obramowanie p-2"
      >
        <div id={idOpisu} className="min-w-0 text-sm">
          <div className="font-medium">{f.nazwa}</div>
          <div className="text-xs text-tekst-slaby">{f.znika}</div>
          {!wdrozona && <div className="text-xs font-medium">Niedostępne w tej wersji.</div>}
          {wdrozona && brakWymaganej && (
            <div className="text-xs font-medium">
              Wymaga funkcji „{nazwaFunkcji(f.wymaga ?? '')}” — najpierw ją włącz.
            </div>
          )}
          {dane && !wlaczona && (
            <div className="mt-1 inline-block rounded-przycisk border border-obramowanie-mocne px-1.5 text-xs">
              W tym projekcie są dane: {dane}
            </div>
          )}
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={wlaczona}
          aria-label={f.nazwa}
          aria-describedby={idOpisu}
          disabled={!wdrozona || brakWymaganej}
          onClick={() => przelacz(f.id, !wlaczona)}
          className={`przycisk ${wlaczona ? 'przycisk-podstawowy' : 'przycisk-drugorzedny'} ${CEL} min-w-16 shrink-0`}
        >
          {wlaczona ? 'Włączona' : 'Wyłączona'}
        </button>
      </li>
    );
  };

  return (
    <div
      className="fixed inset-0 z-40 flex items-end justify-center bg-black/40 sm:items-center sm:p-4"
      onClick={naKlikTla}
    >
      <div
        ref={okno}
        role="dialog"
        aria-modal="true"
        aria-labelledby={idTytulu}
        tabIndex={-1}
        data-testid="ustawienia-funkcji"
        className="flex h-full w-full max-w-2xl flex-col bg-powierzchnia shadow-wyskakujace outline-none sm:h-auto sm:max-h-full sm:rounded-karta"
        onKeyDown={naKlawisz}
      >
        <div className="flex flex-wrap items-center gap-2 border-b border-obramowanie p-3 sm:p-4">
          <h2 id={idTytulu} className="mr-auto font-semibold">
            Ustawienia — funkcje
          </h2>
          <PrzyciskPomocy panel="ustawienia" tytul="Funkcje" />
          <Przycisk className={CEL} onClick={naZamknij}>
            Zamknij
          </Przycisk>
        </div>
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-3 sm:p-4">
          <p className="text-sm text-tekst-slaby">
            Wyłączenie chowa funkcję — Twoje dane zostają w projekcie. Ustawienie dotyczy tego
            urządzenia, nie pliku projektu.
          </p>

          <section aria-labelledby={`${idTytulu}-z`}>
            <h3 id={`${idTytulu}-z`} className="mb-2 text-sm font-semibold">
              Zestaw
            </h3>
            <Radia
              etykieta="Zestaw funkcji"
              opcje={[...ZESTAWY.map((z) => ({ id: z.id, nazwa: z.nazwa, opis: z.dlaKogo }))]}
              wartosc={pref.z === 'wlasny' ? null : pref.z}
              naWybor={wybierzZestaw}
            />
            {pref.z === 'wlasny' && (
              <p className="mt-2 text-sm" data-testid="zestaw-wlasny">
                Zestaw: <strong>Własny</strong> (ręcznie zmienione przełączniki).
              </p>
            )}
          </section>

          <section aria-labelledby={`${idTytulu}-f`}>
            <h3 id={`${idTytulu}-f`} className="mb-2 text-sm font-semibold">
              Funkcje
            </h3>
            <ul className="space-y-2">
              {FUNKCJE.filter((f) => !DLA_FACHOWCA.includes(f.id)).map(wiersz)}
            </ul>
            <details
              key={pref.z === 'prosty' ? 'zwinieta' : 'rozwinieta'}
              open={pref.z !== 'prosty'}
              className="mt-3"
              data-testid="grupa-dla-fachowca"
            >
              <summary className="cursor-pointer text-sm font-semibold max-sm:min-h-11">
                Dla kierownika budowy i fachowca
              </summary>
              <ul className="mt-2 space-y-2">
                {FUNKCJE.filter((f) => DLA_FACHOWCA.includes(f.id)).map(wiersz)}
              </ul>
            </details>
            <p role="status" className="mt-2 min-h-5 text-sm">
              {info}
            </p>
          </section>

          <section aria-labelledby={`${idTytulu}-p`}>
            <h3 id={`${idTytulu}-p`} className="mb-2 text-sm font-semibold">
              Poziom szczegółów
            </h3>
            <Radia
              etykieta="Poziom szczegółów"
              opcje={NAZWY_POZIOMOW.map(([id, nazwa, opis]) => ({ id, nazwa, opis }))}
              wartosc={pref.p}
              naWybor={(p) => zapisz({ ...pref, z: 'wlasny', p })}
            />
          </section>

          <section className="flex items-start justify-between gap-3 rounded-karta border border-obramowanie p-2">
            <div id={`${idTytulu}-zz`} className="text-sm">
              <div className="font-medium">Wymagaj zdjęcia, zanim coś zostanie zakryte</div>
              <div className="text-xs text-tekst-slaby">
                Punktu „przed zakryciem” (odbioru częściowego) nie da się odhaczyć bez zdjęcia.
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={pref.zz}
              aria-label="Wymagaj zdjęcia, zanim coś zostanie zakryte"
              aria-describedby={`${idTytulu}-zz`}
              onClick={() => zapisz({ ...pref, z: 'wlasny', zz: !pref.zz })}
              className={`przycisk ${pref.zz ? 'przycisk-podstawowy' : 'przycisk-drugorzedny'} ${CEL} min-w-16 shrink-0`}
            >
              {pref.zz ? 'Włączona' : 'Wyłączona'}
            </button>
          </section>

          <section className="text-sm">
            <p className="mb-2">
              Jakość grafiki 3D wybierasz w widoku 3D (przycisk „Jakość”) — to jedno ustawienie dla
              wszystkich.
            </p>
            <Przycisk
              className={CEL}
              onClick={() => {
                naZamknij();
                naWidok3D();
              }}
            >
              Przejdź do widoku 3D
            </Przycisk>
          </section>

          <Przycisk className={CEL} onClick={() => wybierzZestaw('pelny')}>
            Przywróć domyślne (Pełny)
          </Przycisk>
        </div>
      </div>
    </div>
  );
}
