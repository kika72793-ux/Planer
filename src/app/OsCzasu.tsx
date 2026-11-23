import { useId, useMemo, useState, type KeyboardEvent } from 'react';
import { dodajDni, numerDnia } from '@/budowa/daty';
import type { Harmonogram, StanKroku } from '@/budowa/harmonogram';
import type { EtapProcesu } from '@/budowa/proces';
import { IKONA_STATUSU, NAZWA_STATUSU } from './budowaUi';
import { Przycisk } from '@/ui/Przycisk';
import { DNI, zLiczba } from '@/wspolne/liczebniki';

/**
 * Oś czasu budowy (E16-02c, ADR-041): uproszczony Gantt w SVG. Wiersz na etap (rozwinięty — na
 * kroki); pasek planu to obrys, faktyczny — wypełnienie, opóźnienie — kreskowanie (nie sam
 * kolor), linia „dziś”. Paski są przyciskami (`aria-label`, Enter/Spacja) i otwierają krok
 * w panelu; dostępnym odpowiednikiem jest lista kroków panelu „Plan budowy”. Bez strzałek
 * zależności — za to odpowiada „Co blokuje”.
 */

export type SkalaOsi = 'dzien' | 'tydzien' | 'miesiac';

/** Szerokość jednego dnia w px na SVG (geometria = daty planu: x i szerokość paska). */
export const PX_NA_DZIEN: Readonly<Record<SkalaOsi, number>> = {
  dzien: 16,
  tydzien: 4,
  miesiac: 1,
};
const NAZWA_SKALI: Readonly<Record<SkalaOsi, string>> = {
  dzien: 'Dzień',
  tydzien: 'Tydzień',
  miesiac: 'Miesiąc',
};
/** Szerokość kolumny etykiet po lewej i wysokości wierszy (px). */
export const SZEROKOSC_ETYKIET = 170;
const WYSOKOSC_NAGLOWKA = 22;
const WYSOKOSC_WIERSZA = 24;
const ODSTEP_KONCA = 24;
const MAKS_ZNAKOW = 24;

const skroc = (t: string) => (t.length > MAKS_ZNAKOW ? `${t.slice(0, MAKS_ZNAKOW - 1)}…` : t);

interface Wiersz {
  klucz: string;
  etykieta: string;
  /** Etap (rozwijany) albo krok (otwiera krok w panelu). */
  rodzaj: 'etap' | 'krok';
  id: string;
  plan: { start: string; koniec: string } | null;
  faktyczny: { start: string; koniec: string } | null;
  opoznienieDni: number;
  status?: StanKroku['status'];
  opisPostepu?: string;
}

function wiersze(
  etapy: readonly EtapProcesu[],
  h: Harmonogram,
  rozwiniete: ReadonlySet<string>,
  dzis: string,
): Wiersz[] {
  const wynik: Wiersz[] = [];
  for (const e of etapy) {
    if (e.wycofany === true) continue;
    const stan = h.etapy.find((x) => x.id === e.id);
    if (!stan || stan.obowiazujace + stan.pominiete === 0) continue;
    const kroki = h.kroki.filter((k) => k.etapId === e.id);
    const opoznienie = Math.max(0, ...kroki.map((k) => k.opoznienieDni));
    wynik.push({
      klucz: `etap-${e.id}`,
      etykieta: e.nazwa,
      rodzaj: 'etap',
      id: e.id,
      plan: stan.plan,
      faktyczny: null,
      opoznienieDni: opoznienie,
      opisPostepu: `${stan.zrobione} z ${stan.obowiazujace}`,
    });
    if (!rozwiniete.has(e.id)) continue;
    for (const k of kroki) {
      const nazwa = e.kroki.find((x) => x.id === k.id)?.nazwa ?? k.id;
      const start = k.start;
      const koniec = k.koniec ?? (k.status === 'doing' ? dzis : null);
      wynik.push({
        klucz: `krok-${k.id}`,
        etykieta: nazwa,
        rodzaj: 'krok',
        id: k.id,
        plan: k.plan,
        faktyczny: start && koniec ? { start, koniec: koniec < start ? start : koniec } : null,
        opoznienieDni: k.opoznienieDni,
        status: k.status,
      });
    }
  }
  return wynik;
}

/** Pierwsze dni miesięcy w zakresie numerów dni (do podziałki). */
function poczatkiMiesiecy(
  od: number,
  doDnia: number,
  dataOd: string,
): { numer: number; opis: string }[] {
  const [r, m] = dataOd.split('-').map(Number) as [number, number];
  const wynik: { numer: number; opis: string }[] = [];
  for (let i = 0; i < 400; i++) {
    const rok = r + Math.floor((m - 1 + i) / 12);
    const mies = ((m - 1 + i) % 12) + 1;
    const opis = `${rok}-${String(mies).padStart(2, '0')}`;
    const numer = numerDnia(`${opis}-01`);
    if (numer === null) continue;
    if (numer > doDnia) break;
    if (numer >= od) wynik.push({ numer, opis });
  }
  return wynik;
}

export function OsCzasu({
  etapy,
  h,
  dzis,
  naKrok,
  lamiePrzerwe,
}: {
  etapy: readonly EtapProcesu[];
  h: Harmonogram;
  dzis: string;
  /** Otwiera krok w panelu „Plan budowy”. */
  naKrok: (krokId: string) => void;
  /** Kroki, których start łamie przerwę technologiczną (E22-01c); brak — bez znaczników. */
  lamiePrzerwe?: ReadonlySet<string>;
}) {
  const [skala, ustawSkale] = useState<SkalaOsi>('tydzien');
  const [rozwiniete, ustawRozwiniete] = useState<ReadonlySet<string>>(new Set());
  const idWzorca = useId();
  const px = PX_NA_DZIEN[skala];
  const lista = useMemo(() => wiersze(etapy, h, rozwiniete, dzis), [etapy, h, rozwiniete, dzis]);

  // Zakres: plany i fakty wszystkich kroków (także zwiniętych etapów) oraz dzień dzisiejszy.
  const zakres = useMemo(() => {
    const dni: number[] = [];
    const dodaj = (d: string | null | undefined) => {
      const n = d ? numerDnia(d) : null;
      if (n !== null) dni.push(n);
    };
    for (const k of h.kroki) {
      dodaj(k.plan?.start);
      dodaj(k.plan?.koniec);
      dodaj(k.start);
      dodaj(k.koniec);
    }
    dodaj(dzis);
    return dni.length > 0 ? { od: Math.min(...dni), doDnia: Math.max(...dni) } : null;
  }, [h, dzis]);

  const przelacz = (id: string) =>
    ustawRozwiniete((s) => {
      const n = new Set(s);
      if (!n.delete(id)) n.add(id);
      return n;
    });

  const maPlan = h.kroki.some((k) => k.plan !== null);
  if (!zakres || !maPlan) {
    return (
      <p className="text-xs text-tekst-slaby" data-testid="os-czasu-pusta">
        Brak dat planu — użyj „Zaplanuj od daty”, żeby zobaczyć oś czasu.
      </p>
    );
  }
  const dataOd = dodajDni('1970-01-01', zakres.od) ?? dzis;
  const x = (n: number) => SZEROKOSC_ETYKIET + (n - zakres.od) * px;
  const xData = (d: string) => x(numerDnia(d) as number);
  const szerokosc = x(zakres.doDnia) + ODSTEP_KONCA;
  const wysokosc = WYSOKOSC_NAGLOWKA + lista.length * WYSOKOSC_WIERSZA + 4;
  const klawisz = (akcja: () => void) => (e: KeyboardEvent) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      akcja();
    }
  };
  const miesiace = poczatkiMiesiecy(zakres.od, zakres.doDnia, dataOd);
  const dzisN = numerDnia(dzis) as number;

  return (
    <div data-testid="os-czasu">
      <div role="group" aria-label="Skala osi czasu" className="mb-2 flex gap-1">
        {(Object.keys(PX_NA_DZIEN) as SkalaOsi[]).map((s) => (
          <Przycisk
            key={s}
            rozmiar="xs"
            className="max-sm:min-h-11 max-sm:min-w-11"
            aria-pressed={skala === s}
            onClick={() => ustawSkale(s)}
          >
            {NAZWA_SKALI[s]}
          </Przycisk>
        ))}
      </div>
      <div
        className="overflow-x-auto"
        tabIndex={0}
        role="region"
        aria-label="Oś czasu budowy — przewijana"
        data-testid="os-czasu-przewijanie"
      >
        <svg
          width={szerokosc}
          height={wysokosc}
          role="group"
          aria-label="Oś czasu budowy: plan (obrys), faktycznie (wypełnienie), opóźnienie (kreskowanie)"
          data-os-start={dataOd}
          data-px-dzien={px}
          data-etykiety-px={SZEROKOSC_ETYKIET}
          className="block"
        >
          <defs>
            <pattern id={`${idWzorca}-kreski`} width="6" height="6" patternUnits="userSpaceOnUse">
              <path d="M-1 7 L7 -1" strokeWidth="1.5" className="stroke-os-opoznienie" />
            </pattern>
          </defs>
          {miesiace.map((m) => (
            <g key={m.opis}>
              <line
                x1={x(m.numer)}
                x2={x(m.numer)}
                y1={WYSOKOSC_NAGLOWKA - 4}
                y2={wysokosc}
                className="stroke-obramowanie"
                strokeWidth="1"
              />
              <text x={x(m.numer) + 3} y={12} className="fill-tekst-slaby text-[10px]">
                {m.opis}
              </text>
            </g>
          ))}
          {lista.map((w, i) => {
            const y = WYSOKOSC_NAGLOWKA + i * WYSOKOSC_WIERSZA;
            const lamie = w.rodzaj === 'krok' && lamiePrzerwe?.has(w.id) === true;
            const opisStatusu = w.status ? `, status: ${NAZWA_STATUSU[w.status]}` : '';
            const opisPlanu = w.plan
              ? `plan od ${w.plan.start} do ${w.plan.koniec}`
              : 'bez dat planu';
            const opis = `${w.rodzaj === 'etap' ? 'Etap' : 'Krok'}: ${w.etykieta}, ${opisPlanu}${opisStatusu}${
              w.opoznienieDni > 0 ? `, opóźnienie ${zLiczba(w.opoznienieDni, DNI)}` : ''
            }${lamie ? ', łamie przerwę technologiczną' : ''}`;
            const akcja = w.rodzaj === 'etap' ? () => przelacz(w.id) : () => naKrok(w.id);
            const otwarty = w.rodzaj === 'etap' ? rozwiniete.has(w.id) : undefined;
            const opoznienieOd = w.plan ? numerDnia(w.plan.koniec) : null;
            return (
              <g
                key={w.klucz}
                role="button"
                tabIndex={0}
                aria-label={opis}
                {...(otwarty === undefined ? {} : { 'aria-expanded': otwarty })}
                data-testid={w.rodzaj === 'etap' ? 'wiersz-etapu' : 'wiersz-kroku'}
                data-id={w.id}
                onClick={akcja}
                onKeyDown={klawisz(akcja)}
                className="cursor-pointer outline-none focus-visible:[&_.tlo-wiersza]:stroke-fokus"
              >
                <rect
                  className="tlo-wiersza fill-transparent stroke-transparent"
                  x={0}
                  y={y}
                  width={szerokosc}
                  height={WYSOKOSC_WIERSZA}
                  strokeWidth="2"
                />
                <text
                  x={w.rodzaj === 'etap' ? 4 : 18}
                  y={y + 16}
                  className={`text-[11px] ${w.rodzaj === 'etap' ? 'fill-tekst font-semibold' : 'fill-tekst-slaby'}`}
                >
                  {w.rodzaj === 'etap'
                    ? `${otwarty ? '▾' : '▸'} ${skroc(w.etykieta)}`
                    : `${lamie ? '⚠ ' : ''}${w.status ? IKONA_STATUSU[w.status] : ''} ${skroc(w.etykieta)}`}
                </text>
                {w.plan && (
                  <rect
                    data-testid="pasek-planu"
                    data-id={w.id}
                    data-od={w.plan.start}
                    data-do={w.plan.koniec}
                    x={xData(w.plan.start)}
                    y={y + 5}
                    width={Math.max(2, xData(w.plan.koniec) - xData(w.plan.start))}
                    height={14}
                    rx={2}
                    className="fill-transparent stroke-os-plan"
                    strokeWidth="1.5"
                  />
                )}
                {w.faktyczny && (
                  <rect
                    data-testid="pasek-faktyczny"
                    data-id={w.id}
                    data-od={w.faktyczny.start}
                    data-do={w.faktyczny.koniec}
                    x={xData(w.faktyczny.start)}
                    y={y + 9}
                    width={Math.max(2, xData(w.faktyczny.koniec) - xData(w.faktyczny.start))}
                    height={6}
                    className="fill-os-faktyczny"
                  />
                )}
                {w.opoznienieDni > 0 && w.plan && opoznienieOd !== null && (
                  <>
                    <rect
                      data-testid="pasek-opoznienia"
                      data-id={w.id}
                      x={x(opoznienieOd)}
                      y={y + 5}
                      width={Math.max(2, w.opoznienieDni * px)}
                      height={14}
                      fill={`url(#${idWzorca}-kreski)`}
                      className="stroke-os-opoznienie"
                      strokeWidth="1"
                    />
                    <text
                      x={x(opoznienieOd) + Math.max(2, w.opoznienieDni * px) + 3}
                      y={y + 16}
                      className="fill-os-opoznienie text-[10px]"
                    >
                      +{w.opoznienieDni} d
                    </text>
                  </>
                )}
              </g>
            );
          })}
          <g data-testid="linia-dzis" data-dzien={dzis}>
            <line
              x1={x(dzisN)}
              x2={x(dzisN)}
              y1={WYSOKOSC_NAGLOWKA - 4}
              y2={wysokosc}
              className="stroke-os-dzis"
              strokeWidth="1.5"
              strokeDasharray="4 3"
            />
            <text
              x={x(dzisN) + 3}
              y={wysokosc - 6}
              className="fill-os-dzis text-[10px] font-semibold"
            >
              dziś
            </text>
          </g>
        </svg>
      </div>
      <p className="mt-1 text-xs text-tekst-slaby">
        Obrys — plan, wypełnienie — faktycznie, kreskowanie — opóźnienie. Kliknij pasek kroku, żeby
        otworzyć go w planie.
      </p>
    </div>
  );
}
