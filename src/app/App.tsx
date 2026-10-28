import { useEffect, useRef, useState, type ButtonHTMLAttributes } from 'react';
import { useStore } from 'zustand';
import type { StoreApi } from 'zustand/vanilla';
import type { Projekt } from '@/projekt/schemat';
import { PoleDlugosci } from '@/ui/PoleDlugosci';
import { Rzut } from '@/widok2d/Rzut';
import { pole } from '@/geometria/wielokat';
import { formatujM, formatujPole } from '@/wspolne/jednostki';
import {
  listaMigawek,
  utworzMigawke,
  wczytajMigawke,
  type OpisMigawki,
  type PowodMigawki,
} from '@/zapis/autozapis';
import { MAKS_ROZMIAR_PLIKU, nazwaPliku, serializuj, wczytajTekst } from '@/zapis/plik';
import type { StatusAutozapisu } from './autozapis';
import { useMagazyn, useProjekt } from './kontekst';
import { PanelDzialki } from './PanelDzialki';
import { PanelRysowania, trybRysowania, type StanRysowania } from './PanelRysowania';

interface Komunikat {
  rodzaj: 'info' | 'blad';
  tresc: string;
  szczegoly?: string[];
}

const OPIS_POWODU: Record<PowodMigawki, string> = {
  reczna: 'zapisana ręcznie',
  okresowa: 'automatyczna',
  'przed-wczytaniem': 'przed otwarciem pliku',
  'przed-przywroceniem': 'przed przywróceniem wersji',
  'przed-migracja': 'sprzed aktualizacji aplikacji',
  'przed-importem': 'przed importem działki',
  'uszkodzony-autozapis': 'uszkodzony autozapis',
  'konflikt-kart': 'z innej karty przeglądarki',
};

const DOPISEK_KOPII = {
  'z-kopia': ' Poprzedni stan jest w historii wersji.',
  'bez-kopii': '',
} as const;

function pobierzPlik(projekt: Projekt) {
  const url = URL.createObjectURL(new Blob([serializuj(projekt)], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = nazwaPliku(projekt);
  a.click();
  URL.revokeObjectURL(url);
}

function czyPoleTekstowe(cel: EventTarget | null): boolean {
  return (
    cel instanceof HTMLElement &&
    (cel.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(cel.tagName))
  );
}

function Przycisk(props: ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      className="rounded border border-stone-300 bg-white px-3 py-1.5 text-sm hover:bg-stone-100 disabled:opacity-40"
      {...props}
    />
  );
}

function StatusZapisu({ status }: { status: StoreApi<StatusAutozapisu> }) {
  const s = useStore(status);
  const tekst = {
    zapisano: 'Zapisano w przeglądarce',
    oczekuje: 'Zapisywanie…',
    blad: `Autozapis nie działa: ${'komunikat' in s ? s.komunikat : ''}`,
    wylaczony: `Autozapis ${'komunikat' in s ? s.komunikat : ''}`,
    konflikt: `Zapisano; ${'komunikat' in s ? s.komunikat : ''}`,
  }[s.stan];
  return (
    <span
      role="status"
      className={
        s.stan === 'blad' || s.stan === 'wylaczony'
          ? 'text-red-700'
          : s.stan === 'konflikt'
            ? 'text-amber-700'
            : 'text-stone-500'
      }
    >
      {tekst}
    </span>
  );
}

function HistoriaWersji({
  naPrzywroc,
  naZamknij,
}: {
  naPrzywroc: (id: string) => void;
  naZamknij: () => void;
}) {
  const [migawki, ustawMigawki] = useState<OpisMigawki[] | string | null>(null);
  useEffect(() => {
    void listaMigawek().then((w) => ustawMigawki(w.ok ? w.wartosc : w.blad));
  }, []);
  return (
    <section
      aria-label="Historia wersji"
      className="rounded border border-stone-200 bg-white p-4 shadow-sm"
    >
      <div className="mb-2 flex items-center justify-between">
        <h2 className="font-semibold">Historia wersji</h2>
        <Przycisk onClick={naZamknij}>Zamknij</Przycisk>
      </div>
      {migawki === null && <p className="text-stone-500">Wczytywanie…</p>}
      {typeof migawki === 'string' && <p className="text-red-700">{migawki}</p>}
      {Array.isArray(migawki) && migawki.length === 0 && (
        <p className="text-stone-500">Brak zapisanych wersji.</p>
      )}
      {Array.isArray(migawki) && migawki.length > 0 && (
        <ul className="divide-y divide-stone-100">
          {migawki.map((m) => (
            <li key={m.id} className="flex items-center justify-between gap-2 py-2">
              <span>
                {new Date(m.zapisano).toLocaleString('pl-PL')} —{' '}
                <span className="text-stone-500">{OPIS_POWODU[m.powod]}</span>
              </span>
              <Przycisk onClick={() => naPrzywroc(m.id)}>Przywróć</Przycisk>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function App({
  komunikatStartowy,
  statusAutozapisu,
}: {
  komunikatStartowy: string | null;
  statusAutozapisu: StoreApi<StatusAutozapisu>;
}) {
  const magazyn = useMagazyn();
  const projekt = useProjekt((s) => s.historia.projekt);
  const moznaCofnac = useProjekt((s) => s.historia.cofnij.length > 0);
  const moznaPonowic = useProjekt((s) => s.historia.ponow.length > 0);
  const ostatniBlad = useProjekt((s) => s.ostatniBlad);
  const numerWczytania = useProjekt((s) => s.numerWczytania);
  const [komunikat, ustawKomunikat] = useState<Komunikat | null>(
    komunikatStartowy ? { rodzaj: 'info', tresc: komunikatStartowy } : null,
  );
  const [historiaOtwarta, ustawHistorieOtwarta] = useState(false);
  const [rysowanie, ustawRysowanie] = useState<StanRysowania | null>(null);
  const wyborPliku = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const naKlawisz = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || czyPoleTekstowe(e.target)) return;
      const klawisz = e.key.toLowerCase();
      if (klawisz === 'z' && !e.shiftKey) magazyn.getState().cofnij();
      else if ((klawisz === 'z' && e.shiftKey) || klawisz === 'y') magazyn.getState().ponow();
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', naKlawisz);
    return () => window.removeEventListener('keydown', naKlawisz);
  }, [magazyn]);

  /**
   * Podmienia projekt, zostawiając kopię obecnego w historii wersji. Gdy kopii nie da się
   * zrobić (np. pamięć przeglądarki niedostępna), pyta o zgodę — bez niej nic nie zmienia.
   */
  const podmien = async (
    nowy: Projekt,
    powod: PowodMigawki,
  ): Promise<'z-kopia' | 'bez-kopii' | 'anulowano'> => {
    const obecny = magazyn.getState().historia.projekt;
    const kopia = await utworzMigawke(obecny, powod);
    if (
      !kopia.ok &&
      !window.confirm(
        `Nie udało się zachować kopii obecnego projektu (${kopia.blad}).\n\n` +
          'Jeśli chcesz go zachować, anuluj i użyj „Zapisz plik”. Kontynuować i zastąpić projekt?',
      )
    ) {
      return 'anulowano';
    }
    magazyn.getState().wczytaj(nowy);
    return kopia.ok ? 'z-kopia' : 'bez-kopii';
  };

  const otworzPlik = async (plik: File) => {
    if (plik.size > MAKS_ROZMIAR_PLIKU) {
      ustawKomunikat({ rodzaj: 'blad', tresc: 'Plik jest za duży, by był projektem działki' });
      return;
    }
    let tekst: string;
    try {
      tekst = await plik.text();
    } catch (e) {
      ustawKomunikat({
        rodzaj: 'blad',
        tresc: `Nie udało się odczytać pliku ${plik.name}`,
        szczegoly: [e instanceof Error ? e.message : String(e)],
      });
      return;
    }
    const wynik = wczytajTekst(tekst);
    if (!wynik.ok) {
      ustawKomunikat({
        rodzaj: 'blad',
        tresc: wynik.blad.komunikat,
        szczegoly: wynik.blad.szczegoly,
      });
      return;
    }
    if (wynik.wartosc.migracje.length > 0) await utworzMigawke(tekst, 'przed-migracja');
    const podmiana = await podmien(wynik.wartosc.projekt, 'przed-wczytaniem');
    if (podmiana === 'anulowano') return;
    ustawKomunikat({
      rodzaj: 'info',
      tresc: `Otwarto plik ${plik.name}.${DOPISEK_KOPII[podmiana]}`,
    });
  };

  const przywroc = async (id: string) => {
    const wynik = await wczytajMigawke(id);
    if (!wynik.ok) {
      ustawKomunikat({ rodzaj: 'blad', tresc: wynik.blad });
      return;
    }
    const podmiana = await podmien(wynik.wartosc.projekt, 'przed-przywroceniem');
    if (podmiana === 'anulowano') return;
    ustawHistorieOtwarta(false);
    ustawKomunikat({ rodzaj: 'info', tresc: `Przywrócono wersję.${DOPISEK_KOPII[podmiana]}` });
  };

  const dom = projekt.objects[0];

  return (
    <div className="flex min-h-full flex-col bg-stone-50 text-stone-900">
      <header className="flex flex-wrap items-center gap-2 border-b border-stone-200 bg-white px-4 py-3">
        <h1 className="mr-auto text-lg font-semibold">Planer Działki</h1>
        <Przycisk
          onClick={() => magazyn.getState().cofnij()}
          disabled={!moznaCofnac}
          title="Ctrl+Z"
        >
          Cofnij
        </Przycisk>
        <Przycisk
          onClick={() => magazyn.getState().ponow()}
          disabled={!moznaPonowic}
          title="Ctrl+Shift+Z"
        >
          Ponów
        </Przycisk>
        <Przycisk onClick={() => wyborPliku.current?.click()}>Otwórz plik</Przycisk>
        <Przycisk onClick={() => pobierzPlik(projekt)}>Zapisz plik</Przycisk>
        <Przycisk onClick={() => ustawHistorieOtwarta((o) => !o)}>Historia wersji</Przycisk>
        <input
          ref={wyborPliku}
          type="file"
          accept=".json,application/json"
          className="hidden"
          data-testid="wybor-pliku"
          onChange={(e) => {
            const plik = e.target.files?.[0];
            e.target.value = '';
            if (plik) void otworzPlik(plik);
          }}
        />
      </header>

      <main className="flex flex-1 flex-col gap-4 p-4">
        {komunikat && (
          <div
            role={komunikat.rodzaj === 'blad' ? 'alert' : 'status'}
            className={`flex items-start justify-between gap-2 rounded border p-3 ${
              komunikat.rodzaj === 'blad'
                ? 'border-red-200 bg-red-50 text-red-900'
                : 'border-sky-200 bg-sky-50 text-sky-900'
            }`}
          >
            <div>
              <p>{komunikat.tresc}</p>
              {komunikat.szczegoly && komunikat.szczegoly.length > 0 && (
                <ul className="mt-1 list-disc pl-5 text-sm">
                  {komunikat.szczegoly.slice(0, 5).map((s) => (
                    <li key={s}>{s}</li>
                  ))}
                </ul>
              )}
            </div>
            <Przycisk onClick={() => ustawKomunikat(null)}>OK</Przycisk>
          </div>
        )}
        {ostatniBlad && (
          <p role="alert" className="rounded border border-red-200 bg-red-50 p-3 text-red-900">
            Nie wykonano zmiany: {ostatniBlad.komunikaty.join('; ')}
          </p>
        )}

        {historiaOtwarta && (
          <HistoriaWersji
            naPrzywroc={(id) => void przywroc(id)}
            naZamknij={() => ustawHistorieOtwarta(false)}
          />
        )}

        <section
          aria-label="Rzut 2D"
          className="h-[55vh] min-h-64 overflow-hidden rounded border border-stone-200"
        >
          <Rzut
            granica={projekt.site.boundary}
            north={projekt.site.north}
            bokDrogi={projekt.site.road?.edge}
            kluczDopasowania={numerWczytania}
            rysowanie={rysowanie ? trybRysowania(rysowanie, ustawRysowanie) : undefined}
          />
        </section>

        {rysowanie ? (
          <PanelRysowania stan={rysowanie} ustaw={ustawRysowanie} />
        ) : (
          <PanelDzialki naRysuj={() => ustawRysowanie({ punkty: [], kursor: null })} />
        )}

        <section aria-label="Projekt" className="rounded border border-stone-200 bg-white p-4">
          <h2 className="mb-2 font-semibold">Projekt</h2>
          <p className="text-sm text-stone-600">
            Działka: {projekt.site.boundary.length} wierzchołków ·{' '}
            <span data-testid="pole-dzialki">pole {formatujPole(pole(projekt.site.boundary))}</span>{' '}
            · obiekty: {projekt.objects.length} · zmian w historii: {projekt.history.length}
          </p>
          {dom && (
            <div className="mt-4 grid max-w-md grid-cols-2 gap-3">
              <PoleDlugosci
                etykieta={`${dom.id}: narożnik x`}
                wartosc={dom.pos[0]}
                naZatwierdz={(x) =>
                  magazyn.getState().wykonaj({ type: 'move', id: dom.id, to: [x, dom.pos[1]] })
                    ? null
                    : 'Zmiana odrzucona'
                }
              />
              <PoleDlugosci
                etykieta={`${dom.id}: narożnik y`}
                wartosc={dom.pos[1]}
                naZatwierdz={(y) =>
                  magazyn.getState().wykonaj({ type: 'move', id: dom.id, to: [dom.pos[0], y] })
                    ? null
                    : 'Zmiana odrzucona'
                }
              />
              <p className="col-span-2 text-sm text-stone-500">
                Wymiary domu: {formatujM(dom.size[0])} × {formatujM(dom.size[1])}
              </p>
            </div>
          )}
        </section>
      </main>

      <footer className="flex flex-wrap justify-between gap-2 border-t border-stone-200 bg-white px-4 py-2 text-xs">
        <StatusZapisu status={statusAutozapisu} />
        <span className="text-stone-500">
          Narzędzie poglądowe — wiążące są projekt, MPZP/WZ i decyzje urzędu.
        </span>
      </footer>
    </div>
  );
}
