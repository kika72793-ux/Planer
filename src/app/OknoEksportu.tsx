import { lazy, Suspense, useId, useMemo, useState } from 'react';
import type { Projekt } from '@/projekt/schemat';
import { Przycisk } from '@/ui/Przycisk';
import { pobierzPlik } from '@/ui/Udostepnij';
import type { WarstwaRzutu } from '@/widok2d/warstwyRzutu';
import ekstUrl from '@fontsource/roboto/files/roboto-latin-ext-400-normal.woff?url';
import lacUrl from '@fontsource/roboto/files/roboto-latin-400-normal.woff?url';
import { dzisiaj } from './dzien';
import { funkcjaWlaczona } from './funkcje';
import { nazwaDoPliku, projektDoNaglowka } from './infoProjektu';
import { Potwierdzenie } from './Potwierdzenie';
import { SekcjaRaportuPostepu } from './RaportPostepuEksport';

/**
 * Dodatkowe eksporty okna „Eksport” (E22-09b, ADR-051 p. 13): DXF (kondygnacje, warstwy rzutu),
 * wpisy dla kierownika budowy (PDF i CSV, zakres dat) i plik projektu. PDF rzutu jest w
 * `EksportPdf.tsx` (ta sama sekcja okna). Moduły DXF, PDF i dane budowy doczytują się dopiero po
 * kliknięciu. Eksport niczego nie zmienia w projekcie.
 */

const DOTYK = 'max-sm:min-h-11 max-sm:min-w-11';
const POLE =
  'rounded-pole border border-obramowanie-mocne bg-powierzchnia px-2 py-1 text-sm max-sm:min-h-11';
const ZapisPliku = lazy(() => import('./OknoRodo').then((m) => ({ default: m.ZapisPliku })));

const OPIS_RODO =
  'Zestawienie zawiera treść notatek z budowy oraz imiona i nazwy osób, które odebrały lub podpisały wpisy — dane osobowe. Zdjęć i historii zmian w nim nie ma. Przed udostępnieniem pliku pamiętaj o RODO.';

const pobierzBajty = async (url: string) => {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Nie udało się pobrać czcionki (${res.status}).`);
  return new Uint8Array(await res.arrayBuffer());
};

interface Stan {
  blad: boolean;
  tekst: string;
}

function Stopka({ stan, id }: { stan: Stan | null; id: string }) {
  return (
    <p
      aria-live="polite"
      role={stan?.blad ? 'alert' : undefined}
      data-testid={id}
      className={`mt-1 text-xs ${stan?.blad ? 'text-blad' : 'text-tekst-slaby'}`}
    >
      {stan?.tekst ?? ''}
    </p>
  );
}

/** Kondygnacje domów: numer od 0 (jak w warstwach DXF) i nazwa z pierwszego domu, który ją ma. */
function kondygnacjeProjektu(projekt: Projekt): { n: number; nazwa: string }[] {
  const nazwy: string[] = [];
  for (const o of projekt.objects) {
    if (o.type !== 'house') continue;
    o.floors.forEach((f, n) => {
      nazwy[n] ??= f.name;
    });
  }
  return nazwy.map((nazwa, n) => ({ n, nazwa }));
}

/** Nazwa pliku DXF jak PDF rzutu: z nazwą z karty „Projekt” `dzialka-<nazwa>.dxf`. */
function nazwaDxf(projekt: Projekt, domyslna: (p: Projekt) => string): string {
  const slug = nazwaDoPliku(projekt.info?.name);
  return domyslna(
    slug === null ? projekt : { ...projekt, site: { ...projekt.site, parcelId: slug } },
  );
}

function SekcjaDxf({
  projekt,
  warstwy,
  kreskowanie,
}: {
  projekt: Projekt;
  warstwy: ReadonlySet<WarstwaRzutu> | null;
  kreskowanie: boolean;
}) {
  const id = useId();
  const kondygnacje = useMemo(() => kondygnacjeProjektu(projekt), [projekt]);
  const [wybrane, ustawWybrane] = useState<ReadonlySet<number> | null>(null);
  const aktywne = wybrane ?? new Set(kondygnacje.map((k) => k.n));
  const [zajety, ustawZajety] = useState(false);
  const [stan, ustawStan] = useState<Stan | null>(null);

  const pobierz = async () => {
    if (zajety) return;
    ustawZajety(true);
    ustawStan({ blad: false, tekst: 'Generowanie DXF…' });
    try {
      const dxf = await import('@/widok2d/dxf');
      const pokazane = warstwy === null ? null : dxf.warstwyDxfZRzutu(warstwy, kreskowanie);
      const maMeble =
        (pokazane === null || pokazane.includes('MEBLE')) &&
        projekt.objects.some((o) => o.type === 'house' && o.floors.some((f) => f.furniture.length));
      const meble = maMeble
        ? await import('@/widok2d/mebleWidoku').then(async (m) => {
            const dane = await m.wczytajDaneMebli();
            return (dom: { id: string }, floorId: string) =>
              m.mebleWidoku(projekt, floorId, dane).filter((w) => w.klucz.domId === dom.id);
          })
        : undefined;
      const bajty = dxf.zbudujDxf(projekt, {
        ...(kondygnacje.length > 1 ? { kondygnacje: [...aktywne].sort((a, b) => a - b) } : {}),
        ...(pokazane === null ? {} : { warstwy: pokazane }),
        ...(meble === undefined ? {} : { meble }),
      });
      const plik = new File([bajty as BlobPart], nazwaDxf(projekt, dxf.nazwaPlikuDxf), {
        type: 'application/dxf',
      });
      pobierzPlik(plik);
      ustawStan({ blad: false, tekst: `Zapisano ${plik.name}. Jednostki: mm.` });
    } catch {
      ustawStan({ blad: true, tekst: 'Nie udało się utworzyć DXF. Spróbuj ponownie.' });
    } finally {
      ustawZajety(false);
    }
  };

  return (
    <section
      aria-label="Eksport DXF"
      data-testid="eksport-dxf"
      className="mt-4 border-t border-obramowanie pt-3"
    >
      <h3 className="mb-1 font-semibold">DXF (CAD)</h3>
      <p className="mb-2 text-xs text-tekst-slaby">
        Plik DXF R12 w milimetrach (działka, budynki, ściany, otwory, wymiary, opisy
        {warstwy === null || warstwy.has('meble') ? ', meble' : ''}), do otwarcia w programach CAD.
      </p>
      <div className="flex flex-wrap items-end gap-3">
        {kondygnacje.length > 1 && (
          <fieldset className="flex flex-col gap-1" aria-labelledby={`${id}-k`}>
            <legend id={`${id}-k`} className="mb-1">
              Kondygnacje w DXF
            </legend>
            {kondygnacje.map((k) => (
              <label key={k.n} className="flex items-center gap-2 max-sm:min-h-11">
                <input
                  type="checkbox"
                  checked={aktywne.has(k.n)}
                  disabled={zajety}
                  onChange={(e) => {
                    const nowe = new Set(aktywne);
                    if (e.target.checked) nowe.add(k.n);
                    else nowe.delete(k.n);
                    ustawWybrane(nowe);
                  }}
                />
                {k.nazwa}
              </label>
            ))}
          </fieldset>
        )}
        <Przycisk
          wariant="podstawowy"
          className={DOTYK}
          disabled={zajety || (kondygnacje.length > 1 && aktywne.size === 0)}
          aria-busy={zajety}
          onClick={() => void pobierz()}
        >
          Pobierz DXF
        </Przycisk>
      </div>
      <Stopka stan={stan} id="stan-dxf" />
    </section>
  );
}

function SekcjaWpisow({ projekt }: { projekt: Projekt }) {
  const id = useId();
  const [od, ustawOd] = useState('');
  const [doDnia, ustawDo] = useState('');
  const [zNazwa, ustawZNazwa] = useState(false);
  const [zajety, ustawZajety] = useState(false);
  const [stan, ustawStan] = useState<Stan | null>(null);
  const [rodo, ustawRodo] = useState<{ rodzaj: 'pdf' | 'csv'; opis: string } | null>(null);

  const zakresPoprawny = od === '' || doDnia === '' || od <= doDnia;

  const przygotuj = async () => {
    const [{ zestawienieWpisow, informacjaODzienniku }, { wczytajProcesBudowy }, daneList, prot] =
      await Promise.all([
        import('@/budowa/wpisyDziennika'),
        import('./daneBudowy'),
        import('./daneList').then((m) => m.wczytajDaneList()),
        import('./daneProtokolow').then(async (m) => ({
          dane: await m.wczytajDaneProtokolow(),
          zestawy: m.zestawyOkresow(),
        })),
      ]);
    const proces = await wczytajProcesBudowy();
    if (!proces.ok) throw new Error('proces');
    const filtr = {
      ...(od === '' ? {} : { od }),
      ...(doDnia === '' ? {} : { do: doDnia }),
    };
    const wpisy = zestawienieWpisow(
      projekt,
      proces.wartosc,
      daneList.ok ? daneList.wartosc.listy : null,
      prot.dane.ok ? prot.dane.wartosc : null,
      filtr,
    );
    const { zestawAplikacji } = await import('./zestawAplikacji');
    const zestaw = zestawAplikacji();
    const informacja = informacjaODzienniku(
      proces.wartosc,
      new Map([[zestaw.id, zestaw], ...prot.zestawy]),
      dzisiaj(),
    );
    return { wpisy, informacja };
  };

  const wykonaj = async (rodzaj: 'pdf' | 'csv', potwierdzone = false) => {
    ustawZajety(true);
    ustawStan({ blad: false, tekst: 'Przygotowanie wpisów…' });
    try {
      const { wpisy, informacja } = await przygotuj();
      // Wpisy niosą treść notatek i podpisujących — przed pobraniem ostrzeżenie RODO (jak „Zapisz plik”).
      if (wpisy.length > 0 && !potwierdzone) {
        ustawRodo({ rodzaj, opis: OPIS_RODO });
        ustawStan(null);
        return;
      }
      const dzis = dzisiaj();
      const nazwaProj = projektDoNaglowka(projekt);
      let plik: File;
      if (rodzaj === 'csv') {
        const { csvWpisow } = await import('@/budowa/wpisyDziennika');
        const slug = nazwaDoPliku(projekt.info?.name) ?? projekt.site.parcelId ?? 'projekt';
        plik = new File([csvWpisow(wpisy)], `wpisy-${zNazwa ? slug : 'projekt'}-${dzis}.csv`, {
          type: 'text/csv;charset=utf-8',
        });
      } else {
        const [{ zbudujPdfWpisow }, lacinska, rozszerzona] = await Promise.all([
          import('@/widok2d/wpisyPdf'),
          pobierzBajty(lacUrl),
          pobierzBajty(ekstUrl),
        ]);
        const { bajty, nazwaPliku } = await zbudujPdfWpisow(
          {
            wpisy,
            nazwaProjektu: nazwaProj,
            adres: projekt.info?.address ?? null,
            zgodaNaDane: zNazwa,
            informacja,
            zakres:
              od !== '' || doDnia !== ''
                ? `${od === '' ? 'początek' : `od ${od}`} ${doDnia === '' ? '' : `do ${doDnia}`}`.trim()
                : null,
            data: dzis,
          },
          { lacinska, rozszerzona },
        );
        plik = new File([bajty as BlobPart], nazwaPliku, { type: 'application/pdf' });
      }
      pobierzPlik(plik);
      ustawStan({ blad: false, tekst: `Zapisano ${plik.name} (wpisów: ${wpisy.length}).` });
    } catch {
      ustawStan({ blad: true, tekst: 'Nie udało się przygotować wpisów. Spróbuj ponownie.' });
    } finally {
      ustawZajety(false);
    }
  };

  const zadaj = (rodzaj: 'pdf' | 'csv') => {
    if (!zajety) void wykonaj(rodzaj);
  };

  return (
    <section
      aria-label="Wpisy dla kierownika budowy"
      data-testid="eksport-wpisow"
      className="mt-4 border-t border-obramowanie pt-3"
    >
      <h3 className="mb-1 font-semibold">Wpisy dla kierownika budowy</h3>
      <p className="mb-2 text-xs text-tekst-slaby">
        Zestawienie pomocnicze (notatnik, odbiory, protokoły) — nie zastępuje dziennika budowy.
      </p>
      <div className="flex flex-wrap items-end gap-3">
        <label htmlFor={`${id}-od`} className="flex flex-col gap-1">
          Od dnia
          <input
            id={`${id}-od`}
            type="date"
            className={POLE}
            value={od}
            onChange={(e) => ustawOd(e.target.value)}
          />
        </label>
        <label htmlFor={`${id}-do`} className="flex flex-col gap-1">
          Do dnia
          <input
            id={`${id}-do`}
            type="date"
            className={POLE}
            value={doDnia}
            onChange={(e) => ustawDo(e.target.value)}
          />
        </label>
        <label className="flex items-center gap-2 max-sm:min-h-11">
          <input type="checkbox" checked={zNazwa} onChange={(e) => ustawZNazwa(e.target.checked)} />
          Dołącz nazwę projektu i adres
        </label>
      </div>
      {!zakresPoprawny && (
        <p role="alert" className="mt-1 text-xs text-blad">
          Data „Od” jest późniejsza niż „Do”.
        </p>
      )}
      <div className="mt-2 flex flex-wrap gap-2">
        <Przycisk
          className={DOTYK}
          disabled={zajety || !zakresPoprawny}
          onClick={() => zadaj('pdf')}
        >
          Pobierz PDF: wpisy
        </Przycisk>
        <Przycisk
          className={DOTYK}
          disabled={zajety || !zakresPoprawny}
          onClick={() => zadaj('csv')}
        >
          Pobierz CSV: wpisy
        </Przycisk>
      </div>
      <Stopka stan={stan} id="stan-wpisow" />
      {rodo !== null && (
        <Potwierdzenie
          tytul="Pobrać plik z danymi osobowymi?"
          opis={rodo.opis}
          pozycje={[]}
          zatwierdz="Pobierz plik"
          naAnuluj={() => ustawRodo(null)}
          naZgode={() => {
            ustawRodo(null);
            void wykonaj(rodo.rodzaj, true);
          }}
        />
      )}
    </section>
  );
}

function SekcjaModelu3D({ naWidok3D }: { naWidok3D: (() => void) | undefined }) {
  return (
    <section
      aria-label="Model 3D (.glb)"
      data-testid="eksport-modelu-3d"
      className="mt-4 border-t border-obramowanie pt-3"
    >
      <h3 className="mb-1 font-semibold">Model 3D (.glb)</h3>
      <p className="mb-2 text-xs text-tekst-slaby">Model 3D pobierzesz w widoku 3D → Zdjęcie.</p>
      {naWidok3D && (
        <Przycisk className={DOTYK} onClick={naWidok3D}>
          Przejdź do widoku 3D
        </Przycisk>
      )}
    </section>
  );
}

function SekcjaPliku({ projekt }: { projekt: Projekt }) {
  const [numer, ustawNumer] = useState(0);
  return (
    <section
      aria-label="Plik projektu"
      data-testid="eksport-pliku"
      className="mt-4 border-t border-obramowanie pt-3"
    >
      <h3 className="mb-1 font-semibold">Plik projektu</h3>
      <p className="mb-2 text-xs text-tekst-slaby">
        Pełny zapis projektu do otwarcia w Planerze (z ostrzeżeniem o danych osobowych, gdy są w
        pliku).
      </p>
      <Przycisk className={DOTYK} onClick={() => ustawNumer((n) => n + 1)}>
        Zapisz plik projektu
      </Przycisk>
      {numer > 0 && (
        <Suspense fallback={null}>
          <ZapisPliku key={numer} projekt={projekt} naKoniec={() => ustawNumer(0)} />
        </Suspense>
      )}
    </section>
  );
}

/**
 * Sekcje okna „Eksport” poza PDF rzutu: DXF (tylko przy włączonym `eksport-cad`), wpisy dla
 * kierownika budowy (`wpisy-kierownika`) i plik projektu. glTF pobiera się w widoku 3D
 * („Zdjęcie” → eksport 3D) — wymaga działającej sceny.
 */
export function DodatkoweEksporty({
  projekt,
  warstwy,
  kreskowanie,
  naWidok3D,
}: {
  projekt: Projekt;
  /** Przejście do widoku 3D (sekcja „Model 3D”). */
  naWidok3D?: () => void;
  /** Warstwy rzutu wybrane w oknie; `null` — „Rysunek dla profesjonalisty” wyłączony. */
  warstwy: ReadonlySet<WarstwaRzutu> | null;
  kreskowanie: boolean;
}) {
  return (
    <>
      {funkcjaWlaczona('eksport-cad') && (
        <SekcjaDxf projekt={projekt} warstwy={warstwy} kreskowanie={kreskowanie} />
      )}
      {funkcjaWlaczona('wpisy-kierownika') && <SekcjaWpisow projekt={projekt} />}
      {funkcjaWlaczona('raport-postepu') && <SekcjaRaportuPostepu projekt={projekt} />}
      <SekcjaModelu3D naWidok3D={naWidok3D} />
      <SekcjaPliku projekt={projekt} />
    </>
  );
}
