import { useEffect, useId, useRef, useState } from 'react';
import { wysokoscCalkowita } from '@/projekt/dach';
import { opisyBokow } from '@/geometria/kierunki';
import {
  czyOkragly,
  dlugoscOgrodzenia,
  jestBudynkiem,
  maDach,
  maPolozenie,
  maWysokosc,
  NAZWA_TYPU,
  powierzchniaZabudowyObiektu,
  srodekObiektu,
} from '@/projekt/obiekty';
import {
  odlegloscDoPokazania,
  odlegloscOdBoku,
  operacjaOdlegloscOdBoku,
} from '@/projekt/odleglosci';
import type { Dzialka, Obiekt, Operacja } from '@/projekt/schemat';
import { PoleDlugosci } from '@/ui/PoleDlugosci';
import { PoleKata } from '@/ui/PoleKata';
import { formatujM, formatujPole } from '@/wspolne/jednostki';
import type { Wynik } from '@/wspolne/wynik';
import type { RodzajOtworu } from '@/projekt/otwory';
import { czyObrysProstokatny } from '@/projekt/obrys';
import { opisBledu } from './bledy';
import { PanelKsztaltu } from './PanelKsztaltu';
import { PanelOtworow } from './PanelOtworow';
import { fabryka, Leniwie } from './Leniwe';
import { jestDomem, KONDYGNACJE_WLACZONE } from './kondygnacjePanel';
import { MEBLE_WLACZONE } from './mebleUi';
import { funkcjaWlaczona } from './funkcje';
import type { KluczMebla } from '@/widok2d/meble2d';
import { useMagazyn, useProjekt } from './kontekst';
import { parterKondygnacji } from '@/projekt/kondygnacje';
import { maPodzialPomieszczen, type KluczPokoju } from '@/widok2d/pomieszczenia2d';
import type { KluczSchodow } from '@/widok2d/schody2d';
import { Przycisk } from '@/ui/Przycisk';
import { PrzyciskPomocy } from './PrzyciskPomocy';

/**
 * Paleta mebli i panel mebla (E15-02d) — fabryka tu, w kawałku panelu obiektu, a nie w `Leniwe.tsx`:
 * nic nie dokłada do JS startowego.
 */
// Rzadkie sekcje panelu domu — fabryki tu, w kawałku panelu obiektu, a nie w `Leniwe.tsx` (JS startowy).
/** Panel ściany działowej (E8-01) — tylko po zaznaczeniu ściany (budżet JS startowego). */
const panelScianyDzialowej = fabryka(
  'PanelScianyDzialowej',
  () => import('./PanelScianyDzialowej'),
  (m) => m.PanelScianyDzialowej,
);

/** Panel kondygnacji domu (E13-01d) — tylko po zaznaczeniu domu. */
const panelKondygnacji = fabryka(
  'PanelKondygnacji',
  () => import('./PanelKondygnacji'),
  (m) => m.PanelKondygnacji,
);
/** Panel pomieszczeń domu (E13-02c) — ciągnie wykrywanie pokoi (Clipper), więc leniwie. */
const panelPomieszczen = fabryka(
  'PanelPomieszczen',
  () => import('./PanelPomieszczen'),
  (m) => m.PanelPomieszczen,
);
/** Panel schodów domu (E13-03c) — ciągnie geometrię schodów (Clipper), więc leniwie. */
const panelSchodow = fabryka(
  'PanelSchodow',
  () => import('./PanelSchodow'),
  (m) => m.PanelSchodow,
);
const sekcjaProcedury = fabryka(
  'Procedury',
  () => import('./Procedury'),
  (m) => m.SekcjaProcedury,
);

const kartaStylow = fabryka(
  'KartaStylow',
  () => import('./KartaStylow'),
  (m) => m.KartaStylow,
);
const sekcjaMebli = fabryka(
  'SekcjaMebli',
  () => import('./SekcjaMebli'),
  (m) => m.SekcjaMebli,
);

/** Wiata i altana mają słupy, pozostałe budynki — ściany (ADR-022). */
function etykietaWysokosci(typ: Obiekt['type']): string {
  if (typ === 'carport' || typ === 'gazebo') return 'Wysokość słupów';
  if (typ === 'house' || typ === 'garage' || typ === 'outbuilding') return 'Wysokość ścian';
  return 'Wysokość';
}

/**
 * Zmiana średnicy okrągłego obiektu. Drzewo i krzew: `pos` to narożnik, więc samo `resize`
 * przesunęłoby środek korony (pień) o Δd/2 — wysyłamy `batch` [resize, move] zachowujący środek
 * (jedno cofnij). `pos` jest całkowite w mm, więc przy nieparzystej różnicy średnic (i obrocie)
 * środek może się przesunąć o najwyżej 0,5 mm na oś. Studnia: samo `resize` (ADR-014).
 */
function zmianaSrednicy(
  obiekt: Obiekt & { size: [number, number]; pos: [number, number] },
  d: number,
): Operacja {
  const resize = { type: 'resize' as const, id: obiekt.id, size: [d, d] as [number, number] };
  if (obiekt.type !== 'tree' && obiekt.type !== 'shrub') return resize;
  const [cx, cy] = srodekObiektu(obiekt);
  const [nx, ny] = srodekObiektu({ ...obiekt, size: [d, d] });
  const to: [number, number] = [
    Math.round(obiekt.pos[0] + cx - nx),
    Math.round(obiekt.pos[1] + cy - ny),
  ];
  if (to[0] === obiekt.pos[0] && to[1] === obiekt.pos[1]) return resize;
  return { type: 'batch', ops: [resize, { type: 'move', id: obiekt.id, to }] };
}

/**
 * Panel zaznaczonego obiektu (E2-04, E2-06): rodzaj, powierzchnia zabudowy i edycja liczbowa —
 * położenie, wymiary, obrót, wysokość oraz „odległość od granicy [bok] = …”. Każda zmiana to
 * jedna operacja; błąd pokazuje pole, przy którym go wpisano.
 */
export function PanelObiektu({
  obiekt,
  dzialka,
  bok,
  naBok,
  lancuch,
  naLancuch,
  dodawanieOtworu,
  kondygnacja = null,
  naDodawanieOtworu,
  naKondygnacje,
  pokoj = null,
  naPokoj,
  schody = null,
  naSchody,
  mebel = null,
  naMebel,
  naOdznacz,
  naPolozenie,
}: {
  obiekt: Obiekt;
  dzialka: Dzialka;
  /** Bok granicy wybrany w polu odległości (pokazywany też na rzucie). */
  bok: number;
  naBok: (bok: number) => void;
  /** Łańcuch wymiarów na rzucie (E2-07). */
  lancuch: boolean;
  naLancuch: (wlaczony: boolean) => void;
  /** Dodawanie otworu kliknięciem w ścianę na rzucie (E2-08). */
  dodawanieOtworu: RodzajOtworu | null;
  /** Aktywna kondygnacja rzutu 2D (E13-01c) — dla nowych otworów. */
  kondygnacja?: string | null;
  naDodawanieOtworu: (rodzaj: RodzajOtworu | null) => void;
  /** Dodano kondygnację domu (E13-01d) — rzut przełącza się na nią. */
  naKondygnacje?: (id: string) => void;
  /** Zaznaczony pokój rzutu i jego zmiana (E13-02c). */
  pokoj?: KluczPokoju | null;
  naPokoj?: (pokoj: KluczPokoju | null) => void;
  /** Zaznaczony mebel rzutu i jego zmiana (E15-02d). */
  mebel?: KluczMebla | null;
  naMebel?: (mebel: KluczMebla | null) => void;
  /** Zaznaczone schody rzutu i jego zmiana (E13-03c). */
  schody?: KluczSchodow | null;
  naSchody?: (schody: KluczSchodow | null) => void;
  naOdznacz: () => void;
  /** Id obiektu przy fokusie pola „Położenie x/y” (rzut podświetla narożnik) albo `null` (E23-13). */
  naPolozenie?: (id: string | null) => void;
}) {
  const magazyn = useMagazyn();
  const idBoku = useId();
  const idCalkowitej = useId();
  // Zdjęcie panelu (inny obiekt, rysowanie) gasi znacznik narożnika na rzucie.
  useEffect(() => () => naPolozenie?.(null), [naPolozenie]);
  // Nazwa dla użytkownika: rodzaj, a numer tylko gdy takich obiektów jest kilka (nie identyfikator).
  const wszystkieObiekty = useProjekt((st) => st.historia.projekt.objects);
  const tegoRodzaju = wszystkieObiekty.filter((o) => o.type === obiekt.type);
  const numer = tegoRodzaju.findIndex((o) => o.id === obiekt.id) + 1;
  const nazwaObiektu = `${NAZWA_TYPU[obiekt.type]}${tegoRodzaju.length > 1 && numer > 0 ? ` ${numer}` : ''}`;
  const idRodzaju = useId();
  const [blad, ustawBlad] = useState<string | null>(null);
  // Panel pomieszczeń tylko w projekcie z podziałem (ściany działowe albo nadpisania pokoi).
  const podzial = useProjekt((s) => maPodzialPomieszczen(s.historia.projekt));
  const zabudowa = powierzchniaZabudowyObiektu(obiekt);
  const ref = useRef<HTMLElement>(null);
  // Zaznaczenie (np. z listy niżej w panelu) pokazuje panel obiektu.
  useEffect(() => {
    ref.current?.scrollIntoView?.({ block: 'nearest' });
  }, [obiekt.id]);

  /** Wykonuje operację; zwraca powód odrzucenia (pokazywany przy polu) albo null. */
  const wykonaj = (op: Wynik<Operacja | null> | Operacja): string | null => {
    const w = 'ok' in op ? op : { ok: true as const, wartosc: op };
    if (!w.ok) return w.blad;
    if (!w.wartosc) return null;
    const wynik = magazyn.getState().sprobuj(w.wartosc);
    return wynik.ok ? null : opisBledu(wynik.blad);
  };

  const granica = dzialka.boundary;
  const nazwy = opisyBokow(granica, dzialka.north, dzialka.road?.edge);
  const odleglosc = odlegloscOdBoku(obiekt, granica, bok);
  const okragly = czyOkragly(obiekt);

  const meble = MEBLE_WLACZONE && funkcjaWlaczona('meble');
  return (
    <section
      ref={ref}
      aria-label="Zaznaczony obiekt"
      className="rounded-karta border border-zaznaczenie-obw bg-powierzchnia p-4"
      data-testid="panel-obiektu"
      data-obiekt-id={obiekt.id}
    >
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <h2 className="mr-auto font-semibold">
          {nazwaObiektu.charAt(0).toUpperCase() + nazwaObiektu.slice(1)}
        </h2>
        <Przycisk rozmiar="s" onClick={naOdznacz}>
          Odznacz
        </Przycisk>
        <PrzyciskPomocy panel="obiekt" tytul="Zaznaczony obiekt" />
      </div>

      <div className="mb-3 grid grid-cols-1 items-end gap-2 rounded-karta border border-zaznaczenie-obw min-[480px]:grid-cols-[minmax(0,1fr)_8rem] bg-zaznaczenie-tlo/50 p-2">
        <div className="flex min-w-0 flex-col gap-1">
          <label htmlFor={idBoku} className="text-sm text-tekst-slaby">
            Odległość od granicy
          </label>
          <select
            id={idBoku}
            className="min-w-0 rounded-pole border border-obramowanie-mocne bg-powierzchnia px-2 py-1"
            value={bok}
            onChange={(e) => naBok(Number(e.target.value))}
          >
            {nazwy.map((n) => (
              <option key={n.indeks} value={n.indeks}>
                {`${n.nazwa} (bok ${n.indeks + 1}–${((n.indeks + 1) % granica.length) + 1})`}
              </option>
            ))}
          </select>
        </div>
        {odleglosc && (
          <PoleDlugosci
            // Nazwa boku w etykiecie — czytnik ekranu mówi, od czego jest ta odległość.
            etykieta={`Odległość od: ${nazwy[bok]?.nazwa ?? `bok ${bok + 1}`}`}
            etykietaWidoczna={false}
            wartosc={odlegloscDoPokazania(odleglosc.odleglosc)}
            naZatwierdz={(mm) => {
              // Utrwalamy wybrany bok: po przesunięciu „najbliższy” mógłby się zmienić.
              naBok(bok);
              return wykonaj(operacjaOdlegloscOdBoku(obiekt, granica, bok, mm));
            }}
          />
        )}
      </div>

      {maPolozenie(obiekt) && (
        <div className="grid grid-cols-2 gap-2">
          <div
            className="contents"
            onFocus={() => naPolozenie?.(obiekt.id)}
            onBlur={() => naPolozenie?.(null)}
          >
            <PoleDlugosci
              etykieta="Położenie x"
              dalej
              wartosc={obiekt.pos[0]}
              naZatwierdz={(x) => wykonaj({ type: 'move', id: obiekt.id, to: [x, obiekt.pos[1]] })}
            />
            <PoleDlugosci
              etykieta="Położenie y"
              wartosc={obiekt.pos[1]}
              naZatwierdz={(y) => wykonaj({ type: 'move', id: obiekt.id, to: [obiekt.pos[0], y] })}
            />
            <p className="col-span-2 text-xs text-tekst-slaby" data-testid="podpis-polozenia">
              Położenie (x, y) to narożnik {jestBudynkiem(obiekt) ? 'domu' : 'obiektu'} przy obrocie
              0° (południowo-zachodni); przy fokusie pola jest zaznaczony na rzucie.
            </p>
          </div>
          {okragly ? (
            <PoleDlugosci
              etykieta={
                obiekt.type === 'tree' || obiekt.type === 'shrub' ? 'Średnica korony' : 'Średnica'
              }
              wartosc={obiekt.size[0]}
              naZatwierdz={(d) => wykonaj(zmianaSrednicy(obiekt, d))}
            />
          ) : (
            <>
              {/* Budynek z obrysem wielokątnym: wymiary zmienia sekcja „Kształt” (resize jest odrzucany). */}
              {(!jestBudynkiem(obiekt) || czyObrysProstokatny(obiekt)) && (
                <>
                  <PoleDlugosci
                    etykieta="Szerokość"
                    dalej
                    wartosc={obiekt.size[0]}
                    naZatwierdz={(w) =>
                      wykonaj({ type: 'resize', id: obiekt.id, size: [w, obiekt.size[1]] })
                    }
                  />
                  <PoleDlugosci
                    etykieta="Głębokość"
                    wartosc={obiekt.size[1]}
                    naZatwierdz={(d) =>
                      wykonaj({ type: 'resize', id: obiekt.id, size: [obiekt.size[0], d] })
                    }
                  />
                </>
              )}
              <PoleKata
                etykieta="Obrót"
                wartosc={obiekt.rot}
                naZatwierdz={(rot) => wykonaj({ type: 'rotate', id: obiekt.id, rot })}
              />
            </>
          )}
          {maWysokosc(obiekt) && (
            <PoleDlugosci
              etykieta={etykietaWysokosci(obiekt.type)}
              wartosc={obiekt.height}
              naZatwierdz={(height) => wykonaj({ type: 'setHeight', id: obiekt.id, height })}
            />
          )}
          {obiekt.type === 'tree' && (
            <div className="flex min-w-0 flex-col gap-1">
              <label htmlFor={idRodzaju} className="text-sm text-tekst-slaby">
                Rodzaj
              </label>
              <select
                id={idRodzaju}
                className="min-w-0 rounded-pole border border-obramowanie-mocne bg-powierzchnia px-2 py-1"
                value={obiekt.kind}
                aria-invalid={blad ? true : undefined}
                aria-describedby={blad ? `${idRodzaju}-blad` : undefined}
                onChange={(e) =>
                  ustawBlad(
                    wykonaj({
                      type: 'setAttributes',
                      id: obiekt.id,
                      attributes: { kind: e.target.value === 'conifer' ? 'conifer' : 'deciduous' },
                    }),
                  )
                }
              >
                <option value="deciduous">liściaste</option>
                <option value="conifer">iglaste</option>
              </select>
              {blad && (
                <span id={`${idRodzaju}-blad`} role="alert" className="text-sm text-blad">
                  {blad}
                </span>
              )}
            </div>
          )}
          {maWysokosc(obiekt) && maDach(obiekt) && (
            <div className="flex min-w-0 flex-col gap-1">
              <label htmlFor={idCalkowitej} className="text-sm text-tekst-slaby">
                Wysokość całkowita
              </label>
              <input
                id={idCalkowitej}
                readOnly
                aria-describedby={`${idCalkowitej}-opis`}
                className="min-w-0 rounded-pole border border-obramowanie bg-tlo px-2 py-1"
                value={formatujM(wysokoscCalkowita(obiekt))}
              />
              <span id={`${idCalkowitej}-opis`} className="sr-only">
                Szczyt dachu łącznie z pokryciem, liczony od poziomu terenu. Tylko do odczytu.
              </span>
            </div>
          )}
        </div>
      )}

      {obiekt.type === 'partition' && (
        <Leniwie opis="ściana działowa">
          {(proba) => {
            const Panel = panelScianyDzialowej(proba);
            return <Panel key={`sciana-${obiekt.id}`} sciana={obiekt} wykonaj={wykonaj} />;
          }}
        </Leniwie>
      )}

      {jestBudynkiem(obiekt) && (
        <PanelKsztaltu key={`ksztalt-${obiekt.id}`} budynek={obiekt} north={dzialka.north} />
      )}

      {KONDYGNACJE_WLACZONE && jestDomem(obiekt) && (
        <Leniwie opis="kondygnacje">
          {(proba) => {
            const Panel = panelKondygnacji(proba);
            return <Panel key={`kondygnacje-${obiekt.id}`} dom={obiekt} naDodano={naKondygnacje} />;
          }}
        </Leniwie>
      )}

      {KONDYGNACJE_WLACZONE && jestDomem(obiekt) && podzial && naPokoj && (
        <Leniwie opis="pomieszczenia">
          {(proba) => {
            const Panel = panelPomieszczen(proba);
            return (
              <Panel
                key={`pomieszczenia-${obiekt.id}`}
                dom={obiekt}
                floorId={kondygnacja ?? parterKondygnacji(obiekt)?.id ?? ''}
                pokoj={pokoj}
                naPokoj={naPokoj}
              />
            );
          }}
        </Leniwie>
      )}

      {KONDYGNACJE_WLACZONE && jestDomem(obiekt) && obiekt.floors.length > 1 && naSchody && (
        <Leniwie opis="schody">
          {(proba) => {
            const Panel = panelSchodow(proba);
            return (
              <Panel
                key={`schody-${obiekt.id}`}
                dom={obiekt}
                floorId={kondygnacja ?? parterKondygnacji(obiekt)?.id ?? ''}
                wybrane={schody}
                naWybor={naSchody}
                wykonaj={wykonaj}
              />
            );
          }}
        </Leniwie>
      )}

      {meble && jestDomem(obiekt) && (
        <Leniwie opis="styl wnętrza">
          {(proba) => {
            const Karta = kartaStylow(proba);
            return <Karta key={`style-${obiekt.id}`} dom={obiekt} />;
          }}
        </Leniwie>
      )}

      {meble && jestDomem(obiekt) && naMebel && (
        <Leniwie opis="meble">
          {(proba) => {
            const Sekcja = sekcjaMebli(proba);
            return (
              <Sekcja
                key={`meble-${obiekt.id}`}
                dom={obiekt}
                floorId={kondygnacja ?? parterKondygnacji(obiekt)?.id ?? ''}
                pokoj={pokoj}
                mebel={mebel}
                naMebel={naMebel}
              />
            );
          }}
        </Leniwie>
      )}

      {jestBudynkiem(obiekt) && (
        <PanelOtworow
          // Inny budynek — nowy stan komunikatów (bez alertów dotyczących poprzedniego).
          key={obiekt.id}
          budynek={obiekt}
          north={dzialka.north}
          dodawanieKliknieciem={dodawanieOtworu}
          naDodawanieKliknieciem={naDodawanieOtworu}
          kondygnacja={kondygnacja}
        />
      )}

      <label className="mt-3 flex items-center gap-2 text-sm">
        <input type="checkbox" checked={lancuch} onChange={(e) => naLancuch(e.target.checked)} />
        Łańcuch wymiarów wzdłuż osi obiektu
      </label>

      <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
        {!maPolozenie(obiekt) && (
          <>
            <dt className="text-tekst-slaby">Długość</dt>
            <dd data-testid="wymiary-obiektu">{formatujM(dlugoscOgrodzenia(obiekt))}</dd>
          </>
        )}
        {!maPolozenie(obiekt) && maWysokosc(obiekt) && obiekt.type !== 'partition' && (
          <>
            <dt className="text-tekst-slaby">Wysokość</dt>
            <dd>{formatujM(obiekt.height)}</dd>
          </>
        )}
        <dt className="text-tekst-slaby">Zabudowa</dt>
        <dd>{zabudowa > 0 ? formatujPole(zabudowa) : 'nie wlicza się'}</dd>
      </dl>
      <Leniwie opis="procedura">
        {(proba) => {
          const Sekcja = sekcjaProcedury(proba);
          return <Sekcja obiekt={obiekt} />;
        }}
      </Leniwie>
    </section>
  );
}
