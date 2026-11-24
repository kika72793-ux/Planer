import { useId, useState, type FormEvent } from 'react';
import type { Harmonogram } from '@/budowa/harmonogram';
import type { PrzerwaDanych } from '@/budowa/przerwy';
import type { Operacja, Projekt } from '@/projekt/schemat';
import { Przycisk } from '@/ui/Przycisk';
import { DNI, zLiczba } from '@/wspolne/liczebniki';
import type { Wynik } from '@/wspolne/wynik';
import { dataPl } from './dataPl';
import { PrzyciskPomocy } from './PrzyciskPomocy';

/**
 * Interfejs przerw technologicznych (E22-01c, ADR-051 p. 6) — osobny leniwy kawałek: sekcja
 * „Przerwy technologiczne” w kroku planu i pole „Rezerwa pogodowa”. Wartości dni nie są w danych
 * aplikacji bez źródła: użytkownik wpisuje je z karty technicznej swojego materiału
 * (`setTechGap`: dni, adres https karty, notatka). Zmiany tylko operacjami.
 */

type Wykonaj = (op: Wynik<Operacja, string> | Operacja) => boolean;

const DOTYK = 'max-sm:min-h-11 max-sm:min-w-11';
const POLE =
  'min-w-0 rounded-pole border border-obramowanie-mocne bg-powierzchnia px-2 py-1 max-sm:min-h-11';

/** Liczba całkowita dni 0…365 z tekstu (bez ułamków i znaków); `null` — niepoprawna. */
function parsujDni(tekst: string, min: number): number | null {
  const t = tekst.trim();
  if (!/^\d{1,3}$/.test(t)) return null;
  const n = Number(t);
  return n >= min && n <= 365 ? n : null;
}

function FormularzKarty({
  przerwa,
  etykieta,
  projekt,
  wykonaj,
  naKoniec,
}: {
  przerwa: PrzerwaDanych;
  etykieta: string;
  projekt: Projekt;
  wykonaj: Wykonaj;
  naKoniec: () => void;
}) {
  const idDni = useId();
  const idUrl = useId();
  const idUwagi = useId();
  const wpis = projekt.construction?.gaps?.[przerwa.id];
  const [dni, ustawDni] = useState(wpis ? String(wpis.days) : '');
  const [url, ustawUrl] = useState(wpis?.sheet?.url ?? '');
  const [uwaga, ustawUwage] = useState(wpis?.sheet?.note ?? '');
  const [blad, ustawBlad] = useState<string | null>(null);
  const zapisz = (e: FormEvent) => {
    e.preventDefault();
    const n = parsujDni(dni, 0);
    if (n === null) return ustawBlad('Podaj liczbę dni: całkowitą, 0–365.');
    const adres = url.trim();
    if (adres !== '' && !/^https:\/\/\S+$/.test(adres)) {
      return ustawBlad('Adres karty musi zaczynać się od https://.');
    }
    const notatka = uwaga.trim();
    if (adres === '' && notatka !== '') {
      return ustawBlad(
        'Notatka zapisuje się razem z adresem karty (https://) — wpisz adres albo usuń notatkę.',
      );
    }
    const ok = wykonaj({
      type: 'setTechGap',
      gapId: przerwa.id,
      gap: {
        days: n,
        ...(adres === ''
          ? {}
          : { sheet: { url: adres, ...(notatka === '' ? {} : { note: notatka }) } }),
      },
    });
    ustawBlad(null);
    if (ok) naKoniec();
  };
  return (
    <form onSubmit={zapisz} className="mt-1 grid grid-cols-1 gap-2 sm:grid-cols-3" noValidate>
      <div className="flex flex-col gap-1">
        <label htmlFor={idDni} className="text-xs text-tekst-slaby">
          {`Dni przerwy z karty: ${etykieta}`}
        </label>
        <input
          id={idDni}
          type="text"
          inputMode="numeric"
          autoComplete="off"
          value={dni}
          onChange={(e) => ustawDni(e.target.value)}
          className={POLE}
        />
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor={idUrl} className="text-xs text-tekst-slaby">
          {`Adres karty (https): ${etykieta}`}
        </label>
        <input
          id={idUrl}
          type="url"
          maxLength={500}
          value={url}
          onChange={(e) => ustawUrl(e.target.value)}
          className={POLE}
        />
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor={idUwagi} className="text-xs text-tekst-slaby">
          {`Notatka do karty: ${etykieta}`}
        </label>
        <input
          id={idUwagi}
          type="text"
          maxLength={200}
          value={uwaga}
          onChange={(e) => ustawUwage(e.target.value)}
          className={POLE}
        />
      </div>
      {blad && (
        <p role="alert" className="text-xs text-blad sm:col-span-3">
          {blad}
        </p>
      )}
      <div className="flex flex-wrap gap-2 sm:col-span-3">
        <Przycisk type="submit" wariant="podstawowy" className={DOTYK}>
          Zapisz przerwę
        </Przycisk>
        <Przycisk type="button" className={DOTYK} onClick={naKoniec}>
          Anuluj
        </Przycisk>
      </div>
    </form>
  );
}

function WierszPrzerwy({
  przerwa,
  nazwy,
  projekt,
  wykonaj,
}: {
  przerwa: PrzerwaDanych;
  nazwy: ReadonlyMap<string, string>;
  projekt: Projekt;
  wykonaj: Wykonaj;
}) {
  const [formularz, ustawFormularz] = useState(false);
  const nazwa = (id: string) => nazwy.get(id) ?? id;
  const etykieta = `${nazwa(przerwa.po)} → ${nazwa(przerwa.przed)}`;
  const wpis = projekt.construction?.gaps?.[przerwa.id];
  const dni = wpis?.days ?? przerwa.dni;
  return (
    <li className="flex flex-col gap-1 text-xs" data-testid={`przerwa-${przerwa.id}`}>
      <p>
        <span className="font-medium">{etykieta}</span> — {przerwa.opis}
      </p>
      {wpis !== undefined ? (
        <p data-testid="przerwa-wartosc">
          {zLiczba(wpis.days, DNI)} — z karty technicznej Twojego materiału
          {wpis.sheet?.url ? (
            <>
              {': '}
              <a
                href={wpis.sheet.url}
                target="_blank"
                rel="noopener noreferrer"
                className="underline"
              >
                karta techniczna
              </a>
            </>
          ) : null}
          {wpis.sheet?.note ? ` (${wpis.sheet.note})` : ''}
        </p>
      ) : dni !== undefined ? (
        <p data-testid="przerwa-wartosc">
          {zLiczba(dni, DNI)} — źródło: {(przerwa.zrodla ?? []).map((z) => z.opis).join('; ')}
        </p>
      ) : (
        <p data-testid="przerwa-brak" className="text-ostrzezenie">
          brak danych — wpisz z karty technicznej
          {przerwa.doUzupelnienia ? ` (${przerwa.doUzupelnienia})` : ''}. Plan liczy na razie bez
          tej przerwy.
        </p>
      )}
      {formularz ? (
        <FormularzKarty
          przerwa={przerwa}
          etykieta={etykieta}
          projekt={projekt}
          wykonaj={wykonaj}
          naKoniec={() => ustawFormularz(false)}
        />
      ) : (
        <div className="flex flex-wrap gap-2">
          <Przycisk
            rozmiar="xs"
            className={DOTYK}
            aria-label={`Wpisz z karty: ${etykieta}`}
            onClick={() => ustawFormularz(true)}
          >
            Wpisz z karty
          </Przycisk>
          {wpis !== undefined && (
            <Przycisk
              rozmiar="xs"
              className={DOTYK}
              aria-label={`Usuń wpis z karty: ${etykieta}`}
              onClick={() => wykonaj({ type: 'setTechGap', gapId: przerwa.id, gap: null })}
            >
              Usuń wpis z karty
            </Przycisk>
          )}
        </div>
      )}
    </li>
  );
}

/** Sekcja „Przerwy technologiczne” kroku: przerwy z danych, w których krok jest `po` albo `przed`. */
export function PrzerwyKroku({
  przerwy,
  nazwy,
  projekt,
  wykonaj,
}: {
  przerwy: readonly PrzerwaDanych[];
  nazwy: ReadonlyMap<string, string>;
  projekt: Projekt;
  wykonaj: Wykonaj;
}) {
  const id = useId();
  return (
    <section aria-labelledby={id} data-testid="przerwy-kroku">
      <h4 id={id} className="text-xs font-semibold">
        Przerwy technologiczne
      </h4>
      <ul className="flex flex-col gap-2">
        {przerwy.map((p) => (
          <WierszPrzerwy key={p.id} przerwa={p} nazwy={nazwy} projekt={projekt} wykonaj={wykonaj} />
        ))}
      </ul>
    </section>
  );
}

/** Pole „Rezerwa pogodowa” planu (dni dodawane do końca ostatniego kroku) i jej podsumowanie. */
export function RezerwaPogodowa({
  projekt,
  h,
  wykonaj,
}: {
  projekt: Projekt;
  h: Harmonogram;
  wykonaj: Wykonaj;
}) {
  const id = useId();
  const [blad, ustawBlad] = useState<string | null>(null);
  const rezerwa = projekt.construction?.weatherReserve;
  const koniec = h.kroki.reduce<string | null>(
    (m, k) => (k.plan && (m === null || k.plan.koniec > m) ? k.plan.koniec : m),
    null,
  );
  const zatwierdz = (tekst: string) => {
    const t = tekst.trim();
    if (t === (rezerwa === undefined ? '' : String(rezerwa))) return ustawBlad(null);
    const n = t === '' ? null : parsujDni(t, 1);
    if (t !== '' && n === null)
      return ustawBlad('Podaj liczbę dni: całkowitą, 1–365 (puste — bez rezerwy).');
    ustawBlad(null);
    wykonaj({ type: 'setWeatherReserve', days: n });
  };
  return (
    <section aria-label="Rezerwa pogodowa" className="mb-3" data-testid="rezerwa-pogodowa">
      <div className="mb-1 flex flex-wrap items-center gap-2">
        <h4 className="mr-auto text-xs font-semibold">Przerwy w robotach</h4>
        <PrzyciskPomocy panel="przerwy" tytul="Przerwy w robotach" />
      </div>
      <div className="flex flex-col gap-1 sm:max-w-xs">
        <label htmlFor={id} className="text-sm text-tekst-slaby">
          Rezerwa pogodowa (dni)
        </label>
        <input
          id={id}
          type="text"
          inputMode="numeric"
          autoComplete="off"
          // Klucz z wartością: cofnięcie odświeża pole bez lokalnego stanu.
          key={rezerwa ?? ''}
          defaultValue={rezerwa === undefined ? '' : String(rezerwa)}
          className={POLE}
          onBlur={(e) => zatwierdz(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') zatwierdz(e.currentTarget.value);
          }}
        />
      </div>
      {blad && (
        <p role="alert" className="text-xs text-blad">
          {blad}
        </p>
      )}
      <p className="text-xs text-tekst-slaby" data-testid="rezerwa-podsumowanie">
        {rezerwa === undefined
          ? 'Bez rezerwy pogodowej.'
          : `Rezerwa pogodowa: ${zLiczba(rezerwa, DNI)}, wliczona w koniec ostatniego kroku.`}
        {koniec === null ? '' : ` Koniec planu: ${dataPl(koniec)}.`}
      </p>
    </section>
  );
}
