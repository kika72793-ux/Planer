import { useMemo } from 'react';
import type { Warstwica } from '@/gis/warstwice';
import { lokalneZPiksela, type PlanMozaiki } from '@/gis/ortofoto';
import { wczytajZrodla, zrodloPoId, type ZrodlaGis } from '@/gis/uslugi';
import { formatujM } from '@/wspolne/jednostki';
import zrodlaDane from '@dane/gis/zrodla.json';
import type { WlasciwosciWarstwyPomiaru } from './WarstwaPomiaru';
import { swiatNaEkran, type Kamera, type Rozmiar } from './kamera';

/**
 * Warstwa geoportalu w rzucie (E11-02b, ADR-045): zdjęcie (mozaika kafli), warstwice i atrybucja.
 * Widok tylko czyta — żadnych operacji. Doczytywana leniwie (poza kawałkiem startowym). Rzut
 * wstawia ją trzy razy, w różnych miejscach stosu: `zdjecie` (pod granicą i obiektami),
 * `warstwice` (nad granicą, pod obiektami), `atrybucja` (na wierzchu, w rogu). Wszystko
 * `pointer-events: none`.
 */

export interface MozaikaWarstwy {
  /** Plan z `planMozaiki` (prostokąt w mm lokalnych, luki). */
  plan: PlanMozaiki;
  /** Złożony obraz mozaiki (adres, np. data URL z płótna); null — jeszcze brak, widać same luki. */
  obraz: string | null;
  /** 0–1. */
  przezroczystosc: number;
}

export interface WarstwiceWarstwy {
  linie: readonly Warstwica[];
}

/** Narzędzie pomiaru (E11-05b) — stan i zwrotki z panelu; geometria (granica, kamera) dochodzi z rzutu. */
export type PomiarWarstwy = Omit<WlasciwosciWarstwyPomiaru, 'granica' | 'kamera' | 'rozmiar'>;

export interface WlasciwosciGeoportalu {
  /** Pomiar na zdjęciu (tylko odczyt, nic nie trafia do projektu); brak — narzędzie wyłączone. */
  pomiar?: PomiarWarstwy | null;
  /** Null / brak — zdjęcie niewidoczne (i bez atrybucji ortofotomapy). */
  mozaika?: MozaikaWarstwy | null;
  /** Null / brak lub pusta lista — warstwice niewidoczne (i bez atrybucji NMT). */
  warstwice?: WarstwiceWarstwy | null;
  /** Data pobrania (RRRR-MM-DD) do tekstu atrybucji. */
  dataPobrania: string;
}

export type CzescWarstwyGeoportalu = 'zdjecie' | 'warstwice' | 'atrybucja';

export interface WlasciwosciWarstwyGeoportalu extends WlasciwosciGeoportalu {
  czesc: CzescWarstwyGeoportalu;
  kamera: Kamera;
  rozmiar: Rozmiar;
  /** Teksty źródeł (domyślnie `dane/gis/zrodla.json`); do testów. */
  zrodla?: ZrodlaGis;
}

export const NAPIS_LUKI = 'Brak zdjęcia';
/** Najmniejszy rozmiar pisma atrybucji (px). */
export const ROZMIAR_ATRYBUCJI_PX = 12;
const OBWODKA = 'paint-order-stroke stroke-rzut-etykieta-obwodka';

const DOMYSLNE: ZrodlaGis = (() => {
  const w = wczytajZrodla(zrodlaDane);
  if (!w.ok) throw new Error(`dane/gis/zrodla.json: ${w.blad.join('; ')}`);
  return w.wartosc;
})();

const ekran = (k: Kamera, r: Rozmiar, p: readonly [number, number]) =>
  swiatNaEkran(k, r, [p[0], p[1]]);

/** Teksty atrybucji widocznych warstw (kolejność: zdjęcie, teren). */
export function tekstyAtrybucji(
  zrodla: ZrodlaGis,
  widoczne: { zdjecie: boolean; teren: boolean },
  dataPobrania: string,
): string[] {
  const wynik: string[] = [];
  for (const [id, jest] of [
    ['orto', widoczne.zdjecie],
    ['nmt', widoczne.teren],
  ] as const) {
    const z = jest ? zrodloPoId(zrodla, id) : undefined;
    if (z) wynik.push(z.atrybucja.replaceAll('{dataPobrania}', dataPobrania));
  }
  return wynik;
}

/** Zawija tekst na wiersze po `maks` znaków (słowa nie są dzielone). */
export function zawin(tekst: string, maks: number): string[] {
  const wiersze: string[] = [];
  let biezacy = '';
  for (const s of tekst.split(' ')) {
    if (biezacy !== '' && biezacy.length + 1 + s.length > maks) {
      wiersze.push(biezacy);
      biezacy = s;
    } else biezacy = biezacy === '' ? s : `${biezacy} ${s}`;
  }
  if (biezacy !== '') wiersze.push(biezacy);
  return wiersze;
}

function Zdjecie({ m, kamera, rozmiar }: { m: MozaikaWarstwy; kamera: Kamera; rozmiar: Rozmiar }) {
  const { plan } = m;
  // macierz obrazu jak `macierzObrazu`: piksele mozaiki → ekran
  const o = ekran(kamera, rozmiar, lokalneZPiksela(plan, [0, 0]));
  const x = ekran(kamera, rozmiar, lokalneZPiksela(plan, [1, 0]));
  const y = ekran(kamera, rozmiar, lokalneZPiksela(plan, [0, 1]));
  const macierz = [x[0] - o[0], x[1] - o[1], y[0] - o[0], y[1] - o[1], o[0], o[1]];
  const luki = plan.kafle.filter((k) => k.luka || m.obraz === null);
  return (
    <g
      data-testid="geoportal-zdjecie"
      pointerEvents="none"
      aria-hidden="true"
      transform={`matrix(${macierz.map((v) => v.toFixed(5)).join(' ')})`}
    >
      {m.obraz !== null && (
        <image
          href={m.obraz}
          width={plan.szerokoscPx}
          height={plan.wysokoscPx}
          opacity={m.przezroczystosc}
          preserveAspectRatio="none"
          data-testid="geoportal-mozaika"
          data-x-mm={plan.prostokat.xMm}
          data-y-mm={plan.prostokat.yMm}
          data-szerokosc-mm={plan.prostokat.szerokoscMm}
          data-wysokosc-mm={plan.prostokat.wysokoscMm}
        />
      )}
      {luki.map((k) => (
        <g key={`${k.kafel.wiersz}/${k.kafel.kolumna}`} data-testid="geoportal-luka">
          <rect
            x={k.xPx}
            y={k.yPx}
            width={plan.kafelPx[0]}
            height={plan.kafelPx[1]}
            className="fill-powierzchnia-2 stroke-obramowanie"
            vectorEffect="non-scaling-stroke"
            opacity={0.85}
          />
        </g>
      ))}
    </g>
  );
}

/** Napisy luk liczone na ekranie (bez skalowania pisma przez macierz mozaiki). */
function NapisyLuk({
  m,
  kamera,
  rozmiar,
}: {
  m: MozaikaWarstwy;
  kamera: Kamera;
  rozmiar: Rozmiar;
}) {
  const { plan } = m;
  const luki = plan.kafle.filter((k) => k.luka || m.obraz === null);
  return (
    <g pointerEvents="none">
      {luki.map((k) => {
        const [x, y] = ekran(
          kamera,
          rozmiar,
          lokalneZPiksela(plan, [k.xPx + plan.kafelPx[0] / 2, k.yPx + plan.kafelPx[1] / 2]),
        );
        return (
          <text
            key={`${k.kafel.wiersz}/${k.kafel.kolumna}`}
            x={x}
            y={y}
            textAnchor="middle"
            strokeWidth={3}
            className={`${OBWODKA} fill-rzut-etykieta text-[12px]`}
            data-testid="geoportal-luka-napis"
          >
            {NAPIS_LUKI}
          </text>
        );
      })}
    </g>
  );
}

function Warstwice({
  linie,
  kamera,
  rozmiar,
}: {
  linie: readonly Warstwica[];
  kamera: Kamera;
  rozmiar: Rozmiar;
}) {
  const ksztalty = useMemo(
    () =>
      linie.map((l) => {
        const p = l.punkty.map((pt) => ekran(kamera, rozmiar, pt));
        const d =
          p.map((q, i) => `${i === 0 ? 'M' : 'L'}${q[0].toFixed(2)} ${q[1].toFixed(2)}`).join(' ') +
          (l.zamknieta ? ' Z' : '');
        const srodek = p[Math.floor(p.length / 2)];
        return { l, d, srodek };
      }),
    [linie, kamera, rozmiar],
  );
  return (
    <g data-testid="geoportal-warstwice" pointerEvents="none" aria-hidden="true">
      {ksztalty.map(({ l, d }, i) => (
        <g
          key={i}
          data-testid="warstwica"
          data-poziom-mm={l.poziomMm}
          data-pogrubiona={l.pogrubiona || undefined}
        >
          <path
            d={d}
            fill="none"
            className="stroke-rzut-etykieta-obwodka"
            strokeWidth={l.pogrubiona ? 4 : 3}
            strokeOpacity={0.6}
            strokeLinejoin="round"
          />
          <path
            d={d}
            fill="none"
            className="stroke-rzut-etykieta"
            strokeWidth={l.pogrubiona ? 1.75 : 0.75}
            strokeLinejoin="round"
          />
        </g>
      ))}
      {ksztalty.map(({ l, srodek }, i) =>
        l.pogrubiona && srodek ? (
          <text
            key={i}
            x={srodek[0]}
            y={srodek[1]}
            textAnchor="middle"
            strokeWidth={3}
            className={`${OBWODKA} fill-rzut-etykieta text-[12px]`}
            data-testid="warstwica-etykieta"
          >
            {formatujM(l.poziomMm, 2)}
          </text>
        ) : null,
      )}
    </g>
  );
}

function Atrybucja({ teksty, rozmiar }: { teksty: readonly string[]; rozmiar: Rozmiar }) {
  if (teksty.length === 0) return null;
  const rozmiarPisma = ROZMIAR_ATRYBUCJI_PX;
  const znak = rozmiarPisma * 0.55;
  const margines = 6;
  const maks = Math.max(10, Math.floor((rozmiar.szerokosc - 2 * margines - 8) / znak));
  const wiersze = teksty.flatMap((t) => zawin(t, maks));
  const wiersz = rozmiarPisma + 3;
  const wysokosc = wiersze.length * wiersz + 6;
  const szerokosc = Math.min(
    rozmiar.szerokosc - 2 * margines,
    Math.max(...wiersze.map((w) => w.length)) * znak + 8,
  );
  const y0 = rozmiar.wysokosc - margines - wysokosc;
  return (
    <g data-testid="geoportal-atrybucja" pointerEvents="none">
      <rect
        x={margines}
        y={y0}
        width={szerokosc}
        height={wysokosc}
        rx={3}
        className="fill-powierzchnia stroke-obramowanie"
      />
      {wiersze.map((w, i) => (
        <text
          key={i}
          x={margines + 4}
          y={y0 + 3 + (i + 1) * wiersz - 3}
          fontSize={rozmiarPisma}
          className="fill-tekst"
          data-testid="geoportal-atrybucja-wiersz"
        >
          {w}
        </text>
      ))}
    </g>
  );
}

export default function WarstwaGeoportalu({
  czesc,
  mozaika,
  warstwice,
  dataPobrania,
  kamera,
  rozmiar,
  zrodla = DOMYSLNE,
}: WlasciwosciWarstwyGeoportalu) {
  if (czesc === 'zdjecie') {
    if (!mozaika) return null;
    return (
      <>
        <Zdjecie m={mozaika} kamera={kamera} rozmiar={rozmiar} />
        <NapisyLuk m={mozaika} kamera={kamera} rozmiar={rozmiar} />
      </>
    );
  }
  if (czesc === 'warstwice') {
    if (!warstwice || warstwice.linie.length === 0) return null;
    return <Warstwice linie={warstwice.linie} kamera={kamera} rozmiar={rozmiar} />;
  }
  const teksty = tekstyAtrybucji(
    zrodla,
    { zdjecie: !!mozaika, teren: !!warstwice && warstwice.linie.length > 0 },
    dataPobrania,
  );
  return <Atrybucja teksty={teksty} rozmiar={rozmiar} />;
}
