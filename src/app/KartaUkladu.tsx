import { useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import { DOPISEK_PRZYKLADOWY, type OpisUkladu } from '@/gotowce/katalog';
import type { Projekt } from '@/projekt/schemat';
import { rzutWszystkichDomow } from '@/widok2d/podgladGotowca';
import { Przycisk } from '@/ui/Przycisk';
import type { Wynik } from '@/wspolne/wynik';
import { ukladGotowca } from './daneGotowcow';
import { opisBezDopisku, opisKarty, szczegolyUkladu, wymiaryUkladu } from './gotoweUkladyUi';

/**
 * Karta układu wspólna dla listy „Gotowe układy” i propozycji kreatora (E14-02d, E14-03c): miniatura
 * (doczytywana, gdy karta jest widoczna), nazwa, opis z katalogu, plakietka „przykładowy” z pełnym
 * dopiskiem, rozwijane szczegóły (metraż per kondygnacja orientacyjnie, pokoje, wymiary) i „Ustaw
 * na działce”. Cały plik jest w leniwym kawałku — poza JS startowym.
 */

const DOTYK = 'max-sm:min-h-11';

/** Prawda, gdy element wszedł w obszar widoku (bez IntersectionObserver — od razu). */
function useWidoczny(ref: RefObject<Element | null>): boolean {
  const [widoczny, ustaw] = useState(typeof IntersectionObserver === 'undefined');
  useEffect(() => {
    const el = ref.current;
    if (widoczny || !el) return;
    const obserwator = new IntersectionObserver(
      (wpisy) => {
        if (wpisy.some((w) => w.isIntersecting)) {
          ustaw(true);
          obserwator.disconnect();
        }
      },
      { rootMargin: '200px' },
    );
    obserwator.observe(el);
    return () => obserwator.disconnect();
  }, [ref, widoczny]);
  return widoczny;
}

const punkty = (w: readonly (readonly [number, number])[], gl: number): string =>
  w.map(([x, y]) => `${x},${gl - y}`).join(' ');

/** Miniatura rzutu parteru liczona z modelu (`rzutWszystkichDomow`) — pary bliźniaków: oba domy. */
function Miniatura({ uklad, nazwa }: { uklad: Projekt; nazwa: string }) {
  const rzut = useMemo(() => rzutWszystkichDomow(uklad, null), [uklad]);
  const { szerokoscMm: sz, glebokoscMm: gl } = rzut;
  if (sz <= 0 || gl <= 0) return null;
  const m = Math.round(Math.max(sz, gl) / 20);
  return (
    <svg
      role="img"
      aria-label={`Rzut parteru: ${nazwa}`}
      viewBox={`${-m} ${-m} ${sz + 2 * m} ${gl + 2 * m}`}
      className="h-28 w-full rounded-przycisk bg-powierzchnia-2 @max-[600px]:h-24 @max-[600px]:w-28 @max-[600px]:shrink-0"
      data-testid="miniatura-ukladu"
    >
      {rzut.budynki.map((b, i) => (
        <polygon
          key={i}
          points={punkty(b, gl)}
          className="fill-powierzchnia stroke-tekst-slaby"
          strokeWidth={1.5}
          vectorEffect="non-scaling-stroke"
        />
      ))}
      {rzut.pokoje.map((p) => (
        <polygon
          key={p.klucz}
          points={punkty(p.wielokat, gl)}
          className="fill-akcent-tlo stroke-tekst-slaby"
          strokeWidth={1}
          vectorEffect="non-scaling-stroke"
        />
      ))}
      {rzut.schody.map((s, i) => (
        <polygon
          key={i}
          points={punkty(s, gl)}
          className="fill-obramowanie stroke-tekst-slaby"
          strokeWidth={1}
          vectorEffect="non-scaling-stroke"
        />
      ))}
      {rzut.sciany.map((s, i) => (
        <polyline
          key={i}
          points={punkty(s, gl)}
          fill="none"
          className="stroke-tekst"
          strokeWidth={2}
          vectorEffect="non-scaling-stroke"
        />
      ))}
    </svg>
  );
}

/** Plakietka „przykładowy” z pełnym dopiskiem — też w nagłówku ustawienia. */
export function PlakietkaPrzykladowy() {
  return (
    <p className="text-xs text-tekst-slaby">
      <span className="rounded-przycisk border border-obramowanie-mocne px-1 font-medium">
        przykładowy
      </span>{' '}
      {DOPISEK_PRZYKLADOWY}
    </p>
  );
}

function Szczegoly({ opis, uklad }: { opis: OpisUkladu; uklad: Projekt }) {
  const kondygnacje = useMemo(() => szczegolyUkladu(uklad), [uklad]);
  return (
    <details className="text-xs" data-testid="szczegoly-ukladu">
      <summary className={`cursor-pointer font-medium ${DOTYK} max-sm:flex max-sm:items-center`}>
        Szczegóły: metraż i pokoje
      </summary>
      <p className="mt-1 text-tekst-slaby">Obrys: {wymiaryUkladu(opis)}.</p>
      {kondygnacje.map((k) => (
        <div key={k.nazwa} className="mt-1">
          <p className="font-medium">
            {k.nazwa}: {k.metraz} (orientacyjnie)
          </p>
          <ul className="list-disc pl-5">
            {k.pokoje.map((p, i) => (
              <li key={`${p.nazwa}-${i}`}>
                {p.nazwa}: {p.pole}
              </li>
            ))}
          </ul>
        </div>
      ))}
    </details>
  );
}

export function KartaUkladu({
  opis,
  naWybor,
  naglowek: Naglowek,
  znacznik,
  children,
}: {
  opis: OpisUkladu;
  naWybor: (o: OpisUkladu) => void;
  naglowek: 'h3' | 'h4';
  /** Dodatkowe atrybuty elementu listy (np. `data-propozycja`). */
  znacznik?: Record<string, string>;
  /** Treść między opisem a przyciskiem (np. „dlaczego” w kreatorze). */
  children?: ReactNode;
}) {
  const ref = useRef<HTMLLIElement>(null);
  const widoczna = useWidoczny(ref);
  const [uklad, ustawUklad] = useState<Wynik<Projekt, string> | null>(null);
  useEffect(() => {
    if (!widoczna) return;
    let zywy = true;
    void ukladGotowca(opis.id).then((w) => zywy && ustawUklad(w));
    return () => {
      zywy = false;
    };
  }, [widoczna, opis.id]);
  return (
    <li
      ref={ref}
      data-karta={opis.id}
      {...znacznik}
      className="flex flex-col gap-2 rounded-karta border border-obramowanie bg-powierzchnia p-3 text-sm @max-[600px]:flex-row"
    >
      {uklad?.ok ? (
        <Miniatura uklad={uklad.wartosc} nazwa={opis.nazwa} />
      ) : (
        <p className="flex h-28 items-center justify-center rounded-przycisk bg-powierzchnia-2 px-2 text-center text-xs text-tekst-slaby @max-[600px]:h-24 @max-[600px]:w-28 @max-[600px]:shrink-0">
          {uklad && !uklad.ok ? 'Nie udało się wczytać rzutu' : 'Wczytywanie rzutu…'}
        </p>
      )}
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <Naglowek className="text-sm font-semibold">{opis.nazwa}</Naglowek>
        <p className="text-xs text-tekst-slaby">{opisKarty(opis)}</p>
        <p className="text-xs" data-testid="opis-ukladu">
          {opisBezDopisku(opis)}
        </p>
        <PlakietkaPrzykladowy />
        {uklad?.ok && <Szczegoly opis={opis} uklad={uklad.wartosc} />}
        {children}
        <Przycisk
          wariant="podstawowy"
          className={`mt-auto ${DOTYK}`}
          aria-label={`Ustaw na działce — ${opis.nazwa}`}
          onClick={() => naWybor(opis)}
        >
          Ustaw na działce
        </Przycisk>
      </div>
    </li>
  );
}
