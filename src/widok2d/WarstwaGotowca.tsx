import { useEffect, useMemo, useRef } from 'react';
import type { PointerEvent as ZdarzenieWskaznika } from 'react';
import type { Punkt } from '@/geometria/odcinki';
import type { OcenaUstawienia } from '@/gotowce/dopasowanie';
import type { Projekt } from '@/projekt/schemat';
import { ekranNaSwiat, swiatNaEkran, type Kamera, type Rozmiar } from './kamera';
import {
  MIN_CEL_DOTYKU_PX,
  etykietaOceny,
  geometriaDucha,
  obrocOCwierc,
  obrotZUchwytu,
  odleglosciDoBokow,
  polozenieUchwytu,
  przesunieciePodgladu,
  przeksztalcenieStanu,
  type StanPodgladu,
} from './podgladGotowca';
import { miejsceEtykiety } from './etykieta';

/**
 * Warstwa podglądu gotowego układu (E14-02c, ADR-043): „duch” (obrysy, ściany, pokoje i otwory
 * schodów pokazywanej kondygnacji), odległości od boków granicy, czerwony obrys i napis przy
 * kolizji albo wyjściu poza działkę, przeciąganie ducha i uchwyt obrotu (15°, Shift 1°); klawisz R
 * obraca o 90°. Stan (`stan`) należy do widoku — warstwa nie wysyła żadnych operacji; wstawienie
 * to osobny przycisk interfejsu. Doczytywana leniwie (poza kawałkiem startowym).
 */

const OBWODKA = 'paint-order-stroke stroke-rzut-etykieta-obwodka';

const sciezka = (w: readonly Punkt[], k: Kamera, r: Rozmiar, zamknij = true): string =>
  w
    .map((p, i) => {
      const [x, y] = swiatNaEkran(k, r, p);
      return `${i === 0 ? 'M' : 'L'}${x.toFixed(2)} ${y.toFixed(2)}`;
    })
    .join(' ') + (zamknij ? ' Z' : '');

export interface WlasciwosciWarstwyGotowca {
  /** Układ (projekt z pliku gotowca) — nigdy nie jest zmieniany. */
  uklad: Projekt;
  stan: StanPodgladu;
  /** Nowy stan podglądu (przeciąganie, uchwyt, R); nie jest to operacja projektu. */
  naStan: (stan: StanPodgladu) => void;
  /** Ocena ustawienia z `ocenUstawienie` dla bieżącego stanu (null — jeszcze brak). */
  ocena: OcenaUstawienia | null;
  /** Granica działki (do odcinków odległości). */
  granica: readonly Punkt[];
  /** Id pokazywanej kondygnacji; dom bez takiej kondygnacji pokazuje parter. */
  kondygnacja: string | null;
  kamera: Kamera;
  rozmiar: Rozmiar;
}

function punktSwiata(e: ZdarzenieWskaznika, k: Kamera, r: Rozmiar): Punkt {
  const svg = (e.currentTarget as SVGElement).ownerSVGElement;
  const ramka = svg?.getBoundingClientRect();
  return ekranNaSwiat(k, r, [e.clientX - (ramka?.left ?? 0), e.clientY - (ramka?.top ?? 0)]);
}

type Gest =
  { rodzaj: 'przesun'; start: StanPodgladu; p0: Punkt } | { rodzaj: 'obrot'; start: StanPodgladu };

export default function WarstwaGotowca({
  uklad,
  stan,
  naStan,
  ocena,
  granica,
  kondygnacja,
  kamera,
  rozmiar,
}: WlasciwosciWarstwyGotowca) {
  const geometria = useMemo(
    () => geometriaDucha(uklad, przeksztalcenieStanu(stan), kondygnacja),
    [uklad, stan, kondygnacja],
  );
  const etykieta = etykietaOceny(ocena);
  const odleglosci = useMemo(
    () => (ocena ? odleglosciDoBokow(ocena, geometria.budynki, granica) : []),
    [ocena, geometria.budynki, granica],
  );
  const gest = useRef<Gest | null>(null);

  // R = obrót o 90° (poza polami tekstowymi i bez modyfikatorów).
  useEffect(() => {
    const naKlawisz = (e: KeyboardEvent) => {
      if ((e.key !== 'r' && e.key !== 'R') || e.ctrlKey || e.metaKey || e.altKey) return;
      const cel = e.target as HTMLElement | null;
      if (cel && (cel.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(cel.tagName))) return;
      e.preventDefault();
      naStan(obrocOCwierc(stan));
    };
    window.addEventListener('keydown', naKlawisz);
    return () => window.removeEventListener('keydown', naKlawisz);
  }, [stan, naStan]);

  const poczatekPrzesuniecia = (e: ZdarzenieWskaznika) => {
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    gest.current = { rodzaj: 'przesun', start: stan, p0: punktSwiata(e, kamera, rozmiar) };
  };
  const poczatekObrotu = (e: ZdarzenieWskaznika) => {
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    gest.current = { rodzaj: 'obrot', start: stan };
  };
  const ruch = (e: ZdarzenieWskaznika) => {
    const g = gest.current;
    if (!g) return;
    e.stopPropagation();
    const p = punktSwiata(e, kamera, rozmiar);
    if (g.rodzaj === 'przesun') {
      naStan(przesunieciePodgladu(g.start, [p[0] - g.p0[0], p[1] - g.p0[1]], e.shiftKey));
    } else {
      naStan(obrotZUchwytu(stan, geometria.srodek, p, e.shiftKey));
    }
  };
  const koniec = (e: ZdarzenieWskaznika) => {
    if (!gest.current) return;
    e.stopPropagation();
    gest.current = null;
  };

  const uchwyt = polozenieUchwytu(geometria, stan, kamera);
  const [ux, uy] = swiatNaEkran(kamera, rozmiar, uchwyt);
  const [sx, sy] = swiatNaEkran(kamera, rozmiar, geometria.srodek);
  const obrys = etykieta.blad ? 'stroke-blad' : 'stroke-zaznaczenie';
  const pierwszy = geometria.budynki[0];
  const miejsce: Punkt = pierwszy
    ? swiatNaEkran(kamera, rozmiar, miejsceEtykiety(pierwszy, 50).punkt)
    : [sx, sy];

  return (
    <g
      data-testid="gotowiec-duch"
      data-blad={etykieta.blad || undefined}
      data-obrot={stan.obrot}
      data-odbicie={stan.odbicie || undefined}
    >
      <g
        data-testid="gotowiec-korpus"
        onPointerDown={poczatekPrzesuniecia}
        onPointerMove={ruch}
        onPointerUp={koniec}
        onPointerCancel={koniec}
        className="cursor-move touch-none"
      >
        {geometria.budynki.map((b, i) => (
          <path
            key={i}
            d={sciezka(b, kamera, rozmiar)}
            className={`fill-rzut-dom/60 ${obrys}`}
            strokeWidth={2.5}
            strokeLinejoin="round"
            data-testid="gotowiec-budynek"
          />
        ))}
        {geometria.pokoje.map((p) => (
          <path
            key={p.klucz}
            d={sciezka(p.wielokat, kamera, rozmiar)}
            className="fill-none stroke-rzut-dom-obrys"
            strokeWidth={1}
            data-testid="gotowiec-pokoj"
          />
        ))}
        {geometria.sciany.map((s, i) => (
          <path
            key={i}
            d={sciezka(s, kamera, rozmiar, false)}
            className="fill-none stroke-rzut-dom-obrys"
            strokeWidth={3}
            strokeLinecap="round"
            data-testid="gotowiec-sciana"
          />
        ))}
        {geometria.schody.map((s, i) => (
          <path
            key={i}
            d={sciezka(s, kamera, rozmiar)}
            className="fill-none stroke-rzut-schody-obrys"
            strokeWidth={1.5}
            strokeDasharray="6 4"
            data-testid="gotowiec-schody"
          />
        ))}
      </g>
      <g pointerEvents="none">
        {geometria.pokoje.map((p) => {
          const [x, y] = swiatNaEkran(kamera, rozmiar, miejsceEtykiety(p.wielokat, 50).punkt);
          return (
            <text
              key={p.klucz}
              x={x}
              y={y}
              textAnchor="middle"
              strokeWidth={3}
              className={`${OBWODKA} fill-rzut-etykieta text-[11px]`}
              data-testid="gotowiec-nazwa-pokoju"
            >
              {p.nazwa}
            </text>
          );
        })}
        {odleglosci.map((o) => {
          const a = swiatNaEkran(kamera, rozmiar, o.od);
          const b = swiatNaEkran(kamera, rozmiar, o.do);
          return (
            <g
              key={o.bok}
              data-testid="gotowiec-odleglosc"
              data-bok={o.bok}
              data-mm={o.odlegloscMm}
            >
              <line
                x1={a[0]}
                y1={a[1]}
                x2={b[0]}
                y2={b[1]}
                className="stroke-rzut-do-granicy"
                strokeWidth={1.5}
                strokeDasharray="4 3"
              />
              <text
                x={(a[0] + b[0]) / 2}
                y={(a[1] + b[1]) / 2 - 4}
                textAnchor="middle"
                strokeWidth={3}
                className={`${OBWODKA} fill-rzut-do-granicy-tekst text-[12px] font-semibold`}
              >
                {o.tekst}
              </text>
            </g>
          );
        })}
        {etykieta.teksty.map((t, i) => (
          <text
            key={t}
            x={miejsce[0]}
            y={miejsce[1] + 18 * i - 4}
            textAnchor="middle"
            strokeWidth={4}
            className={`${OBWODKA} fill-blad text-[14px] font-bold`}
            data-testid="gotowiec-etykieta-oceny"
          >
            {t}
          </text>
        ))}
      </g>
      <line
        x1={sx}
        y1={sy}
        x2={ux}
        y2={uy}
        className="stroke-zaznaczenie"
        strokeWidth={1.5}
        pointerEvents="none"
      />
      <g
        role="slider"
        aria-label="Obrót układu"
        aria-valuemin={0}
        aria-valuemax={359}
        aria-valuenow={Math.round(stan.obrot / 100)}
        data-testid="gotowiec-uchwyt-obrotu"
        transform={`translate(${ux.toFixed(2)} ${uy.toFixed(2)})`}
        onPointerDown={poczatekObrotu}
        onPointerMove={ruch}
        onPointerUp={koniec}
        onPointerCancel={koniec}
        className="cursor-grab touch-none"
      >
        <circle r={MIN_CEL_DOTYKU_PX / 2} fill="transparent" data-testid="gotowiec-cel-uchwytu" />
        <circle r={9} className="fill-powierzchnia stroke-zaznaczenie" strokeWidth={2} />
        <circle r={3} className="fill-zaznaczenie" />
      </g>
    </g>
  );
}
