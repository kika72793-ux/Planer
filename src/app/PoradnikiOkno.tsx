import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as KlawiszReact,
} from 'react';
import type { KrokProcesu, Proces } from '@/budowa/proces';
import { useProjekt } from './kontekst';
import { Przycisk } from '@/ui/Przycisk';
import { useOknoModalne } from '@/ui/useOknoModalne';
import type { IndeksPoradnikow, Poradnik } from '@/wiedza/poradnik';
import type { Slownik } from '@/wiedza/slownik';
import { hasloPojecia } from '@/wiedza/slownik';
import { szukaj, zbudujIndeksSzukania } from '@/wiedza/szukaj';
import type { Wynik } from '@/wspolne/wynik';
import { wczytajProcesBudowy } from './daneBudowy';
import {
  daneWariantowPoradnikow,
  indeksPoradnikow,
  slownikPoradnikow,
  trescPoradnika,
} from './danePoradnikow';
import { PrzepisyPoradnika, WariantyPoradnika } from './PoradnikiPrzepisy';
import { DOTYK, WidokHasla, WidokPoradnika, Zastrzezenie } from './PoradnikiTresc';

/**
 * Okno „Poradniki i słownik” (E19-01f, ADR-044): zakładki Poradniki / Słownik, wyszukiwanie po
 * indeksie i słowniku (offline, bez zapisu zapytań), widok poradnika i hasła. Poradniki niczego nie
 * zmieniają w projekcie — okno tylko czyta (`useProjekt`) i nie wysyła operacji.
 */

type Widok =
  { rodzaj: 'lista' } | { rodzaj: 'poradnik'; slug: string } | { rodzaj: 'haslo'; id: string };
type Zakladka = 'poradniki' | 'slownik';
const ZAKLADKI: readonly [Zakladka, string][] = [
  ['poradniki', 'Poradniki'],
  ['slownik', 'Słownik'],
];
const LIMIT_WYNIKOW = 20;

function useWynik<T>(wczytaj: () => Promise<Wynik<T, string[]>>, klucz: string) {
  const [stan, ustaw] = useState<{ klucz: string; wynik: Wynik<T, string[]> } | null>(null);
  const [proba, ustawProbe] = useState(0);
  // Najnowsza funkcja wczytania bez restartu efektu (restart tylko po zmianie klucza / ponowieniu).
  const funkcja = useRef(wczytaj);
  useEffect(() => {
    funkcja.current = wczytaj;
  });
  useEffect(() => {
    let zywy = true;
    void funkcja.current().then((wynik) => {
      if (zywy) ustaw({ klucz, wynik });
    });
    return () => {
      zywy = false;
    };
  }, [klucz, proba]);
  return {
    wynik: stan?.klucz === klucz ? stan.wynik : null,
    ponow: () => {
      ustaw(null);
      ustawProbe((p) => p + 1);
    },
  };
}

function BladWczytania({
  opis,
  bledy,
  naPonow,
}: {
  opis: string;
  bledy: string[];
  naPonow: () => void;
}) {
  return (
    <div role="alert" className="rounded-karta border border-blad-obw bg-blad-tlo p-3 text-sm">
      <p>Nie udało się wczytać: {opis}.</p>
      <ul className="list-disc pl-5">
        {bledy.slice(0, 3).map((b) => (
          <li key={b}>{b}</li>
        ))}
      </ul>
      <Przycisk className={`mt-2 ${DOTYK}`} onClick={naPonow}>
        Spróbuj ponownie
      </Przycisk>
    </div>
  );
}

const KLASA_POZYCJI =
  'flex w-full flex-col items-start rounded-pole border border-obramowanie px-3 py-2 text-left text-sm hover:bg-powierzchnia-2 max-sm:min-h-11';

export function PoradnikiOkno({
  poczatkowy,
  naZamknij,
}: {
  /** Od razu: poradnik (slug), hasło słownika (`{ haslo }`) albo lista (`null`). */
  poczatkowy: string | null | { haslo: string } | { poradnik: string };
  naZamknij: () => void;
}) {
  const idTytulu = useId();
  const idPola = useId();
  const okno = useRef<HTMLDivElement>(null);
  const naglowekWidoku = useRef<HTMLHeadingElement>(null);
  const [widok, ustawWidok] = useState<Widok>(
    poczatkowy === null
      ? { rodzaj: 'lista' }
      : typeof poczatkowy === 'string'
        ? { rodzaj: 'poradnik', slug: poczatkowy }
        : 'poradnik' in poczatkowy
          ? { rodzaj: 'poradnik', slug: poczatkowy.poradnik }
          : { rodzaj: 'haslo', id: poczatkowy.haslo },
  );
  const [zakladka, ustawZakladke] = useState<Zakladka>(
    typeof poczatkowy === 'object' && poczatkowy !== null && 'haslo' in poczatkowy
      ? 'slownik'
      : 'poradniki',
  );
  const [zapytanie, ustawZapytanie] = useState('');
  const maKosztorys = useProjekt((s) => s.historia.projekt.costs !== undefined);

  const { naKlawisz, naKlikTla } = useOknoModalne({
    okno,
    naZamknij,
    fokusStartowy: 'okno',
    // Gdy wyzwalacz zniknął z DOM — wracamy do przycisku wejścia.
    zwrocFokus: () => document.querySelector<HTMLElement>('[data-wejscie-poradnikow]'),
    zatrzymajKlawisze: true,
    escGdyFokusWBody: true,
  });

  const indeks = useWynik(indeksPoradnikow, 'indeks');
  const slownik = useWynik(slownikPoradnikow, 'slownik');
  const proces = useWynik(wczytajProcesBudowy as () => Promise<Wynik<Proces, string[]>>, 'proces');
  const slugPoradnika = widok.rodzaj === 'poradnik' ? widok.slug : '';
  const tresc = useWynik(
    () => (slugPoradnika ? trescPoradnika(slugPoradnika) : new Promise<never>(() => undefined)),
    `poradnik:${slugPoradnika}`,
  );

  const ind = indeks.wynik?.ok ? indeks.wynik.wartosc : null;
  const sl = slownik.wynik?.ok ? slownik.wynik.wartosc : null;
  const proc = proces.wynik?.ok ? proces.wynik.wartosc : null;

  const wyszukiwarka = useMemo(() => (ind ? zbudujIndeksSzukania(ind, sl) : null), [ind, sl]);
  const wyniki = useMemo(
    () =>
      wyszukiwarka && zapytanie.trim() ? szukaj(wyszukiwarka, zapytanie, LIMIT_WYNIKOW) : null,
    [wyszukiwarka, zapytanie],
  );

  // Fokus na nagłówku nowego widoku (nie przy otwarciu — wtedy fokus ma okno).
  const pierwszy = useRef(true);
  useEffect(() => {
    if (pierwszy.current) {
      pierwszy.current = false;
      return;
    }
    naglowekWidoku.current?.focus();
  }, [widok]);

  const otworzPoradnik = (slug: string) => {
    ustawZapytanie('');
    ustawWidok({ rodzaj: 'poradnik', slug });
  };
  const otworzHaslo = (id: string) => {
    ustawZapytanie('');
    ustawWidok({ rodzaj: 'haslo', id });
  };
  const naLiscie = () => {
    ustawWidok({ rodzaj: 'lista' });
  };

  const przejdzDoKosztorysu = () => {
    naZamknij();
    // Po zamknięciu okna fokus wraca do wyzwalacza; panel pokazujemy po nim.
    setTimeout(() => {
      const panel = document.querySelector<HTMLElement>('[data-testid="kosztorys"]');
      panel?.scrollIntoView?.({ block: 'start' });
      panel?.querySelector<HTMLElement>('h2')?.focus();
    }, 0);
  };

  const naKlawiszZakladki = (e: KlawiszReact, i: number) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    e.preventDefault();
    const n = (i + (e.key === 'ArrowRight' ? 1 : ZAKLADKI.length - 1)) % ZAKLADKI.length;
    const id: Zakladka = n === 0 ? 'poradniki' : 'slownik';
    ustawZakladke(id);
    ustawWidok({ rodzaj: 'lista' });
    document.getElementById(`${idPola}-zakladka-${id}`)?.focus();
  };

  const tytulWidoku =
    widok.rodzaj === 'poradnik'
      ? (ind?.poradniki.find((p) => p.slug === widok.slug)?.tytul ?? 'Poradnik')
      : widok.rodzaj === 'haslo'
        ? ((sl && hasloPojecia(sl, widok.id)?.termin) ?? 'Hasło')
        : zakladka === 'poradniki'
          ? 'Poradniki według etapów budowy'
          : 'Słownik pojęć';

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
        data-testid="poradniki"
        className="flex h-full w-full max-w-3xl flex-col bg-powierzchnia shadow-wyskakujace outline-none sm:h-auto sm:max-h-full sm:rounded-karta"
        onKeyDown={naKlawisz}
      >
        <div className="flex items-center justify-between gap-2 border-b border-obramowanie p-3 sm:p-4">
          <h2 id={idTytulu} className="font-semibold">
            Poradniki i słownik
          </h2>
          <Przycisk className={DOTYK} onClick={naZamknij}>
            Zamknij
          </Przycisk>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-3 sm:p-4">
          <div className="mb-3">
            <label htmlFor={idPola} className="mb-1 block text-sm font-medium">
              Szukaj w poradnikach i słowniku
            </label>
            <input
              id={idPola}
              type="search"
              role="searchbox"
              autoComplete="off"
              value={zapytanie}
              onChange={(e) => ustawZapytanie(e.target.value)}
              className="w-full rounded-pole border border-obramowanie-mocne bg-powierzchnia px-2 py-1.5 text-sm max-sm:min-h-11"
            />
          </div>

          <div role="tablist" aria-label="Poradniki i słownik" className="mb-3 flex gap-2">
            {ZAKLADKI.map(([id, nazwa], i) => (
              <button
                key={id}
                type="button"
                role="tab"
                id={`${idPola}-zakladka-${id}`}
                aria-selected={zakladka === id}
                aria-controls={`${idPola}-panel`}
                tabIndex={zakladka === id ? 0 : -1}
                onClick={() => {
                  ustawZakladke(id);
                  ustawWidok({ rodzaj: 'lista' });
                }}
                onKeyDown={(e) => naKlawiszZakladki(e, i)}
                className={`rounded-pole border px-3 py-1.5 text-sm ${DOTYK} ${
                  zakladka === id
                    ? 'border-akcent bg-akcent-tlo font-semibold'
                    : 'border-obramowanie'
                }`}
              >
                {nazwa}
              </button>
            ))}
          </div>

          <div
            role="tabpanel"
            id={`${idPola}-panel`}
            aria-labelledby={`${idPola}-zakladka-${zakladka}`}
          >
            {indeks.wynik === null && <p aria-live="polite">Wczytywanie poradników…</p>}
            {indeks.wynik && !indeks.wynik.ok && (
              <BladWczytania
                opis="indeks poradników"
                bledy={indeks.wynik.blad}
                naPonow={indeks.ponow}
              />
            )}

            {ind && wyniki !== null && (
              <section aria-label="Wyniki wyszukiwania">
                {wyniki.length === 0 ? (
                  <p role="status">Nic nie znaleziono.</p>
                ) : (
                  <ul className="flex flex-col gap-1" data-testid="wyniki">
                    {wyniki.map((t) => (
                      <li key={`${t.rodzaj}:${t.id}`}>
                        <button
                          type="button"
                          className={KLASA_POZYCJI}
                          onClick={() =>
                            t.rodzaj === 'poradnik' ? otworzPoradnik(t.id) : otworzHaslo(t.id)
                          }
                        >
                          <span className="font-medium">{t.tytul}</span>
                          <span className="text-xs text-tekst-slaby">
                            {t.rodzaj === 'poradnik' ? 'Poradnik' : 'Hasło słownika'}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            )}

            {ind && wyniki === null && (
              <>
                <h3 ref={naglowekWidoku} tabIndex={-1} className="mb-2 font-semibold outline-none">
                  {tytulWidoku}
                </h3>
                {widok.rodzaj !== 'lista' && (
                  <Przycisk className={`mb-3 ${DOTYK}`} onClick={naLiscie}>
                    {`← Wróć do ${zakladka === 'poradniki' ? 'poradników' : 'słownika'}`}
                  </Przycisk>
                )}
                {widok.rodzaj === 'lista' && zakladka === 'poradniki' && (
                  <ListaPoradnikow indeks={ind} proces={proc} naWybor={otworzPoradnik} />
                )}
                {widok.rodzaj === 'lista' && zakladka === 'slownik' && (
                  <ListaHasel
                    slownik={sl}
                    wczytywanie={slownik.wynik === null}
                    zastrzezenie={ind.zastrzezenie}
                    naWybor={otworzHaslo}
                    blad={slownik.wynik && !slownik.wynik.ok ? slownik.wynik.blad : null}
                    naPonow={slownik.ponow}
                  />
                )}
                {widok.rodzaj === 'poradnik' && (
                  <PoradnikWidok
                    wynik={tresc.wynik}
                    ponow={tresc.ponow}
                    indeks={ind}
                    slownik={sl}
                    proces={proc}
                    maKosztorys={maKosztorys}
                    naHaslo={(id) => {
                      ustawZakladke('slownik');
                      otworzHaslo(id);
                    }}
                    naKosztorys={przejdzDoKosztorysu}
                  />
                )}
                {widok.rodzaj === 'haslo' && (
                  <HasloWidok
                    id={widok.id}
                    slownik={sl}
                    wczytywanie={slownik.wynik === null}
                    indeks={ind}
                    naPoradnik={(slug) => {
                      ustawZakladke('poradniki');
                      otworzPoradnik(slug);
                    }}
                  />
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function ListaPoradnikow({
  indeks,
  proces,
  naWybor,
}: {
  indeks: IndeksPoradnikow;
  proces: Proces | null;
  naWybor: (slug: string) => void;
}) {
  const widoczne = indeks.poradniki.filter((p) => p.status !== 'planowany');
  // Etapy w kolejności procesu; poradniki spoza znanych etapów — na końcu.
  const etapy = new Map<string, string>(proces?.etapy.map((e) => [e.id, e.nazwa]) ?? []);
  const kolejnosc = [...etapy.keys()];
  for (const p of widoczne) if (!etapy.has(p.etap)) etapy.set(p.etap, p.etap);
  const grupy = [...new Set([...kolejnosc, ...widoczne.map((p) => p.etap)])]
    .map((id) => ({
      id,
      nazwa: etapy.get(id) ?? id,
      poradniki: widoczne.filter((p) => p.etap === id),
    }))
    .filter((g) => g.poradniki.length > 0);
  if (widoczne.length === 0) return <p className="text-sm text-tekst-slaby">Brak poradników.</p>;
  return (
    <div className="flex flex-col gap-3">
      {grupy.map((g) => (
        <section key={g.id} aria-label={`Etap: ${g.nazwa}`} data-testid={`poradniki-etap-${g.id}`}>
          <h4 className="mb-1 text-sm font-semibold">{g.nazwa}</h4>
          <ul className="flex flex-col gap-1">
            {g.poradniki.map((p) => (
              <li key={p.slug}>
                <button type="button" className={KLASA_POZYCJI} onClick={() => naWybor(p.slug)}>
                  <span className="font-medium">{p.tytul}</span>
                  {p.krotko && <span className="text-xs text-tekst-slaby">{p.krotko}</span>}
                  {p.status === 'gotowy' ? (
                    <span className="text-xs text-tekst-slaby" data-testid="status-pozycji">
                      sprawdzony przez specjalistę
                    </span>
                  ) : (
                    <span className="text-xs text-ostrzezenie" data-testid="status-pozycji">
                      wersja robocza
                    </span>
                  )}
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function ListaHasel({
  slownik,
  wczytywanie,
  zastrzezenie,
  naWybor,
  blad,
  naPonow,
}: {
  slownik: Slownik | null;
  wczytywanie: boolean;
  zastrzezenie: string | undefined;
  naWybor: (id: string) => void;
  blad: string[] | null;
  naPonow: () => void;
}) {
  const hasla = useMemo(
    () => [...(slownik?.hasla ?? [])].sort((a, b) => a.termin.localeCompare(b.termin, 'pl')),
    [slownik],
  );
  if (wczytywanie) return <p aria-live="polite">Wczytywanie słownika…</p>;
  if (blad) return <BladWczytania opis="słownik" bledy={blad} naPonow={naPonow} />;
  return (
    <>
      <Zastrzezenie tekst={zastrzezenie} />
      <ul className="flex flex-col gap-1" data-testid="lista-hasel">
        {hasla.map((h) => (
          <li key={h.id}>
            <button type="button" className={KLASA_POZYCJI} onClick={() => naWybor(h.id)}>
              <span className="font-medium">
                {h.termin}
                {h.skrot ? ` (${h.skrot})` : ''}
              </span>
              {h.status === 'do-uzupelnienia' && (
                <span className="text-xs text-ostrzezenie">do uzupełnienia</span>
              )}
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}

function krokiPoradnika(poradnik: Poradnik, proces: Proces | null): KrokProcesu[] {
  const etap = proces?.etapy.find((e) => e.id === poradnik.etap);
  if (!etap) return [];
  const wybrane = poradnik.kroki;
  return etap.kroki.filter((k) => k.wycofany !== true && (!wybrane || wybrane.includes(k.id)));
}

function PoradnikWidok({
  wynik,
  ponow,
  indeks,
  slownik,
  proces,
  maKosztorys,
  naHaslo,
  naKosztorys,
}: {
  wynik: Wynik<Poradnik, string[]> | null;
  ponow: () => void;
  indeks: IndeksPoradnikow;
  slownik: Slownik | null;
  proces: Proces | null;
  maKosztorys: boolean;
  naHaslo: (id: string) => void;
  naKosztorys: () => void;
}) {
  if (wynik === null) return <p aria-live="polite">Wczytywanie poradnika…</p>;
  if (!wynik.ok) return <BladWczytania opis="poradnik" bledy={wynik.blad} naPonow={ponow} />;
  const p = wynik.wartosc;
  const hasla = (p.pojecia ?? []).flatMap((id) => {
    const h = slownik ? hasloPojecia(slownik, id) : null;
    return h ? [{ id: h.id, termin: h.termin }] : [];
  });
  return (
    <WidokPoradnika
      poradnik={p}
      zastrzezenie={indeks.zastrzezenie}
      kroki={krokiPoradnika(p, proces)}
      maKosztorys={maKosztorys}
      haslaPojec={hasla}
      naHaslo={naHaslo}
      naKosztorys={naKosztorys}
      przepisy={
        (p.odwolania ?? []).length > 0 ? <PrzepisyPoradnika odwolania={p.odwolania ?? []} /> : null
      }
      warianty={
        (p.sekcje.plusyMinusy.warianty ?? []).length > 0 ? (
          <WariantyLadowane grupy={p.sekcje.plusyMinusy.warianty ?? []} />
        ) : null
      }
    />
  );
}

/** Dane wariantów doczytują się tylko dla poradnika, który wskazuje grupy wariantów. */
function WariantyLadowane({ grupy }: { grupy: readonly string[] }) {
  const w = useWynik(daneWariantowPoradnikow, 'warianty');
  if (w.wynik === null) return <p aria-live="polite">Wczytywanie wariantów…</p>;
  if (!w.wynik.ok)
    return <BladWczytania opis="warianty materiałowe" bledy={w.wynik.blad} naPonow={w.ponow} />;
  return <WariantyPoradnika grupy={grupy} dane={w.wynik.wartosc} />;
}

function HasloWidok({
  id,
  slownik,
  wczytywanie,
  indeks,
  naPoradnik,
}: {
  id: string;
  slownik: Slownik | null;
  wczytywanie: boolean;
  indeks: IndeksPoradnikow;
  naPoradnik: (slug: string) => void;
}) {
  if (wczytywanie) return <p aria-live="polite">Wczytywanie słownika…</p>;
  const haslo = slownik ? hasloPojecia(slownik, id) : null;
  if (!slownik || !haslo) return <p role="alert">Nie znaleziono hasła.</p>;
  const poradniki = (haslo.poradniki ?? []).flatMap((slug) => {
    const w = indeks.poradniki.find((p) => p.slug === slug);
    return w && w.status !== 'planowany' ? [{ slug: w.slug, tytul: w.tytul }] : [];
  });
  return (
    <WidokHasla
      haslo={haslo}
      zrodla={slownik.zrodla}
      zastrzezenie={indeks.zastrzezenie}
      poradniki={poradniki}
      naPoradnik={naPoradnik}
    />
  );
}
