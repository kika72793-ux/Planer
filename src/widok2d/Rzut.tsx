import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from 'react';
import { opisyBokow } from '@/geometria/kierunki';
import type { Punkt } from '@/geometria/odcinki';
import { obwiednia, type Wielokat } from '@/geometria/wielokat';
import type { SetneStopnia } from '@/wspolne/jednostki';
import { dopasuj, przesun, przybliz, swiatNaEkran, type Kamera, type Rozmiar } from './kamera';
import { prostokatWidoku, przytnijOdcinek, przytnijWielokat, czyWProstokacie } from './przycinanie';
import { linieSiatki, podzialka } from './siatka';
import { katyNaroznikow, wymiaryBokow } from './wymiary';

export interface WlasciwosciRzutu {
  granica: Wielokat;
  north: SetneStopnia;
  bokDrogi?: number;
  /** Zmiana tej wartości dopasowuje widok na nowo (np. po wczytaniu innego projektu). */
  kluczDopasowania?: number;
}

const KROK_PRZYBLIZENIA = 1.25;
const KROK_PRZESUNIECIA = 50; // px

/** Ścieżka SVG wielokąta w pikselach ekranu, przycięta do widoku (ostrość przy dużych działkach). */
function sciezka(w: Wielokat, k: Kamera, r: Rozmiar): string {
  const punkty = przytnijWielokat(
    w.map((p) => swiatNaEkran(k, r, p)),
    prostokatWidoku(r),
  );
  if (punkty.length === 0) return '';
  return (
    punkty.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(2)} ${y.toFixed(2)}`).join(' ') +
    ' Z'
  );
}

function Siatka({ kamera, rozmiar }: { kamera: Kamera; rozmiar: Rozmiar }) {
  const s = linieSiatki(kamera, rozmiar);
  const glowna = (v: number) => Math.round(v / s.krok) % s.glowneCo === 0;
  return (
    <g aria-hidden="true">
      {s.pionowe.map((x) => {
        const [ex] = swiatNaEkran(kamera, rozmiar, [x, 0]);
        return (
          <line
            key={`x${x}`}
            x1={ex}
            x2={ex}
            y1={0}
            y2={rozmiar.wysokosc}
            className={glowna(x) ? 'stroke-stone-300' : 'stroke-stone-200'}
            strokeWidth={1}
          />
        );
      })}
      {s.poziome.map((y) => {
        const [, ey] = swiatNaEkran(kamera, rozmiar, [0, y]);
        return (
          <line
            key={`y${y}`}
            x1={0}
            x2={rozmiar.szerokosc}
            y1={ey}
            y2={ey}
            className={glowna(y) ? 'stroke-stone-300' : 'stroke-stone-200'}
            strokeWidth={1}
          />
        );
      })}
    </g>
  );
}

function Wymiary({
  granica,
  kamera,
  rozmiar,
}: {
  granica: Wielokat;
  kamera: Kamera;
  rozmiar: Rozmiar;
}) {
  const halo = 'paint-order-stroke fill-stone-800 stroke-white text-[11px]';
  return (
    <g data-testid="wymiary">
      {wymiaryBokow(granica, kamera, rozmiar).flatMap((w) => {
        const widok = prostokatWidoku(rozmiar);
        const linia = przytnijOdcinek(w.od, w.do, widok);
        if (!linia) return [];
        return [
          <g key={w.indeks} data-testid="wymiar" data-etykieta={w.etykieta}>
            <line
              x1={linia[0][0]}
              y1={linia[0][1]}
              x2={linia[1][0]}
              y2={linia[1][1]}
              className="stroke-stone-500"
              strokeWidth={1}
            />
            {czyWProstokacie(w.od, widok) && (
              <circle cx={w.od[0]} cy={w.od[1]} r={2} className="fill-stone-500" />
            )}
            {czyWProstokacie(w.do, widok) && (
              <circle cx={w.do[0]} cy={w.do[1]} r={2} className="fill-stone-500" />
            )}
            {w.widoczna && czyWProstokacie(w.srodek, widok) && (
              <text
                x={w.srodek[0]}
                y={w.srodek[1]}
                transform={`rotate(${w.obrot} ${w.srodek[0]} ${w.srodek[1]})`}
                textAnchor="middle"
                dominantBaseline="central"
                strokeWidth={3}
                className={halo}
                data-testid="etykieta-wymiaru"
              >
                {w.etykieta}
              </text>
            )}
          </g>,
        ];
      })}
      {katyNaroznikow(granica, kamera, rozmiar)
        .filter((k) => k.widoczna && czyWProstokacie(k.pozycja, prostokatWidoku(rozmiar)))
        .map((k) => (
          <text
            key={k.indeks}
            x={k.pozycja[0]}
            y={k.pozycja[1]}
            textAnchor="middle"
            dominantBaseline="central"
            strokeWidth={3}
            className={`${halo} fill-stone-600 text-[10px]`}
            data-testid="kat"
          >
            {k.etykieta}
          </text>
        ))}
    </g>
  );
}

function StrzalkaPolnocy({ north, x, y }: { north: SetneStopnia; x: number; y: number }) {
  return (
    <g transform={`translate(${x} ${y}) rotate(${north / 100})`} data-testid="polnoc">
      <title>Północ</title>
      <circle r={18} className="fill-white/90 stroke-stone-300" />
      <path d="M0 -14 L6 4 L0 0 L-6 4 Z" className="fill-stone-800" />
      <text y={14} textAnchor="middle" className="fill-stone-700 text-[9px] font-semibold">
        N
      </text>
    </g>
  );
}

function Podzialka({ skala, wysokosc }: { skala: number; wysokosc: number }) {
  const p = podzialka(skala);
  const y = wysokosc - 16;
  return (
    <g transform={`translate(16 ${y})`} data-testid="podzialka" data-mm={p.dlugosc}>
      <rect x={-4} y={-18} width={p.px + 8} height={26} rx={3} className="fill-white/85" />
      <path d={`M0 -4 V0 H${p.px} V-4`} className="fill-none stroke-stone-800" strokeWidth={1.5} />
      <text x={p.px / 2} y={-6} textAnchor="middle" className="fill-stone-800 text-[11px]">
        {p.etykieta}
      </text>
    </g>
  );
}

/**
 * Rzut 2D działki (E1-04): siatka, granica, droga, północ, podziałka. Przesuwanie (mysz,
 * jeden palec, strzałki), przybliżanie (kółko, dwa palce, +/−) i „Dopasuj”. Widok tylko
 * czyta dane — niczego nie zmienia w projekcie.
 */
export function Rzut({ granica, north, bokDrogi, kluczDopasowania = 0 }: WlasciwosciRzutu) {
  const kontener = useRef<HTMLDivElement>(null);
  const [rozmiar, ustawRozmiar] = useState<Rozmiar | null>(null);
  const [kamera, ustawKamere] = useState<Kamera | null>(null);
  const wskazniki = useRef(new Map<number, Punkt>());

  const zakres = useMemo(() => obwiednia(granica), [granica]);

  useEffect(() => {
    const el = kontener.current;
    if (!el) return;
    const obserwator = new ResizeObserver(([wpis]) => {
      if (!wpis) return;
      const { width, height } = wpis.contentRect;
      if (width > 0 && height > 0) ustawRozmiar({ szerokosc: width, wysokosc: height });
    });
    obserwator.observe(el);
    return () => obserwator.disconnect();
  }, []);

  const dopasujWidok = useCallback(() => {
    if (rozmiar) ustawKamere(dopasuj(zakres, rozmiar));
  }, [rozmiar, zakres]);

  // Dopasowanie przy pierwszym pomiarze i po wczytaniu innego projektu — nie przy każdej
  // edycji granicy (obraz skakałby w trakcie pracy).
  const ostatniKlucz = useRef<number | null>(null);
  useEffect(() => {
    if (!rozmiar) return;
    if (ostatniKlucz.current === kluczDopasowania && kamera) return;
    ostatniKlucz.current = kluczDopasowania;
    ustawKamere(dopasuj(zakres, rozmiar));
  }, [rozmiar, kluczDopasowania, zakres, kamera]);

  const przyblizO = useCallback(
    (wspolczynnik: number, wokol?: Punkt) => {
      if (!rozmiar) return;
      const punkt = wokol ?? [rozmiar.szerokosc / 2, rozmiar.wysokosc / 2];
      ustawKamere((k) => (k ? przybliz(k, rozmiar, wspolczynnik, punkt) : k));
    },
    [rozmiar],
  );

  // Kółko myszy: zdarzenie musi być nie-pasywne, żeby nie przewijać strony.
  useEffect(() => {
    const el = kontener.current;
    if (!el) return;
    const naKolko = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      przyblizO(Math.exp(-e.deltaY * 0.0015), [e.clientX - r.left, e.clientY - r.top]);
    };
    el.addEventListener('wheel', naKolko, { passive: false });
    return () => el.removeEventListener('wheel', naKolko);
  }, [przyblizO]);

  const pozycja = (e: PointerEvent): Punkt => {
    const r = e.currentTarget.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };

  const naWcisniecie = (e: PointerEvent<HTMLDivElement>) => {
    if ((e.target as Element).closest('button')) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    wskazniki.current.set(e.pointerId, pozycja(e));
  };

  const naRuch = (e: PointerEvent<HTMLDivElement>) => {
    const mapa = wskazniki.current;
    const poprzedni = mapa.get(e.pointerId);
    if (!poprzedni || !rozmiar) return;
    const teraz = pozycja(e);
    if (mapa.size === 1) {
      ustawKamere((k) => (k ? przesun(k, teraz[0] - poprzedni[0], teraz[1] - poprzedni[1]) : k));
    } else if (mapa.size === 2) {
      // Dwa palce: przybliżenie o stosunek odległości wokół środka gestu + przesunięcie środka.
      const drugi = [...mapa.entries()].find(([id]) => id !== e.pointerId)?.[1];
      if (drugi) {
        const odlPrzed = Math.hypot(poprzedni[0] - drugi[0], poprzedni[1] - drugi[1]);
        const odlPo = Math.hypot(teraz[0] - drugi[0], teraz[1] - drugi[1]);
        const srodekPrzed: Punkt = [(poprzedni[0] + drugi[0]) / 2, (poprzedni[1] + drugi[1]) / 2];
        const srodekPo: Punkt = [(teraz[0] + drugi[0]) / 2, (teraz[1] + drugi[1]) / 2];
        ustawKamere((k) => {
          if (!k || odlPrzed === 0) return k;
          const przesuniety = przesun(
            k,
            srodekPo[0] - srodekPrzed[0],
            srodekPo[1] - srodekPrzed[1],
          );
          return przybliz(przesuniety, rozmiar, odlPo / odlPrzed, srodekPo);
        });
      }
    }
    mapa.set(e.pointerId, teraz);
  };

  const naPuszczenie = (e: PointerEvent<HTMLDivElement>) => {
    wskazniki.current.delete(e.pointerId);
  };

  const naKlawisz = (e: KeyboardEvent<HTMLDivElement>) => {
    const przesuniecia: Record<string, [number, number]> = {
      ArrowLeft: [KROK_PRZESUNIECIA, 0],
      ArrowRight: [-KROK_PRZESUNIECIA, 0],
      ArrowUp: [0, KROK_PRZESUNIECIA],
      ArrowDown: [0, -KROK_PRZESUNIECIA],
    };
    const p = przesuniecia[e.key];
    if (p) ustawKamere((k) => (k ? przesun(k, p[0], p[1]) : k));
    else if (e.key === '+' || e.key === '=') przyblizO(KROK_PRZYBLIZENIA);
    else if (e.key === '-') przyblizO(1 / KROK_PRZYBLIZENIA);
    else if (e.key === '0') dopasujWidok();
    else return;
    e.preventDefault();
  };

  const opisy = useMemo(() => opisyBokow(granica, north, bokDrogi), [granica, north, bokDrogi]);
  const droga = bokDrogi === undefined ? undefined : opisy[bokDrogi];
  const liniaDrogi =
    droga && kamera && rozmiar
      ? przytnijOdcinek(
          swiatNaEkran(kamera, rozmiar, granica[droga.indeks] as Punkt),
          swiatNaEkran(kamera, rozmiar, granica[(droga.indeks + 1) % granica.length] as Punkt),
          prostokatWidoku(rozmiar),
        )
      : null;

  return (
    <div
      ref={kontener}
      role="application"
      aria-label="Rzut działki. Strzałki przesuwają, plus i minus przybliżają, zero dopasowuje widok."
      tabIndex={0}
      data-testid="rzut"
      data-skala={kamera?.skala}
      className="relative h-full w-full touch-none overflow-hidden bg-white outline-none select-none focus-visible:ring-2 focus-visible:ring-green-600"
      onPointerDown={naWcisniecie}
      onPointerMove={naRuch}
      onPointerUp={naPuszczenie}
      onPointerCancel={naPuszczenie}
      onKeyDown={naKlawisz}
    >
      {rozmiar && kamera && (
        <svg
          width={rozmiar.szerokosc}
          height={rozmiar.wysokosc}
          className="absolute inset-0"
          role="img"
          aria-label="Rzut działki"
        >
          <Siatka kamera={kamera} rozmiar={rozmiar} />
          <path
            d={sciezka(granica, kamera, rozmiar)}
            className="fill-green-100/70 stroke-green-800"
            strokeWidth={2}
            strokeLinejoin="round"
            data-testid="dzialka"
          />
          {liniaDrogi && (
            <line
              x1={liniaDrogi[0]?.[0]}
              y1={liniaDrogi[0]?.[1]}
              x2={liniaDrogi[1]?.[0]}
              y2={liniaDrogi[1]?.[1]}
              className="stroke-amber-700"
              strokeWidth={6}
              strokeDasharray="10 6"
              data-testid="droga"
            >
              <title>Droga</title>
            </line>
          )}
          <Wymiary granica={granica} kamera={kamera} rozmiar={rozmiar} />
          <StrzalkaPolnocy north={north} x={rozmiar.szerokosc - 32} y={32} />
          <Podzialka skala={kamera.skala} wysokosc={rozmiar.wysokosc} />
        </svg>
      )}
      <div className="absolute right-2 bottom-2 flex flex-col gap-1">
        {[
          { etykieta: 'Przybliż', znak: '+', akcja: () => przyblizO(KROK_PRZYBLIZENIA) },
          { etykieta: 'Oddal', znak: '−', akcja: () => przyblizO(1 / KROK_PRZYBLIZENIA) },
          { etykieta: 'Dopasuj widok', znak: '⤢', akcja: dopasujWidok },
        ].map(({ etykieta, znak, akcja }) => (
          <button
            key={etykieta}
            type="button"
            aria-label={etykieta}
            title={etykieta}
            onClick={akcja}
            className="h-9 w-9 rounded border border-stone-300 bg-white/95 text-lg leading-none shadow-sm hover:bg-stone-100"
          >
            {znak}
          </button>
        ))}
      </div>
    </div>
  );
}
