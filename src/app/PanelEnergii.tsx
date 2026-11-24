import { useId, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import type { Operacja, Przegroda, WarstwaPrzegrody } from '@/projekt/schemat';
import { ocenPrzegrody, type WynikPrzegrody } from '@/reguly/energia';
import { Przycisk } from '@/ui/Przycisk';
import { PoleLiczbowe } from '@/ui/PoleLiczbowe';
import { dzisiaj } from './dzien';
import {
  jestOtworem,
  NAZWY_RODZAJOW,
  noweIdPrzegrody,
  parsujGrubosc,
  parsujLambde,
  parsujRs,
  parsujUKarty,
  RODZAJE,
  sprawdzZrodlo,
  zapiszLambde,
  zapiszRs,
  zapiszU,
} from './energiaUi';
import { opisBledu } from './bledy';
import { useMagazyn, useProjekt } from './kontekst';
import { zestawAplikacji } from './zestawAplikacji';
import { PrzyciskPomocy } from './PrzyciskPomocy';

/**
 * Sekcja „Energia” panelu „Zgodność” (E22-06c, ADR-051 p. 10): przegrody domu z warstwami (grubość,
 * λ, źródło), opory przejmowania wpisane z projektu, U policzone przez `geometria/przenikanie`
 * i ocena wobec WT (`reguly/energia`). Dane projektu są liczbami całkowitymi (mm, mW/(m·K),
 * 10⁻⁴ m²·K/W, mW/(m²·K)); przecinek tylko w interfejsie. Każda zmiana to jedna operacja
 * (`setPartition`, `removePartition`) — „Cofnij” działa jak wszędzie. Leniwy kawałek.
 */

const POLE =
  'min-w-0 rounded-pole border border-obramowanie-mocne bg-powierzchnia px-2 py-1 max-sm:min-h-11';
const DOTYK = 'max-sm:min-h-11 max-sm:min-w-11';
const KOLOR: Record<WynikPrzegrody['status'], string> = {
  spelnia: 'text-sukces',
  'nie-spelnia': 'text-blad',
  'wymaga-sprawdzenia': 'text-ostrzezenie',
  'brak-danych': 'text-tekst-slaby',
};

export const PLAKIETKA_ENERGII = 'orientacyjnie — bez mostków i poprawek';
const BRAK_PROGU = 'Brak wartości granicznej — czeka na tekst jednolity przepisów (WT).';

function Pole({ id, etykieta, children }: { id: string; etykieta: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <label htmlFor={id} className="text-xs text-tekst-slaby">
        {etykieta}
      </label>
      {children}
    </div>
  );
}

/** Opis oceny przegrody wobec przepisów — zawsze tekstem (kolor nie jest jedynym nośnikiem). */
function opisOceny(w: WynikPrzegrody): string {
  const granica = w.uMaxMW === null ? '' : `${zapiszU(w.uMaxMW)} W/(m²·K)`;
  switch (w.status) {
    case 'spelnia':
      return `Spełnia: U nie przekracza wartości granicznej ${granica}.`;
    case 'nie-spelnia':
      return `Nie spełnia: U przekracza wartość graniczną ${granica}.`;
    case 'wymaga-sprawdzenia':
      return `Do sprawdzenia: wartość graniczna ${granica} z reguły niezweryfikowanej.`;
    default:
      return w.powod === 'czeka-na-tekst' ? BRAK_PROGU : `Brak oceny: ${w.opis}.`;
  }
}

/** Pole tekstowe źródła (https) zapisywane po opuszczeniu albo Enterem. */
function PoleZrodla({
  etykieta,
  poczatkowe,
  naZatwierdz,
}: {
  etykieta: string;
  poczatkowe: string;
  naZatwierdz: (adres: string | undefined) => string | null;
}) {
  const id = useId();
  const [tekst, ustaw] = useState(poczatkowe);
  const [blad, ustawBlad] = useState<string | null>(null);
  const zatwierdz = () => {
    if (tekst.trim() === poczatkowe) return ustawBlad(null);
    const z = sprawdzZrodlo(tekst);
    ustawBlad(z.ok ? naZatwierdz(z.wartosc) : z.blad);
  };
  return (
    <Pole id={id} etykieta={etykieta}>
      <input
        id={id}
        type="url"
        maxLength={500}
        autoComplete="off"
        value={tekst}
        aria-invalid={blad !== null}
        aria-describedby={blad ? `${id}-blad` : undefined}
        className={POLE}
        onChange={(e) => ustaw(e.target.value)}
        onBlur={zatwierdz}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            zatwierdz();
          }
        }}
      />
      {blad && (
        <p id={`${id}-blad`} role="alert" className="text-xs text-blad">
          {blad}
        </p>
      )}
    </Pole>
  );
}

interface StanWarstwy {
  nazwa: string;
  grubosc: string;
  lambda: string;
  zrodlo: string;
}
const PUSTA_WARSTWA: StanWarstwy = { nazwa: '', grubosc: '', lambda: '', zrodlo: '' };

async function odczytajWarstwe(
  s: StanWarstwy,
): Promise<{ w: WarstwaPrzegrody } | { blad: string }> {
  const nazwa = s.nazwa.trim();
  if (nazwa === '') return { blad: 'Wpisz nazwę warstwy.' };
  const g = await parsujGrubosc(s.grubosc);
  if (!g.ok) return { blad: g.blad };
  const l = parsujLambde(s.lambda);
  if (!l.ok) return { blad: l.blad };
  const z = sprawdzZrodlo(s.zrodlo);
  if (!z.ok) return { blad: z.blad };
  return {
    w: {
      name: nazwa,
      thickness: g.wartosc,
      lambda: l.wartosc,
      ...(z.wartosc === undefined ? {} : { source: { url: z.wartosc } }),
    },
  };
}

/** Cztery pola nowej warstwy (nazwa, grubość, λ, źródło) — wspólne dla „Dodaj warstwę” i „Dodaj przegrodę”. */
function PolaWarstwy({ stan, ustaw }: { stan: StanWarstwy; ustaw: (s: StanWarstwy) => void }) {
  const id = useId();
  const zmien = (k: keyof StanWarstwy) => (e: { target: { value: string } }) =>
    ustaw({ ...stan, [k]: e.target.value });
  return (
    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
      <Pole id={`${id}-n`} etykieta="Nazwa warstwy">
        <input
          id={`${id}-n`}
          type="text"
          maxLength={80}
          autoComplete="off"
          value={stan.nazwa}
          onChange={zmien('nazwa')}
          className={POLE}
        />
      </Pole>
      <Pole id={`${id}-g`} etykieta="Grubość warstwy (mm)">
        <input
          id={`${id}-g`}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          value={stan.grubosc}
          onChange={zmien('grubosc')}
          className={POLE}
        />
      </Pole>
      <Pole id={`${id}-l`} etykieta="λ nowej warstwy (W/(m·K))">
        <input
          id={`${id}-l`}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          value={stan.lambda}
          onChange={zmien('lambda')}
          className={POLE}
        />
      </Pole>
      <Pole id={`${id}-z`} etykieta="Źródło λ (adres https karty technicznej, opcjonalnie)">
        <input
          id={`${id}-z`}
          type="url"
          maxLength={500}
          autoComplete="off"
          value={stan.zrodlo}
          onChange={zmien('zrodlo')}
          className={POLE}
        />
      </Pole>
    </div>
  );
}

function WierszWarstwy({
  warstwa,
  numer,
  mozeUsunac,
  naZmiane,
  naUsun,
}: {
  warstwa: WarstwaPrzegrody;
  numer: number;
  mozeUsunac: boolean;
  /** Nowa wersja warstwy; zwraca komunikat błędu albo `null`. */
  naZmiane: (w: WarstwaPrzegrody) => string | null;
  naUsun: () => void;
}) {
  const { name, thickness, lambda, source } = warstwa;
  return (
    <li
      className="flex flex-col gap-2 rounded-pole border border-obramowanie p-2"
      data-testid="warstwa"
      data-numer={numer}
    >
      <p className="text-sm font-medium break-words">{`${numer}. ${name}`}</p>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <PoleLiczbowe
          etykieta="Grubość (mm)"
          wartosc={thickness}
          formatuj={(v) => `${v} mm`}
          doEdycji={String}
          parsuj={parsujGrubosc}
          naZatwierdz={(v) => naZmiane({ ...warstwa, thickness: v })}
        />
        <PoleLiczbowe
          etykieta="λ (W/(m·K))"
          wartosc={lambda}
          formatuj={(v) => `${zapiszLambde(v)} W/(m·K)`}
          doEdycji={zapiszLambde}
          parsuj={parsujLambde}
          naZatwierdz={(v) => naZmiane({ ...warstwa, lambda: v })}
        />
      </div>
      <PoleZrodla
        etykieta="Źródło λ (adres https, opcjonalnie)"
        poczatkowe={source?.url ?? ''}
        naZatwierdz={(adres) => {
          const { source: _stare, ...reszta } = warstwa;
          return naZmiane(adres === undefined ? reszta : { ...reszta, source: { url: adres } });
        }}
      />
      <div>
        <Przycisk
          type="button"
          rozmiar="s"
          className={DOTYK}
          disabled={!mozeUsunac}
          aria-label={`Usuń warstwę: ${name}`}
          onClick={naUsun}
        >
          Usuń warstwę
        </Przycisk>
      </div>
    </li>
  );
}

function KartaPrzegrody({
  przegroda: p,
  wynik,
  zapisz,
  usun,
}: {
  przegroda: Przegroda;
  wynik: WynikPrzegrody | undefined;
  zapisz: (p: Przegroda) => string | null;
  usun: (id: string) => void;
}) {
  const [nowa, ustawNowa] = useState<StanWarstwy | null>(null);
  const [blad, ustawBlad] = useState<string | null>(null);
  const warstwy = p.layers ?? [];
  const zmienWarstwe = (i: number, w: WarstwaPrzegrody) =>
    zapisz({ ...p, layers: warstwy.map((x, j) => (j === i ? w : x)) });
  const dodaj = async (e: FormEvent) => {
    e.preventDefault();
    if (nowa === null) return;
    const o = await odczytajWarstwe(nowa);
    if ('blad' in o) return ustawBlad(o.blad);
    const e2 = zapisz({ ...p, layers: [...warstwy, o.w] });
    ustawBlad(e2);
    if (e2 === null) ustawNowa(null);
  };
  return (
    <li
      className="flex flex-col gap-2 rounded-karta border border-obramowanie p-3"
      data-testid="przegroda"
      data-id={p.id}
      data-kind={p.kind}
      data-umw={wynik?.uMW ?? ''}
      data-status={wynik?.status ?? ''}
    >
      <div className="flex flex-wrap items-baseline gap-x-2">
        <h3 className="font-medium break-words">{p.name}</h3>
        <span className="text-xs text-tekst-slaby">{NAZWY_RODZAJOW[p.kind]}</span>
      </div>

      {jestOtworem(p.kind) ? (
        <PoleLiczbowe
          etykieta="U z karty producenta (W/(m²·K))"
          wartosc={p.uValue ?? 0}
          formatuj={(v) => `${zapiszU(v)} W/(m²·K)`}
          doEdycji={zapiszU}
          parsuj={parsujUKarty}
          naZatwierdz={(v) => zapisz({ ...p, uValue: v })}
        />
      ) : (
        <>
          <PoleLiczbowe
            etykieta="Opory przejmowania Rsi + Rse z projektu (m²·K/W)"
            wartosc={p.rs ?? 0}
            pusta={p.rs === undefined}
            formatuj={(v) => (p.rs === undefined ? '' : `${zapiszRs(v)} m²·K/W`)}
            doEdycji={(v) => (p.rs === undefined ? '' : zapiszRs(v))}
            parsuj={parsujRs}
            naZatwierdz={(v) => zapisz({ ...p, rs: v })}
          />
          <ul className="flex flex-col gap-2" aria-label={`Warstwy: ${p.name}`}>
            {warstwy.map((w, i) => (
              <WierszWarstwy
                key={`${i}-${w.name}`}
                warstwa={w}
                numer={i + 1}
                mozeUsunac={warstwy.length > 1}
                naZmiane={(nw) => zmienWarstwe(i, nw)}
                naUsun={() =>
                  ustawBlad(zapisz({ ...p, layers: warstwy.filter((_, j) => j !== i) }))
                }
              />
            ))}
          </ul>
          {nowa === null ? (
            <div>
              <Przycisk
                type="button"
                rozmiar="s"
                className={DOTYK}
                aria-label={`Dodaj warstwę: ${p.name}`}
                onClick={() => ustawNowa(PUSTA_WARSTWA)}
              >
                Dodaj warstwę
              </Przycisk>
            </div>
          ) : (
            <form
              onSubmit={(e) => void dodaj(e)}
              noValidate
              className="flex flex-col gap-2"
              aria-label={`Nowa warstwa: ${p.name}`}
            >
              <PolaWarstwy stan={nowa} ustaw={ustawNowa} />
              {blad && (
                <p role="alert" className="text-xs text-blad">
                  {blad}
                </p>
              )}
              <div className="flex flex-wrap gap-2">
                <Przycisk type="submit" wariant="podstawowy" className={DOTYK}>
                  Zapisz warstwę
                </Przycisk>
                <Przycisk type="button" className={DOTYK} onClick={() => ustawNowa(null)}>
                  Anuluj
                </Przycisk>
              </div>
            </form>
          )}
        </>
      )}
      {blad && nowa === null && (
        <p role="alert" className="text-xs text-blad">
          {blad}
        </p>
      )}

      {wynik && (
        <div className="text-sm" data-testid="wynik-przegrody">
          {wynik.uMW === null ? (
            <p data-testid="wartosc-u">U: nie można policzyć — {wynik.opis}.</p>
          ) : (
            <p data-testid="wartosc-u">
              U = <strong>{zapiszU(wynik.uMW)}</strong> W/(m²·K)
            </p>
          )}
          <p
            data-testid="ocena-wt"
            data-status={wynik.status}
            data-umax={wynik.uMaxMW ?? ''}
            className={KOLOR[wynik.status]}
          >
            {opisOceny(wynik)}
          </p>
          {wynik.podstawa && (
            <details className="text-xs text-tekst-slaby">
              <summary className="cursor-pointer">Podstawa: {wynik.podstawa.opis}</summary>
              <blockquote className="mt-1 border-l-2 border-obramowanie-mocne pl-2">
                {wynik.podstawa.cytat}
              </blockquote>
            </details>
          )}
          <p className="text-xs text-tekst-slaby" data-testid="plakietka-energii">
            {PLAKIETKA_ENERGII}
          </p>
        </div>
      )}
      <div>
        <Przycisk
          type="button"
          rozmiar="s"
          className={DOTYK}
          aria-label={`Usuń przegrodę: ${p.name}`}
          onClick={() => usun(p.id)}
        >
          Usuń przegrodę
        </Przycisk>
      </div>
    </li>
  );
}

function FormularzPrzegrody({
  istniejace,
  zapisz,
  naKoniec,
}: {
  istniejace: readonly string[];
  zapisz: (p: Przegroda) => string | null;
  naKoniec: () => void;
}) {
  const id = useId();
  const [rodzaj, ustawRodzaj] = useState<Przegroda['kind']>('wall');
  const [nazwa, ustawNazwe] = useState('');
  const [warstwa, ustawWarstwe] = useState<StanWarstwy>(PUSTA_WARSTWA);
  const [rs, ustawRs] = useState('');
  const [u, ustawU] = useState('');
  const [blad, ustawBlad] = useState<string | null>(null);
  const otwor = jestOtworem(rodzaj);
  const wyslij = async (e: FormEvent) => {
    e.preventDefault();
    const baza = {
      id: noweIdPrzegrody(istniejace),
      kind: rodzaj,
      name: nazwa.trim() === '' ? NAZWY_RODZAJOW[rodzaj] : nazwa.trim(),
    };
    let przegroda: Przegroda;
    if (otwor) {
      const w = parsujUKarty(u);
      if (!w.ok) return ustawBlad(w.blad);
      przegroda = { ...baza, uValue: w.wartosc };
    } else {
      const o = await odczytajWarstwe(warstwa);
      if ('blad' in o) return ustawBlad(o.blad);
      const r = rs.trim() === '' ? null : parsujRs(rs);
      if (r !== null && !r.ok) return ustawBlad(r.blad);
      przegroda = { ...baza, layers: [o.w], ...(r === null ? {} : { rs: r.wartosc }) };
    }
    const blad2 = zapisz(przegroda);
    ustawBlad(blad2);
    if (blad2 === null) naKoniec();
  };
  return (
    <form
      onSubmit={(e) => void wyslij(e)}
      noValidate
      aria-label="Nowa przegroda"
      className="flex flex-col gap-2 rounded-karta border border-obramowanie p-3"
    >
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <Pole id={`${id}-r`} etykieta="Rodzaj przegrody">
          <select
            id={`${id}-r`}
            value={rodzaj}
            onChange={(e) => ustawRodzaj(e.target.value as Przegroda['kind'])}
            className={POLE}
          >
            {RODZAJE.map((k) => (
              <option key={k} value={k}>
                {NAZWY_RODZAJOW[k]}
              </option>
            ))}
          </select>
        </Pole>
        <Pole id={`${id}-n`} etykieta="Nazwa przegrody (puste = nazwa rodzaju)">
          <input
            id={`${id}-n`}
            type="text"
            maxLength={80}
            autoComplete="off"
            value={nazwa}
            onChange={(e) => ustawNazwe(e.target.value)}
            className={POLE}
          />
        </Pole>
      </div>
      {otwor ? (
        <Pole id={`${id}-u`} etykieta="U z karty producenta (W/(m²·K))">
          <input
            id={`${id}-u`}
            type="text"
            inputMode="decimal"
            autoComplete="off"
            value={u}
            onChange={(e) => ustawU(e.target.value)}
            className={POLE}
          />
        </Pole>
      ) : (
        <>
          <p className="text-xs text-tekst-slaby">
            Pierwsza warstwa (kolejne dodasz w przegrodzie).
          </p>
          <PolaWarstwy stan={warstwa} ustaw={ustawWarstwe} />
          <Pole
            id={`${id}-rs`}
            etykieta="Opory przejmowania Rsi + Rse z projektu (m²·K/W, opcjonalnie)"
          >
            <input
              id={`${id}-rs`}
              type="text"
              inputMode="decimal"
              autoComplete="off"
              value={rs}
              onChange={(e) => ustawRs(e.target.value)}
              className={POLE}
            />
          </Pole>
        </>
      )}
      {blad && (
        <p role="alert" className="text-xs text-blad">
          {blad}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Przycisk type="submit" wariant="podstawowy" className={DOTYK}>
          Zapisz przegrodę
        </Przycisk>
        <Przycisk type="button" className={DOTYK} onClick={naKoniec}>
          Anuluj
        </Przycisk>
      </div>
    </form>
  );
}

export function PanelEnergii() {
  const magazyn = useMagazyn();
  const projekt = useProjekt((s) => s.historia.projekt);
  const przegrody = projekt.energy?.partitions;
  const [formularz, ustawFormularz] = useState(false);
  const [blad, ustawBlad] = useState<string | null>(null);
  const wyniki = useMemo(
    () =>
      new Map(
        ocenPrzegrody(projekt, [zestawAplikacji()], dzisiaj()).map((w) => [w.przegrodaId, w]),
      ),
    [projekt],
  );
  /** Jedna operacja; komunikat odrzucenia wraca do wołającego (pole albo formularz). */
  const wyslij = (op: Operacja): string | null => {
    const w = magazyn.getState().sprobuj(op);
    ustawBlad(null);
    return w.ok ? null : opisBledu(w.blad);
  };
  const zapisz = (partition: Przegroda) => wyslij({ type: 'setPartition', partition });
  return (
    <section
      aria-label="Energia: U przegród"
      data-testid="panel-energii"
      className="karta mt-3 p-4"
    >
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <h2 className="mr-auto font-semibold">Energia — U przegród</h2>
        <PrzyciskPomocy panel="energia" tytul="Energia i ocieplenie" />
        <span
          className="rounded-pole border border-obramowanie px-2 text-xs text-tekst-slaby"
          data-testid="plakietka-energii-panel"
        >
          {PLAKIETKA_ENERGII}
        </span>
      </div>
      <p className="text-xs text-tekst-slaby">
        U liczone z warstw (grubość, λ) i oporów przejmowania wpisanych z projektu. Okna i drzwi — U
        z karty producenta. Wynik nie zastępuje świadectwa charakterystyki energetycznej ani opinii
        projektanta.
      </p>
      {przegrody === undefined ? (
        <p className="mt-2 text-sm" data-testid="energia-pusta">
          Nie dodano jeszcze przegród. Dodaj ścianę, dach, podłogę, strop, okno albo drzwi.
        </p>
      ) : (
        <ul className="mt-2 flex flex-col gap-3" data-testid="lista-przegrod">
          {przegrody.map((p) => (
            <KartaPrzegrody
              key={p.id}
              przegroda={p}
              wynik={wyniki.get(p.id)}
              zapisz={zapisz}
              usun={(idp) => {
                const e = wyslij({ type: 'removePartition', id: idp });
                if (e !== null) ustawBlad(e);
              }}
            />
          ))}
        </ul>
      )}
      {blad && (
        <p role="alert" className="mt-2 text-xs text-blad">
          {blad}
        </p>
      )}
      <div className="mt-3">
        {formularz ? (
          <FormularzPrzegrody
            istniejace={(przegrody ?? []).map((p) => p.id)}
            zapisz={zapisz}
            naKoniec={() => ustawFormularz(false)}
          />
        ) : (
          <Przycisk type="button" className={DOTYK} onClick={() => ustawFormularz(true)}>
            Dodaj przegrodę
          </Przycisk>
        )}
      </div>
    </section>
  );
}
