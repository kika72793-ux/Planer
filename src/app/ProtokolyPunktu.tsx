import { useEffect, useId, useState } from 'react';
import type { ListaEtapu } from '@/budowa/listy';
import { przypomnieniaOkresowe } from '@/budowa/przypomnienia';
import { rodzajeDlaPunktu, type DaneProtokolow, type RodzajProtokolu } from '@/budowa/protokoly';
import type { Protokol } from '@/projekt/schemat';
import { Przycisk } from '@/ui/Przycisk';
import { pobierzPlik } from '@/ui/Udostepnij';
import ekstUrl from '@fontsource/roboto/files/roboto-latin-ext-400-normal.woff?url';
import lacUrl from '@fontsource/roboto/files/roboto-latin-400-normal.woff?url';
import { opisBledu } from './bledy';
import { wczytajDaneList } from './daneList';
import { wczytajDaneProtokolow, zestawyOkresow } from './daneProtokolow';
import { projektDoNaglowka } from './infoProjektu';
import { useMagazyn, useProjekt } from './kontekst';
import { operacjaPolaPunktu } from './listyUi';
import { Potwierdzenie } from './Potwierdzenie';
import {
  MAKS_NOTATKI_PROTOKOLU,
  MAKS_PROTOKOLOW,
  MAKS_SIGNEDBY,
  OPIS_OKRESU_Z_PRZEPISOW,
  WYNIKI,
  etykietaJednostki,
  noweIdProtokolu,
  opisWartosci,
  operacjaProtokolow,
  ostrzezeniePdfProtokolu,
  zbudujProtokol,
} from './protokolyUi';
import { dataPl } from './dataPl';
import { PrzyciskPomocy } from './PrzyciskPomocy';

const DOTYK = 'max-sm:min-h-11 max-sm:min-w-11';
const POLE =
  'min-w-0 rounded-pole border border-obramowanie-mocne bg-powierzchnia px-2 py-1 max-sm:min-h-11';
const ETYKIETA = 'text-xs text-tekst-slaby';

const pobierzBajty = async (url: string) => {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Nie udało się pobrać czcionki (${res.status}).`);
  return new Uint8Array(await res.arrayBuffer());
};

const CALKOWITA = /^\d{1,4}$/;

/**
 * Protokoły prób, powtarzanie i okres punktu listy (E22-04c, ADR-051 p. 8) — część szczegółów
 * punktu przy włączonej funkcji „protokoly”. Każde zatwierdzenie to jedna `setCheckState`
 * (jedno „Cofnij”). Protokół wpisuje osoba podpisująca: wynik i wartości są jej, aplikacja nic
 * nie ocenia i nie podaje wymaganych wartości z norm. Leniwy kawałek (dane rodzajów osobno).
 */
export function ProtokolyPunktu({
  punkt,
  listy,
  dzis,
}: {
  punkt: { id: string; tytul: string; etapId: string };
  listy: readonly ListaEtapu[];
  dzis: string;
}) {
  const [dane, ustawDane] = useState<DaneProtokolow | null>(null);
  useEffect(() => {
    let zywy = true;
    void wczytajDaneProtokolow().then((w) => zywy && w.ok && ustawDane(w.wartosc));
    return () => {
      zywy = false;
    };
  }, []);
  if (dane === null) return null;
  const okres = listy.flatMap((l) => l.punkty).find((p) => p.id === punkt.id)?.okres;
  return (
    <section
      aria-label="Protokoły i przypomnienia okresowe"
      data-testid="protokoly-punktu"
      className="flex flex-col gap-2"
    >
      <Protokoly punkt={punkt} rodzaje={rodzajeDlaPunktu(dane, punkt.id)} dzis={dzis} />
      <Okresowe punkt={punkt} listy={listy} dzis={dzis} maOkres={okres !== undefined} />
    </section>
  );
}

function useZapis(punktId: string) {
  const magazyn = useMagazyn();
  const [blad, ustawBlad] = useState<string | null>(null);
  const [info, ustawInfo] = useState('');
  const zapisz = (zmiana: Parameters<typeof operacjaPolaPunktu>[2], komunikat: string): boolean => {
    const op = operacjaPolaPunktu(punktId, magazyn.getState().historia.projekt, zmiana);
    if (op === null) return true;
    const w = magazyn.getState().sprobuj(op);
    ustawBlad(w.ok ? null : opisBledu(w.blad));
    if (w.ok) ustawInfo(komunikat);
    return w.ok;
  };
  return { magazyn, blad, ustawBlad, info, ustawInfo, zapisz };
}

function Protokoly({
  punkt,
  rodzaje,
  dzis,
}: {
  punkt: { id: string; tytul: string; etapId: string };
  rodzaje: RodzajProtokolu[];
  dzis: string;
}) {
  const id = useId();
  const projekt = useProjekt((s) => s.historia.projekt);
  const { magazyn, blad, ustawBlad, info, ustawInfo } = useZapis(punkt.id);
  const [otwarty, ustawOtwarty] = useState(false);
  const [rodzajId, ustawRodzaj] = useState(rodzaje[0]?.id ?? '');
  const [on, ustawOn] = useState(dzis);
  const [pola, ustawPola] = useState<Record<string, string>>({});
  const [wynik, ustawWynik] = useState('');
  const [podpis, ustawPodpis] = useState('');
  const [notatka, ustawNotatke] = useState('');
  const [bledy, ustawBledy] = useState<Record<string, string>>({});
  const [pytanie, ustawPytanie] = useState<Protokol | null>(null);
  const [pdf, ustawPdf] = useState('');
  const [nazwyEtapow, ustawNazwyEtapow] = useState<Map<string, string>>(new Map());
  const protokoly = projekt.checks?.state[punkt.id]?.protocols ?? [];
  const rodzaj = rodzaje.find((r) => r.id === rodzajId);
  useEffect(() => {
    void wczytajDaneList().then((w) => {
      if (w.ok) ustawNazwyEtapow(new Map(w.wartosc.indeks.etapy.map((e) => [e.id, e.nazwa])));
    });
  }, []);
  if (rodzaje.length === 0 && protokoly.length === 0) return null;
  const nazwaRodzaju = (k: string) => rodzaje.find((r) => r.id === k)?.nazwa ?? k;

  const zamknij = () => {
    ustawOtwarty(false);
    ustawBledy({});
    ustawPola({});
    ustawWynik('');
    ustawPodpis('');
    ustawNotatke('');
  };
  const zatwierdz = () => {
    if (rodzaj === undefined) return;
    const biezacy = magazyn.getState().historia.projekt;
    const w = zbudujProtokol(
      rodzaj,
      { rodzajId, on, pola, result: wynik, signedBy: podpis, notes: notatka },
      noweIdProtokolu(rodzaj.id, biezacy),
    );
    ustawBledy(w.bledy);
    if (w.protokol === null) return;
    const nowy = w.protokol;
    const op = operacjaProtokolow(punkt.id, biezacy, (s) => [...s, nowy]);
    if (op === null) return;
    const r = magazyn.getState().sprobuj(op);
    ustawBlad(r.ok ? null : opisBledu(r.blad));
    if (!r.ok) return;
    ustawInfo(`Zapisano protokół (${rodzaj.nazwa}).`);
    zamknij();
  };
  const usun = (p: Protokol) => {
    const op = operacjaProtokolow(punkt.id, magazyn.getState().historia.projekt, (s) =>
      s.filter((x) => x.id !== p.id),
    );
    if (op === null) return;
    const r = magazyn.getState().sprobuj(op);
    ustawBlad(r.ok ? null : opisBledu(r.blad));
    if (r.ok) ustawInfo(`Usunięto protokół (${nazwaRodzaju(p.kind)}).`);
  };
  const pobierzPdf = async (p: Protokol) => {
    const rodzajPdf = rodzaje.find((r) => r.id === p.kind);
    if (rodzajPdf === undefined) {
      ustawPdf('Nie można przygotować PDF — nieznany rodzaj protokołu.');
      return;
    }
    ustawPdf('Przygotowuję plik PDF…');
    try {
      const [{ zbudujPdfProtokolu }, lacinska, rozszerzona] = await Promise.all([
        import('@/widok2d/protokolPdf'),
        pobierzBajty(lacUrl),
        pobierzBajty(ekstUrl),
      ]);
      const biezacy = magazyn.getState().historia.projekt;
      const { bajty, nazwaPliku } = await zbudujPdfProtokolu(
        {
          rodzaj: rodzajPdf,
          protokol: p,
          punkt: { tytul: punkt.tytul, etap: nazwyEtapow.get(punkt.etapId) ?? punkt.etapId },
          nazwaProjektu: projektDoNaglowka(biezacy),
        },
        { lacinska, rozszerzona },
      );
      pobierzPlik(new File([bajty as BlobPart], nazwaPliku, { type: 'application/pdf' }));
      ustawPdf(`Zapisano ${nazwaPliku}.`);
    } catch {
      ustawPdf('Nie udało się przygotować pliku PDF. Spróbuj ponownie.');
    }
  };
  const naPdf = (p: Protokol) => {
    if (ostrzezeniePdfProtokolu(p) === null) void pobierzPdf(p);
    else ustawPytanie(p);
  };

  return (
    <div
      role="group"
      aria-label="Protokoły prób"
      data-testid="protokoly"
      className="flex flex-col gap-2 rounded-pole border border-obramowanie p-2"
    >
      <div className="flex flex-wrap items-center gap-2">
        <h4 className="mr-auto text-sm font-semibold">Protokoły prób</h4>
        <PrzyciskPomocy panel="protokoly" tytul="Protokoły i przypomnienia" />
      </div>
      <p className="text-xs text-tekst-slaby">
        Wartości i wynik wpisuje osoba wykonująca próbę. Wymagane wartości wg projektu i normy — nie
        podajemy ich tutaj.
      </p>
      {protokoly.length > 0 && (
        <ul className="flex flex-col gap-2 text-sm" aria-label="Zapisane protokoły">
          {protokoly.map((p) => {
            const r = rodzaje.find((x) => x.id === p.kind);
            const etykieta = `${nazwaRodzaju(p.kind)}, ${dataPl(p.on)}`;
            return (
              <li
                key={p.id}
                data-testid="protokol"
                className="flex flex-col gap-1 border-b border-obramowanie pb-2 last:border-b-0"
              >
                <span className="font-medium">
                  {nazwaRodzaju(p.kind)} — {dataPl(p.on)} — wynik:{' '}
                  {p.result === 'pass' ? 'pozytywny' : 'negatywny'}
                </span>
                <span className="text-xs text-tekst-slaby">{opisWartosci(r, p)}</span>
                {p.signedBy !== undefined && (
                  <span className="text-xs">Podpisujący: {p.signedBy}</span>
                )}
                {p.notes !== undefined && <span className="text-xs">Notatka: {p.notes}</span>}
                <div className="flex flex-wrap gap-2">
                  <Przycisk
                    className={DOTYK}
                    rozmiar="xs"
                    aria-label={`Pobierz PDF protokołu: ${etykieta}`}
                    onClick={() => naPdf(p)}
                  >
                    Pobierz PDF protokołu
                  </Przycisk>
                  <Przycisk
                    className={DOTYK}
                    rozmiar="xs"
                    aria-label={`Usuń protokół: ${etykieta}`}
                    onClick={() => usun(p)}
                  >
                    Usuń protokół
                  </Przycisk>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {pytanie !== null && (
        <Potwierdzenie
          tytul="PDF protokołu zawiera dane osobowe"
          opis={ostrzezeniePdfProtokolu(pytanie) ?? ''}
          pozycje={[
            ...(pytanie.signedBy === undefined ? [] : [`Podpisujący: ${pytanie.signedBy}`]),
            ...(pytanie.notes === undefined ? [] : ['Notatka protokołu']),
          ]}
          zatwierdz="Pobierz PDF"
          naZgode={() => {
            const p = pytanie;
            ustawPytanie(null);
            void pobierzPdf(p);
          }}
          naAnuluj={() => ustawPytanie(null)}
        />
      )}
      {rodzaje.length > 0 &&
        (otwarty && rodzaj !== undefined ? (
          <form
            aria-label="Nowy protokół"
            data-testid="formularz-protokolu"
            className="flex flex-col gap-2"
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              zatwierdz();
            }}
          >
            {rodzaje.length > 1 && (
              <div className="flex flex-col gap-1">
                <label htmlFor={`${id}-r`} className={ETYKIETA}>
                  Rodzaj protokołu
                </label>
                <select
                  id={`${id}-r`}
                  value={rodzajId}
                  className={POLE}
                  onChange={(e) => {
                    ustawRodzaj(e.target.value);
                    ustawPola({});
                    ustawBledy({});
                  }}
                >
                  {rodzaje.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.nazwa}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <p className="text-xs">{rodzaj.opis}</p>
            {rodzaj.doUzupelnienia !== undefined && (
              <p className="text-xs text-tekst-slaby">{rodzaj.doUzupelnienia}</p>
            )}
            <div className="flex flex-col gap-1">
              <label htmlFor={`${id}-on`} className={ETYKIETA}>
                Data próby
              </label>
              <input
                id={`${id}-on`}
                type="date"
                value={on}
                className={POLE}
                aria-invalid={bledy.data !== undefined}
                onChange={(e) => ustawOn(e.target.value)}
              />
              {bledy.data !== undefined && (
                <p role="alert" className="text-xs text-blad">
                  {bledy.data}
                </p>
              )}
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {rodzaj.pola.map((pole) => {
                const idPola = `${id}-p-${pole.id}`;
                const blad = bledy[pole.id];
                return (
                  <div key={pole.id} className="flex flex-col gap-1">
                    <label htmlFor={idPola} className={ETYKIETA}>
                      {pole.nazwa} ({etykietaJednostki(pole)})
                    </label>
                    {pole.rodzaj === 'tak-nie' ? (
                      <select
                        id={idPola}
                        value={pola[pole.id] ?? ''}
                        className={POLE}
                        aria-invalid={blad !== undefined}
                        aria-describedby={blad === undefined ? undefined : `${idPola}-b`}
                        onChange={(e) => ustawPola({ ...pola, [pole.id]: e.target.value })}
                      >
                        <option value="">— bez wpisu —</option>
                        <option value="1">Tak</option>
                        <option value="0">Nie</option>
                      </select>
                    ) : (
                      <input
                        id={idPola}
                        inputMode="numeric"
                        autoComplete="off"
                        value={pola[pole.id] ?? ''}
                        className={POLE}
                        aria-invalid={blad !== undefined}
                        aria-describedby={blad === undefined ? undefined : `${idPola}-b`}
                        onChange={(e) => ustawPola({ ...pola, [pole.id]: e.target.value })}
                      />
                    )}
                    {blad !== undefined && (
                      <p id={`${idPola}-b`} role="alert" className="text-xs text-blad">
                        {blad}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
            {bledy[''] !== undefined && (
              <p role="alert" className="text-xs text-blad">
                {bledy['']}
              </p>
            )}
            <div className="flex flex-col gap-1">
              <label htmlFor={`${id}-w`} className={ETYKIETA}>
                Wynik wpisany przez osobę podpisującą
              </label>
              <select
                id={`${id}-w`}
                value={wynik}
                className={POLE}
                aria-invalid={bledy.wynik !== undefined}
                onChange={(e) => ustawWynik(e.target.value)}
              >
                <option value="">— wybierz —</option>
                {WYNIKI.map(([k, nazwa]) => (
                  <option key={k} value={k}>
                    {nazwa}
                  </option>
                ))}
              </select>
              {bledy.wynik !== undefined && (
                <p role="alert" className="text-xs text-blad">
                  {bledy.wynik}
                </p>
              )}
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor={`${id}-s`} className={ETYKIETA}>
                Podpisujący (imię i nazwisko)
              </label>
              <input
                id={`${id}-s`}
                value={podpis}
                maxLength={MAKS_SIGNEDBY}
                className={POLE}
                onChange={(e) => ustawPodpis(e.target.value)}
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor={`${id}-n`} className={ETYKIETA}>
                Notatka protokołu
              </label>
              <textarea
                id={`${id}-n`}
                rows={2}
                maxLength={MAKS_NOTATKI_PROTOKOLU}
                value={notatka}
                className={POLE}
                onChange={(e) => ustawNotatke(e.target.value)}
              />
            </div>
            <div className="flex flex-wrap gap-2">
              <Przycisk type="submit" className={DOTYK}>
                Zapisz protokół
              </Przycisk>
              <Przycisk type="button" className={DOTYK} onClick={zamknij}>
                Anuluj
              </Przycisk>
            </div>
          </form>
        ) : (
          <div>
            <Przycisk
              className={DOTYK}
              disabled={protokoly.length >= MAKS_PROTOKOLOW}
              onClick={() => {
                ustawRodzaj((r) => (rodzaje.some((x) => x.id === r) ? r : (rodzaje[0]?.id ?? '')));
                ustawOn(dzis);
                ustawOtwarty(true);
              }}
            >
              Dodaj protokół
            </Przycisk>
            {protokoly.length >= MAKS_PROTOKOLOW && (
              <p className="text-xs text-tekst-slaby">
                Najwyżej {MAKS_PROTOKOLOW} protokołów przy punkcie.
              </p>
            )}
          </div>
        ))}
      <p role="status" className="min-h-4 text-xs text-tekst-slaby">
        {info}
        {pdf !== '' && ` ${pdf}`}
      </p>
      {blad && (
        <p role="alert" className="text-xs text-blad">
          {blad}
        </p>
      )}
    </div>
  );
}

function Okresowe({
  punkt,
  listy,
  dzis,
  maOkres,
}: {
  punkt: { id: string };
  listy: readonly ListaEtapu[];
  dzis: string;
  maOkres: boolean;
}) {
  const id = useId();
  const projekt = useProjekt((s) => s.historia.projekt);
  const { blad, info, zapisz } = useZapis(punkt.id);
  const stan = projekt.checks?.state[punkt.id];
  const [miesiace, ustawMiesiace] = useState(String(stan?.repeat?.everyMonths ?? ''));
  const [od, ustawOd] = useState(stan?.repeat?.from ?? dzis);
  const [okresOd, ustawOkresOd] = useState(stan?.period?.from ?? dzis);
  const [okresMies, ustawOkresMies] = useState(String(stan?.period?.months ?? ''));
  const [bPow, ustawBPow] = useState<string | null>(null);
  const [bOkr, ustawBOkr] = useState<string | null>(null);
  const bezDaty =
    stan?.period !== undefined &&
    przypomnieniaOkresowe(
      { checks: { state: { [punkt.id]: { period: stan.period } }, custom: [] } },
      listy.flatMap((l) => l.punkty),
      zestawyOkresow(),
      dzis,
    ).some((p) => p.rodzaj === 'okres-bez-daty');

  const zapiszPow = () => {
    ustawBPow(null);
    if (!CALKOWITA.test(miesiace.trim()) || Number(miesiace) < 1 || Number(miesiace) > 120) {
      ustawBPow('Wpisz liczbę całkowitą miesięcy od 1 do 120.');
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(od)) {
      ustawBPow('Podaj dzień, od którego liczymy powtarzanie.');
      return;
    }
    zapisz({ repeat: { from: od, everyMonths: Number(miesiace) } }, 'Zapisano powtarzanie.');
  };
  const zapiszOkres = () => {
    ustawBOkr(null);
    const t = okresMies.trim();
    if (t !== '' && (!CALKOWITA.test(t) || Number(t) < 1 || Number(t) > 600)) {
      ustawBOkr('Wpisz liczbę całkowitą miesięcy od 1 do 600 albo zostaw puste.');
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(okresOd)) {
      ustawBOkr('Podaj dzień początku okresu.');
      return;
    }
    zapisz(
      { period: { from: okresOd, ...(t === '' ? {} : { months: Number(t) }) } },
      'Zapisano okres.',
    );
  };

  return (
    <div
      role="group"
      aria-label="Przypomnienia punktu"
      data-testid="okresowe"
      className="rounded-pole border border-obramowanie p-2"
    >
      {/* Zwinięte, dopóki punkt nie ma okresu w danych ani zapisanego powtarzania/okresu. */}
      <details open={maOkres || stan?.repeat !== undefined || stan?.period !== undefined}>
        <summary className="cursor-pointer text-sm font-semibold max-sm:min-h-11">
          Przypominaj okresowo…
        </summary>
        <div className="mt-2 flex flex-col gap-2">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <div className="flex flex-col gap-1">
              <label htmlFor={`${id}-m`} className={ETYKIETA}>
                Powtarzaj co … miesięcy
              </label>
              <input
                id={`${id}-m`}
                inputMode="numeric"
                value={miesiace}
                className={POLE}
                aria-invalid={bPow !== null}
                onChange={(e) => ustawMiesiace(e.target.value)}
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor={`${id}-od`} className={ETYKIETA}>
                Powtarzaj od dnia
              </label>
              <input
                id={`${id}-od`}
                type="date"
                value={od}
                className={POLE}
                onChange={(e) => ustawOd(e.target.value)}
              />
            </div>
          </div>
          {bPow !== null && (
            <p role="alert" className="text-xs text-blad">
              {bPow}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <Przycisk className={DOTYK} onClick={zapiszPow}>
              Zapisz powtarzanie
            </Przycisk>
            {stan?.repeat !== undefined && (
              <Przycisk
                className={DOTYK}
                onClick={() => {
                  if (zapisz({ repeat: null }, 'Wyłączono powtarzanie.')) ustawMiesiace('');
                }}
              >
                Wyłącz powtarzanie
              </Przycisk>
            )}
          </div>
          {(maOkres || stan?.period !== undefined) && (
            <>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <div className="flex flex-col gap-1">
                  <label htmlFor={`${id}-ood`} className={ETYKIETA}>
                    Okres rękojmi / gwarancji od
                  </label>
                  <input
                    id={`${id}-ood`}
                    type="date"
                    value={okresOd}
                    className={POLE}
                    onChange={(e) => ustawOkresOd(e.target.value)}
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <label htmlFor={`${id}-om`} className={ETYKIETA}>
                    Okres z umowy (miesięcy, puste = z przepisów)
                  </label>
                  <input
                    id={`${id}-om`}
                    inputMode="numeric"
                    value={okresMies}
                    className={POLE}
                    aria-invalid={bOkr !== null}
                    onChange={(e) => ustawOkresMies(e.target.value)}
                  />
                </div>
              </div>
              {okresMies.trim() === '' && (
                <p className="text-xs">
                  <span className="rounded-pole border border-obramowanie px-1">
                    {OPIS_OKRESU_Z_PRZEPISOW}
                  </span>
                  {bezDaty && ' Brak okresu w danych — sprawdź okres w umowie / u prawnika.'}
                </p>
              )}
              {bOkr !== null && (
                <p role="alert" className="text-xs text-blad">
                  {bOkr}
                </p>
              )}
              <div className="flex flex-wrap gap-2">
                <Przycisk className={DOTYK} onClick={zapiszOkres}>
                  Zapisz okres
                </Przycisk>
                {stan?.period !== undefined && (
                  <Przycisk
                    className={DOTYK}
                    onClick={() => {
                      if (zapisz({ period: null }, 'Usunięto okres.')) ustawOkresMies('');
                    }}
                  >
                    Usuń okres
                  </Przycisk>
                )}
              </div>
            </>
          )}
          <p role="status" className="min-h-4 text-xs text-tekst-slaby">
            {info}
          </p>
          {blad && (
            <p role="alert" className="text-xs text-blad">
              {blad}
            </p>
          )}
        </div>
      </details>
    </div>
  );
}
