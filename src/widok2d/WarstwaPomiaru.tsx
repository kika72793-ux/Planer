import { useEffect, useMemo, useRef, useState } from 'react';
import type { PointerEvent as ZdarzenieWskaznika } from 'react';
import type { Punkt } from '@/geometria/odcinki';
import { formatujM, formatujPole } from '@/wspolne/jednostki';
import { ekranNaSwiat, swiatNaEkran, type Kamera, type Rozmiar } from './kamera';
import {
  PROMIEN_PRZYCIAGANIA_PX,
  cofnijPunkt,
  dodajPunkt,
  opiszPomiar,
  przyciagnij,
  zakonczPomiar,
  type OpisPomiaru,
  type StanPomiaru,
} from './pomiar';

/**
 * Warstwa pomiaru w rzucie (E11-05a, ADR-045): klik dodaje punkt (przyciąganie do wierzchołków
 * granicy — wyłączalne), Backspace cofa punkt, Esc kończy pomiar (drugi Esc — wyjście z narzędzia),
 * jak w narzędziu rysowania. Stan (`stan`) należy do widoku; warstwa nie wysyła operacji projektu.
 * Doczytywana leniwie. Mysz: lewy przycisk; przeciągnięcie > 6 px nie dodaje punktu.
 */

export interface WlasciwosciWarstwyPomiaru {
  stan: StanPomiaru;
  naStan: (stan: StanPomiaru) => void;
  /** Wyjście z narzędzia (drugi Esc). */
  naWyjscie: () => void;
  /** Przyciąganie do wierzchołków granicy (domyślnie włączone). */
  przyciaganie?: boolean;
  /** Wynik (liczby i tekst) przy każdej zmianie — do regionu `aria-live` w interfejsie. */
  naWynik?: (opis: OpisPomiaru) => void;
  /** „Przesuń widok”: warstwa nie przechwytuje wskaźnika (przesuwanie i przybliżanie działają), rysunek zostaje. */
  przesuwanie?: boolean;
  granica: readonly Punkt[];
  kamera: Kamera;
  rozmiar: Rozmiar;
}

const OBWODKA = 'paint-order-stroke stroke-rzut-etykieta-obwodka';
const PROG_PRZECIAGNIECIA_PX = 6;

export default function WarstwaPomiaru({
  stan,
  naStan,
  naWyjscie,
  przyciaganie = true,
  naWynik,
  przesuwanie = false,
  granica,
  kamera,
  rozmiar,
}: WlasciwosciWarstwyPomiaru) {
  const [kursor, ustawKursor] = useState<Punkt | null>(null);
  const start = useRef<Punkt | null>(null);
  const opis = useMemo(() => opiszPomiar(stan, granica), [stan, granica]);

  useEffect(() => {
    naWynik?.(opis);
  }, [opis, naWynik]);

  // Esc / Backspace w fazie przechwytywania — nie dochodzą do skrótów aplikacji (usuwanie obiektu).
  useEffect(() => {
    const naKlawisz = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' && e.key !== 'Backspace') return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const cel = e.target as HTMLElement | null;
      if (cel && (cel.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(cel.tagName))) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.key === 'Backspace') {
        naStan(cofnijPunkt(stan));
        return;
      }
      const w = zakonczPomiar(stan);
      if (w.wyjscie) naWyjscie();
      else naStan(w.stan);
    };
    window.addEventListener('keydown', naKlawisz, true);
    return () => window.removeEventListener('keydown', naKlawisz, true);
  }, [stan, naStan, naWyjscie]);

  const swiat = (e: ZdarzenieWskaznika): Punkt => {
    const ramka = (e.currentTarget as SVGElement).ownerSVGElement?.getBoundingClientRect();
    const p = ekranNaSwiat(kamera, rozmiar, [
      e.clientX - (ramka?.left ?? 0),
      e.clientY - (ramka?.top ?? 0),
    ]);
    return przyciagnij(p, granica, PROMIEN_PRZYCIAGANIA_PX / kamera.skala, przyciaganie);
  };

  const naDol = (e: ZdarzenieWskaznika) => {
    if (e.button !== 0 || !e.isPrimary) return;
    e.stopPropagation();
    start.current = [e.clientX, e.clientY];
  };
  const naGore = (e: ZdarzenieWskaznika) => {
    const s = start.current;
    start.current = null;
    if (!s) return;
    e.stopPropagation();
    if (Math.hypot(e.clientX - s[0], e.clientY - s[1]) > PROG_PRZECIAGNIECIA_PX) return;
    naStan(dodajPunkt(stan, swiat(e)));
  };

  const ekran = (p: Punkt) => swiatNaEkran(kamera, rozmiar, p);
  const punkty = stan.punkty.map(ekran);
  const zamknieta = stan.rodzaj === 'pole' && punkty.length >= 3;
  const poglad = !stan.zakonczony && kursor && punkty.length > 0 ? ekran(kursor) : null;
  const linia = [...punkty, ...(poglad ? [poglad] : [])]
    .map((q, i) => `${i === 0 ? 'M' : 'L'}${q[0].toFixed(2)} ${q[1].toFixed(2)}`)
    .join(' ');
  const odcinki = opis.odcinkiMm.map((mm, i) => {
    const a = punkty[i] as [number, number];
    const b = punkty[(i + 1) % punkty.length] as [number, number];
    return { mm, x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2 };
  });
  const ostatni = punkty[punkty.length - 1];

  return (
    <g
      data-testid="pomiar"
      data-rodzaj={stan.rodzaj}
      data-zakonczony={stan.zakonczony || undefined}
    >
      <rect
        x={0}
        y={0}
        width={rozmiar.szerokosc}
        height={rozmiar.wysokosc}
        fill="transparent"
        pointerEvents={przesuwanie ? 'none' : undefined}
        className="cursor-crosshair"
        data-testid="pomiar-tlo"
        onPointerDown={naDol}
        onPointerUp={naGore}
        onPointerMove={(e) => ustawKursor(swiat(e))}
        onPointerLeave={() => ustawKursor(null)}
      />
      <g pointerEvents="none">
        {zamknieta && stan.zakonczony && (
          <path d={`${linia} Z`} className="fill-rzut-zaznaczenie-tekst/15" stroke="none" />
        )}
        {linia && (
          <>
            <path
              d={zamknieta && stan.zakonczony ? `${linia} Z` : linia}
              fill="none"
              className="stroke-rzut-etykieta-obwodka"
              strokeWidth={4}
              strokeOpacity={0.7}
            />
            <path
              d={zamknieta && stan.zakonczony ? `${linia} Z` : linia}
              fill="none"
              className="stroke-rzut-zaznaczenie-tekst"
              strokeWidth={2}
              strokeDasharray={stan.zakonczony ? undefined : '6 3'}
              data-testid="pomiar-linia"
            />
          </>
        )}
        {punkty.map((q, i) => (
          <circle
            key={i}
            cx={q[0]}
            cy={q[1]}
            r={4}
            className="fill-rzut-etykieta-obwodka stroke-rzut-zaznaczenie-tekst"
            strokeWidth={2}
            data-testid="pomiar-punkt"
          />
        ))}
        {odcinki.map((o, i) => (
          <text
            key={i}
            x={o.x}
            y={o.y - 6}
            textAnchor="middle"
            strokeWidth={3}
            className={`${OBWODKA} fill-rzut-zaznaczenie-tekst text-[12px] font-semibold`}
            data-testid="pomiar-odcinek"
          >
            {formatujM(o.mm, 2)}
          </text>
        ))}
        {ostatni && opis.tekst && (
          <text
            x={ostatni[0] + 10}
            y={ostatni[1] + 18}
            strokeWidth={3}
            className={`${OBWODKA} fill-rzut-zaznaczenie-tekst text-[13px] font-bold`}
            data-testid="pomiar-wynik"
          >
            {opis.poleMm2 !== null ? formatujPole(opis.poleMm2) : formatujM(opis.dlugoscMm ?? 0, 2)}
          </text>
        )}
        {ostatni && opis.komunikat && stan.punkty.length >= 3 && (
          <text
            x={ostatni[0] + 10}
            y={ostatni[1] + 18}
            strokeWidth={3}
            className={`${OBWODKA} fill-blad text-[12px] font-semibold`}
            data-testid="pomiar-komunikat"
          >
            {opis.komunikat}
          </text>
        )}
      </g>
    </g>
  );
}
