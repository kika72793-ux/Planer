import { useEffect, useId, useMemo, useState, type ReactNode } from 'react';
import { operacjaAkcji, type ParametryAkcji } from '@/asystent/akcje';
import { przygotujPropozycje } from '@/asystent/propozycja';
import type { Akcja, Krok, Opcja } from '@/asystent/scenariusz';
import { spelniony } from '@/asystent/warunki';
import { opisyBokow } from '@/geometria/kierunki';
import { dobierzUklady } from '@/gotowce/kreator';
import type { OpisUkladu } from '@/gotowce/katalog';
import type { Projekt } from '@/projekt/schemat';
import { Przycisk } from '@/ui/Przycisk';
import { parsujDlugosc } from '@/wspolne/jednostki';
import { opisZmianTekstem } from './asystentUi';
import { Wynik as ProponowaneUklady, type Dane } from './Kreator';
import { PolaBudzetu, PytanieWyboru } from './KreatorPytania';
import {
  bledyBudzetu,
  odpowiedziZeStanu,
  pominBudzet,
  pominPytanie,
  wybranaOpcja,
  type StanKreatora,
} from './kreatorUi';
import type { WynikImportu } from './importDzialki';
import { ZnajdzDzialke } from './ZnajdzDzialke';
import type { Operacja } from '@/projekt/schemat';

/**
 * Widoki kroków asystenta (E12-01d, ADR-046): działka, droga, wybór, pytania kreatora i dobór układu.
 * Ustawienie układu to istniejące `UstawienieGotowca` (w `Asystent.tsx`). Każdy krok zmieniający projekt
 * pokazuje „Co się zmieni” z `OpisZmian`, a zmianę wykonuje wołający (`zastosuj`) — jedną operacją.
 */

const DOTYK = 'max-sm:min-h-11';
const POLE =
  'min-w-0 rounded-pole border border-obramowanie-mocne bg-powierzchnia px-2 py-1 max-sm:min-h-11';

/**
 * Jedna kolejność przycisków w każdym kroku (E23-02b): „Wstecz” po lewej, na prawo przyciski drugorzędne
 * (np. „Pomiń”), na samym końcu główny („Dalej”). Na telefonie pasek jest przypięty u dołu panelu.
 */
export function PasekKrokow({
  wstecz,
  dodatkowe,
  glowny,
}: {
  wstecz?: (() => void) | undefined;
  dodatkowe?: ReactNode;
  glowny?: ReactNode;
}) {
  return (
    <div
      data-testid="asystent-przyciski"
      className="flex flex-wrap items-center gap-2 max-sm:sticky max-sm:bottom-0 max-sm:z-10 max-sm:-mx-4 max-sm:flex-nowrap max-sm:gap-1 max-sm:border-t max-sm:border-obramowanie max-sm:bg-powierzchnia max-sm:px-4 max-sm:py-2 max-sm:[&_button]:px-2 max-sm:[&_button]:leading-tight"
    >
      {wstecz && (
        <Przycisk className={DOTYK} onClick={wstecz}>
          Wstecz
        </Przycisk>
      )}
      <div className="ml-auto flex flex-wrap justify-end gap-2 max-sm:min-w-0 max-sm:flex-nowrap max-sm:gap-1">
        {dodatkowe}
        {glowny}
      </div>
    </div>
  );
}

export type WynikZastosowania = { ok: true } | { ok: false; komunikat: string };
/** Wykonuje propozycję (migawka, `przygotujPropozycje`, jedna operacja) — po stronie wołającego. */
export type Zastosuj = (wejscie: unknown) => Promise<WynikZastosowania>;

/** Blok „Co się zmieni” dla akcji scenariusza (bez wykonywania). */
function CoSieZmieni({
  projekt,
  akcja,
  parametry,
}: {
  projekt: Projekt;
  akcja: Akcja;
  parametry?: ParametryAkcji;
}) {
  const wynik = useMemo(() => {
    const op = operacjaAkcji(akcja, projekt, parametry);
    if (!op.ok) return { blad: op.blad, linie: [] as string[] };
    if (op.wartosc === null) return { blad: null, linie: [] as string[] };
    const p = przygotujPropozycje(projekt, op.wartosc);
    return p.ok
      ? { blad: null, linie: opisZmianTekstem(p.wartosc.zmiany) }
      : { blad: p.blad, linie: [] as string[] };
  }, [projekt, akcja, parametry]);
  return (
    <div
      data-testid="asystent-co-sie-zmieni"
      className="rounded-karta border border-obramowanie p-3 text-sm"
    >
      <h3 className="font-medium">Co się zmieni</h3>
      {wynik.blad ? (
        <p className="text-tekst-slaby">{wynik.blad}</p>
      ) : wynik.linie.length === 0 ? (
        <p>Nic się nie zmieni w projekcie.</p>
      ) : (
        <ul className="list-disc pl-5">
          {wynik.linie.map((l) => (
            <li key={l}>{l}</li>
          ))}
        </ul>
      )}
      <p className="mt-1 text-xs text-tekst-slaby">Jedno „Cofnij” cofa tę zmianę.</p>
    </div>
  );
}

function Blad({ tekst }: { tekst: string | null }) {
  return tekst ? (
    <p role="alert" className="text-sm text-blad">
      {tekst}
    </p>
  ) : null;
}

/** Krok `dzialka`: numer z ewidencji (ULDK) albo wymiary — działka z przykładu zastępuje przykład. */
export function KrokDzialka({
  projekt,
  zastosuj,
  importer,
  naDalej,
  wstecz,
}: {
  projekt: Projekt;
  zastosuj: Zastosuj;
  importer: (operacja: Operacja) => Promise<WynikImportu>;
  naDalej: () => void;
  wstecz?: (() => void) | undefined;
}) {
  const idForm = useId();
  const idSzer = useId();
  const idGl = useId();
  const [tryb, ustawTryb] = useState<'numer' | 'wymiary'>('numer');
  const [szer, ustawSzer] = useState('');
  const [gl, ustawGl] = useState('');
  const [blad, ustawBlad] = useState<string | null>(null);
  const [zajety, ustawZajety] = useState(false);
  const przyklad = spelniony('jest-przykladem', projekt);
  const s = parsujDlugosc(szer);
  const g = parsujDlugosc(gl);
  const parametry: ParametryAkcji | undefined =
    s.ok && g.ok ? { szerokosc: s.wartosc, glebokosc: g.wartosc } : undefined;

  const ustaw = async () => {
    if (!s.ok || !g.ok) {
      ustawBlad(!s.ok ? `Szerokość: ${s.blad}` : !g.ok ? `Głębokość: ${g.blad}` : null);
      return;
    }
    const op = operacjaAkcji('dzialka-z-wymiarow', projekt, parametry);
    if (!op.ok) return ustawBlad(op.blad);
    ustawZajety(true);
    const w = await zastosuj(op.wartosc);
    ustawZajety(false);
    if (!w.ok) return ustawBlad(w.komunikat);
    naDalej();
  };

  return (
    <div className="flex flex-col gap-3">
      {przyklad && (
        <p className="text-sm" data-testid="asystent-przyklad">
          Widzisz przykładowy projekt. Gdy ustawisz swoją działkę, jego obiekty zostaną usunięte —
          „Cofnij” je przywróci.
        </p>
      )}
      <div className="flex flex-wrap gap-2" role="group" aria-label="Sposób podania działki">
        <Przycisk
          className={DOTYK}
          aria-pressed={tryb === 'numer'}
          onClick={() => ustawTryb('numer')}
        >
          Mam numer działki
        </Przycisk>
        <Przycisk
          className={DOTYK}
          aria-pressed={tryb === 'wymiary'}
          onClick={() => ustawTryb('wymiary')}
        >
          Podaję wymiary
        </Przycisk>
      </div>
      {tryb === 'numer' ? (
        <ZnajdzDzialke
          naRysuj={() => ustawTryb('wymiary')}
          importer={importer}
          poImporcie={naDalej}
        />
      ) : (
        <form
          id={idForm}
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            void ustaw();
          }}
          noValidate
        >
          <p className="text-sm text-tekst-slaby">
            Działka będzie prostokątem — granicę poprawisz później.
          </p>
          <div className="grid grid-cols-2 gap-2 text-sm">
            <div className="flex flex-col gap-1">
              <label htmlFor={idSzer}>Szerokość działki</label>
              <input
                id={idSzer}
                className={POLE}
                inputMode="decimal"
                autoComplete="off"
                placeholder="np. 20 m"
                value={szer}
                onChange={(e) => ustawSzer(e.target.value)}
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor={idGl}>Głębokość działki</label>
              <input
                id={idGl}
                className={POLE}
                inputMode="decimal"
                autoComplete="off"
                placeholder="np. 30 m"
                value={gl}
                onChange={(e) => ustawGl(e.target.value)}
              />
            </div>
          </div>
          {parametry && (
            <CoSieZmieni projekt={projekt} akcja="dzialka-z-wymiarow" parametry={parametry} />
          )}
          <Blad tekst={blad} />
        </form>
      )}
      <PasekKrokow
        wstecz={wstecz}
        dodatkowe={
          !przyklad && (
            <Przycisk className={DOTYK} onClick={naDalej}>
              Zostaw obecną działkę
            </Przycisk>
          )
        }
        glowny={
          tryb === 'wymiary' && (
            <Przycisk
              type="submit"
              form={idForm}
              wariant="podstawowy"
              className={DOTYK}
              disabled={zajety}
            >
              Ustaw działkę i dalej
            </Przycisk>
          )
        }
      />
    </div>
  );
}

/** Krok `droga`: wskazanie boku działki przy drodze albo pominięcie. */
export function KrokDroga({
  projekt,
  zastosuj,
  naDalej,
  wstecz,
  naBok,
}: {
  projekt: Projekt;
  zastosuj: Zastosuj;
  naDalej: () => void;
  wstecz?: (() => void) | undefined;
  /** Bok do podświetlenia na rzucie (najechany/z fokusem albo wybrany) i czy pokazać numery wierzchołków. */
  naBok?: ((bok: number | null, numery: boolean) => void) | undefined;
}) {
  const [bok, ustawBok] = useState<number | null>(null);
  const [wskazany, ustawWskazany] = useState<number | null>(null);
  const [blad, ustawBlad] = useState<string | null>(null);
  const [zajety, ustawZajety] = useState(false);
  const granica = projekt.site.boundary;
  const nazwy = opisyBokow(granica, projekt.site.north, projekt.site.road?.edge);
  const parametry: ParametryAkcji | undefined = bok === null ? undefined : { bok };
  const idGrupy = useId();
  const podswietlony = wskazany ?? bok;
  useEffect(() => {
    naBok?.(podswietlony, true);
  }, [naBok, podswietlony]);
  useEffect(() => () => naBok?.(null, false), [naBok]);

  const ustaw = async () => {
    const op = operacjaAkcji('droga', projekt, parametry);
    if (!op.ok) return ustawBlad(op.blad);
    ustawZajety(true);
    const w = await zastosuj(op.wartosc);
    ustawZajety(false);
    if (!w.ok) return ustawBlad(w.komunikat);
    naDalej();
  };

  return (
    <div className="flex flex-col gap-3">
      <div role="radiogroup" aria-labelledby={idGrupy} className="flex flex-col gap-2">
        <span id={idGrupy} className="sr-only">
          Bok działki przy drodze
        </span>
        {granica.map((_, i) => (
          <label
            key={i}
            data-bok={i}
            className="flex min-h-11 cursor-pointer items-center gap-2 rounded-karta border border-obramowanie px-3 py-2 text-sm"
            onMouseEnter={() => ustawWskazany(i)}
            onMouseLeave={() => ustawWskazany(null)}
            onFocus={() => ustawWskazany(i)}
            onBlur={() => ustawWskazany(null)}
          >
            <input
              type="radio"
              name="asystent-bok"
              checked={bok === i}
              onChange={() => ustawBok(i)}
            />
            {`Bok ${String(i + 1)}–${String(((i + 1) % granica.length) + 1)} (${nazwy[i]?.nazwa ?? ''})`}
          </label>
        ))}
      </div>
      {parametry && <CoSieZmieni projekt={projekt} akcja="droga" parametry={parametry} />}
      <Blad tekst={blad} />
      <PasekKrokow
        wstecz={wstecz}
        dodatkowe={
          <Przycisk className={DOTYK} onClick={naDalej}>
            Nie wiem — pomiń
          </Przycisk>
        }
        glowny={
          <Przycisk
            wariant="podstawowy"
            className={DOTYK}
            disabled={bok === null || zajety}
            onClick={() => void ustaw()}
          >
            Ustaw drogę i dalej
          </Przycisk>
        }
      />
    </div>
  );
}

/** Krok `wybor` (np. plan miejscowy): opcje, „Co się zmieni” dla wybranej i „Dalej”. */
export function KrokWybor({
  krok,
  projekt,
  wybrana,
  naWybor,
  zastosuj,
  naDalej,
  wstecz,
}: {
  krok: Krok;
  projekt: Projekt;
  wybrana: string | undefined;
  naWybor: (opcjaId: string) => void;
  zastosuj: Zastosuj;
  naDalej: (opcjaId: string) => void;
  wstecz?: (() => void) | undefined;
}) {
  const idGrupy = useId();
  const [blad, ustawBlad] = useState<string | null>(null);
  const [zajety, ustawZajety] = useState(false);
  const opcja: Opcja | undefined = krok.opcje?.find((o) => o.id === wybrana);

  const dalej = async () => {
    if (!opcja) return;
    if (opcja.akcja !== undefined) {
      const op = operacjaAkcji(opcja.akcja, projekt);
      if (!op.ok) return ustawBlad(op.blad);
      if (op.wartosc !== null) {
        ustawZajety(true);
        const w = await zastosuj(op.wartosc);
        ustawZajety(false);
        if (!w.ok) return ustawBlad(w.komunikat);
      }
    }
    naDalej(opcja.id);
  };

  return (
    <div className="flex flex-col gap-3">
      <div role="radiogroup" aria-labelledby={idGrupy} className="flex flex-col gap-2">
        <span id={idGrupy} className="sr-only">
          {krok.tresc}
        </span>
        {krok.opcje?.map((o) => (
          <label
            key={o.id}
            className="flex min-h-11 cursor-pointer flex-col justify-center gap-0.5 rounded-karta border border-obramowanie px-3 py-2 text-sm"
          >
            <span className="flex items-center gap-2">
              <input
                type="radio"
                name={`asystent-${krok.id}`}
                checked={wybrana === o.id}
                onChange={() => naWybor(o.id)}
              />
              {o.etykieta}
            </span>
            {o.opis && <span className="pl-6 text-xs text-tekst-slaby">{o.opis}</span>}
          </label>
        ))}
      </div>
      {opcja?.akcja !== undefined && <CoSieZmieni projekt={projekt} akcja={opcja.akcja} />}
      <Blad tekst={blad} />
      <PasekKrokow
        wstecz={wstecz}
        glowny={
          <Przycisk
            wariant="podstawowy"
            className={DOTYK}
            disabled={!opcja || zajety}
            onClick={() => void dalej()}
          >
            Dalej
          </Przycisk>
        }
      />
    </div>
  );
}

/** Krok `kreator-domu`: jedno pytanie kreatora na ekran (to samo, co w oknie „Dobierz gotowy układ”). */
export function KrokKreator({
  dane,
  stan,
  naStan,
  naWstecz,
  naDalej,
  przyciskiWstecz = true,
}: {
  dane: Dane;
  stan: StanKreatora;
  naStan: (s: StanKreatora) => void;
  naWstecz: () => void;
  naDalej: () => void;
  przyciskiWstecz?: boolean;
}) {
  const pytania = dane.kreator.pytania;
  const pytanie = pytania[stan.krok];
  const budzetPoprawny = Object.keys(bledyBudzetu(stan)).length === 0;
  if (!pytanie) return null;
  const moznaDalej =
    pytanie.rodzaj === 'kwota' ? budzetPoprawny : wybranaOpcja(stan, pytanie.id) !== undefined;
  const idz = (k: number, s: StanKreatora = stan) => {
    if (k >= pytania.length) {
      naStan(s);
      naDalej();
    } else naStan({ ...s, krok: k });
  };
  return (
    <div className="flex flex-col gap-3">
      {pytanie.pomoc && <p className="text-sm text-tekst-slaby">{pytanie.pomoc}</p>}
      {pytanie.rodzaj === 'kwota' ? (
        <PolaBudzetu stan={stan} naStan={naStan} />
      ) : (
        <PytanieWyboru pytanie={pytanie} stan={stan} naStan={naStan} />
      )}
      <PasekKrokow
        wstecz={
          przyciskiWstecz
            ? () => (stan.krok === 0 ? naWstecz() : naStan({ ...stan, krok: stan.krok - 1 }))
            : undefined
        }
        dodatkowe={
          <Przycisk
            className={DOTYK}
            onClick={() =>
              idz(
                stan.krok + 1,
                pytanie.rodzaj === 'kwota' ? pominBudzet(stan) : pominPytanie(stan, pytanie.id),
              )
            }
          >
            Pomiń
          </Przycisk>
        }
        glowny={
          <Przycisk
            wariant="podstawowy"
            className={DOTYK}
            disabled={!moznaDalej}
            onClick={() => idz(stan.krok + 1)}
          >
            Dalej
          </Przycisk>
        }
      />
    </div>
  );
}

/** Krok `uklad`: propozycje z `dobierzUklady`; gdy żaden nie mieści się na działce — komunikat. */
export function KrokUklad({
  dane,
  stan,
  projekt,
  naWybor,
  naGotowe,
  wstecz,
}: {
  dane: Dane;
  stan: StanKreatora;
  projekt: Projekt;
  naWybor: (o: OpisUkladu) => void;
  naGotowe: () => void;
  wstecz?: (() => void) | undefined;
}): ReactNode {
  const wynik = useMemo(
    () => dobierzUklady(dane.katalog, dane.kreator, odpowiedziZeStanu(stan, dane.kreator), projekt),
    [dane, stan, projekt],
  );
  const mieszczace = wynik.propozycje.filter((p) => p.miesciSieNaDzialce !== false);
  if (mieszczace.length === 0) {
    return (
      <div className="flex flex-col gap-3" data-testid="asystent-brak-ukladu">
        <p role="alert" className="text-sm text-blad">
          Żaden układ nie mieści się na działce.
        </p>
        <p className="text-sm text-tekst-slaby">
          Wróć i zmień odpowiedzi albo przejrzyj wszystkie gotowe układy.
        </p>
        <PasekKrokow
          wstecz={wstecz}
          glowny={
            <Przycisk className={DOTYK} onClick={naGotowe}>
              Gotowe układy
            </Przycisk>
          }
        />
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-3">
      <ProponowaneUklady dane={dane} stan={stan} naWybor={naWybor} naLista={naGotowe} />
      <PasekKrokow wstecz={wstecz} />
    </div>
  );
}
