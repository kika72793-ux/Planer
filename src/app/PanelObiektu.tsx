import { useEffect, useRef } from 'react';
import {
  dlugoscOgrodzenia,
  maPolozenie,
  maWysokosc,
  NAZWA_TYPU,
  powierzchniaZabudowyObiektu,
} from '@/projekt/obiekty';
import type { Obiekt } from '@/projekt/schemat';
import { formatujKat, formatujM, formatujPole } from '@/wspolne/jednostki';

/** Opis wymiarów obiektu (prostokąt / koło / ogrodzenie). */
function wymiary(o: Obiekt): string {
  if (!maPolozenie(o)) return `długość ${formatujM(dlugoscOgrodzenia(o))}`;
  if (o.type === 'well' || (o.type === 'septic' && o.shape === 'circle'))
    return `średnica ${formatujM(o.size[0])}`;
  return `${formatujM(o.size[0])} × ${formatujM(o.size[1])}`;
}

/**
 * Panel zaznaczonego obiektu (E2-04): rodzaj, wymiary, wysokość, obrót, powierzchnia
 * zabudowy. Edycja pozycji i wymiarów — E2-06.
 */
export function PanelObiektu({ obiekt, naOdznacz }: { obiekt: Obiekt; naOdznacz: () => void }) {
  const zabudowa = powierzchniaZabudowyObiektu(obiekt);
  const ref = useRef<HTMLElement>(null);
  // Zaznaczenie (np. z listy niżej w panelu) pokazuje panel obiektu.
  useEffect(() => {
    ref.current?.scrollIntoView?.({ block: 'nearest' });
  }, [obiekt.id]);
  return (
    <section
      ref={ref}
      aria-label="Zaznaczony obiekt"
      className="rounded border border-fuchsia-200 bg-white p-4"
      data-testid="panel-obiektu"
    >
      <div className="mb-2 flex items-center justify-between gap-2">
        <h2 className="font-semibold">
          {NAZWA_TYPU[obiekt.type]}{' '}
          <span className="font-normal text-stone-500">„{obiekt.id}”</span>
        </h2>
        <button
          type="button"
          className="rounded border border-stone-300 px-2 py-1 text-sm hover:bg-stone-100"
          onClick={naOdznacz}
        >
          Odznacz
        </button>
      </div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
        <dt className="text-stone-500">Wymiary</dt>
        <dd data-testid="wymiary-obiektu">{wymiary(obiekt)}</dd>
        {maWysokosc(obiekt) && (
          <>
            <dt className="text-stone-500">Wysokość</dt>
            <dd>{formatujM(obiekt.height)}</dd>
          </>
        )}
        {maPolozenie(obiekt) && (
          <>
            <dt className="text-stone-500">Obrót</dt>
            <dd>{formatujKat(obiekt.rot)}</dd>
          </>
        )}
        <dt className="text-stone-500">Zabudowa</dt>
        <dd>{zabudowa > 0 ? formatujPole(zabudowa) : 'nie wlicza się'}</dd>
      </dl>
    </section>
  );
}

/** Lista obiektów — zaznaczanie z klawiatury i czytnika ekranu (alternatywa dla kliknięcia). */
export function ListaObiektow({
  obiekty,
  zaznaczony,
  naZaznacz,
}: {
  obiekty: readonly Obiekt[];
  zaznaczony: string | null;
  naZaznacz: (id: string) => void;
}) {
  if (obiekty.length === 0) return null;
  return (
    <section aria-label="Obiekty" className="rounded border border-stone-200 bg-white p-4">
      <h2 className="mb-2 font-semibold">Obiekty na działce</h2>
      <ul className="flex flex-wrap gap-1.5">
        {obiekty.map((o) => (
          <li key={o.id}>
            <button
              type="button"
              aria-pressed={o.id === zaznaczony}
              className="rounded border border-stone-300 px-2 py-1 text-sm hover:bg-stone-100 aria-pressed:border-fuchsia-600 aria-pressed:bg-fuchsia-50"
              onClick={() => naZaznacz(o.id)}
            >
              {NAZWA_TYPU[o.type]} „{o.id}”
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
