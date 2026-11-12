import { z } from 'zod';
import { porazka, sukces, type Wynik } from '@/wspolne/wynik';
import { formatM } from './uklad';
import {
  dataPobrania,
  kluczNmt,
  kluczOrto,
  kluczPlanu,
  type PamiecGis,
  type RodzajDanych,
} from './pamiec';

/**
 * Klient geoportalu (E11-01c, ADR-045): woła wyłącznie nasze proxy `/api/gis` (nigdy hostów
 * `*.gov.pl`). Wszystko wstrzykiwane: `pobierz` (jak `fetch`), pamięć i zegar. Wyniki to `Wynik`
 * z kodami ADR-027 oraz `offline` i `przerwano`; odpowiedź niezgodna z kontraktem to
 * `usluga-niedostepna`. Pamięć: trafienie aktualnego wpisu nie wysyła zapytania; po awarii albo
 * offline — dane z pamięci z oznaczeniem „nieaktualne”; bez automatycznych pętli ponowień.
 */

export type KodBleduKlienta =
  'niepoprawne-dane' | 'nie-znaleziono' | 'usluga-niedostepna' | 'limit' | 'offline' | 'przerwano';

export interface BladKlienta {
  readonly kod: KodBleduKlienta;
  readonly komunikat: string;
  /** Przy `limit`: po ilu sekundach próbować ponownie. */
  readonly ponowZa?: number;
}

export const KOMUNIKAT_OFFLINE = 'Brak połączenia — zdjęcie i teren pobierzesz, gdy wróci sieć';
export const KOMUNIKAT_NIEDOSTEPNA =
  'Usługa geoportalu jest niedostępna — spróbuj później; projekt działa bez zdjęcia i terenu';

export type PobierzGis = (url: string, init: { signal: AbortSignal }) => Promise<Response>;

export interface PobranieGis<T> {
  readonly dane: T;
  /** Czas pobrania danych z usługi (ms od epoki). */
  readonly pobrano: number;
  readonly zrodlo: 'siec' | 'pamiec';
  /** Dane z pamięci po terminie ważności (pobranie się nie udało). */
  readonly nieaktualne: boolean;
  /** Dane pobrane, ale nie zapisane w pamięci (kwota/tryb „bez zapisu”). */
  readonly bezZapisu: boolean;
  /** Komunikat do pokazania (np. „offline — pokazuję zapisane z dnia …”). */
  readonly komunikat?: string;
}

export interface OpcjeKlienta {
  readonly pobierz: PobierzGis;
  readonly pamiec: PamiecGis;
  readonly teraz?: () => number;
  /** Przedrostek adresu proxy. */
  readonly adres?: string;
  /** Czy przeglądarka jest online (np. `() => navigator.onLine`). */
  readonly czyOnline?: () => boolean;
  readonly limitCzasuMs?: number;
  /** Najwięcej równoległych zapytań o kafle. */
  readonly rownolegleKafle?: number;
  /** Najwięcej równoległych zapytań o siatki NMT i plan. */
  readonly rownolegleInne?: number;
}

export interface OpcjePobrania {
  readonly sygnal?: AbortSignal;
}

export interface ParametrySiatki {
  readonly e0Mm: number;
  readonly n0Mm: number;
  readonly krokMm: 1000 | 2000;
  readonly kolumny: number;
  readonly wiersze: number;
}

const MAKS_WEZLOW = 2500;
const MAKS_KAFEL_B = 512 * 1024;
const MAKS_JSON_B = 1024 * 1024;

const SiatkaOdpowiedz = z.strictObject({
  ok: z.literal(true),
  siatka: z.strictObject({
    e0Mm: z.int(),
    n0Mm: z.int(),
    krokMm: z.union([z.literal(1000), z.literal(2000)]),
    kolumny: z.int().min(1),
    wiersze: z.int().min(1),
    h: z.array(z.int().nullable()),
    uklad: z.literal('PL-EVRF2007-NH'),
  }),
});

const tekst = z.string().max(500);
const PlanOdpowiedz = z.object({
  ok: z.literal(true),
  plany: z
    .array(
      z.object({
        symbol: tekst.optional(),
        przeznaczenie: tekst.optional(),
        gmina: tekst.optional(),
        // Proxy dopisuje „kilka planów — sprawdź w gminie” przy ≥ 2 planach (E11-04a) — nie gubić.
        uwaga: tekst.optional(),
        uchwala: z
          .object({
            numer: tekst.optional(),
            data: tekst.optional(),
            url: z
              .url({ protocol: /^https?$/ })
              .max(500)
              .optional(),
          })
          .optional(),
      }),
    )
    .max(50),
});

export type SiatkaNmtOdpowiedz = z.infer<typeof SiatkaOdpowiedz>['siatka'];
export type PlanMiejscowy = z.infer<typeof PlanOdpowiedz>['plany'][number];

const BladOdpowiedz = z.object({
  blad: z.object({ kod: z.string(), komunikat: z.string() }),
});

function blad(kod: KodBleduKlienta, komunikat: string, ponowZa?: number): BladKlienta {
  return ponowZa === undefined ? { kod, komunikat } : { kod, komunikat, ponowZa };
}

/** Semafor: najwyżej `n` zadań naraz; kolejka FIFO. */
function semafor(n: number): <T>(zadanie: () => Promise<T>) => Promise<T> {
  let aktywne = 0;
  const kolejka: (() => void)[] = [];
  const nastepne = (): void => {
    const czekajacy = kolejka.shift();
    if (czekajacy)
      czekajacy(); // miejsce przechodzi na czekającego
    else aktywne--;
  };
  return async (zadanie) => {
    if (aktywne >= n) await new Promise<void>((r) => kolejka.push(r));
    else aktywne++;
    try {
      return await zadanie();
    } finally {
      nastepne();
    }
  };
}

const tylkoLiczby = (...x: number[]): boolean => x.every((v) => Number.isSafeInteger(v) && v >= 0);

export interface KlientGis {
  pobierzKafel(
    poziom: number,
    wiersz: number,
    kolumna: number,
    opcje?: OpcjePobrania,
  ): Promise<Wynik<PobranieGis<ArrayBuffer>, BladKlienta>>;
  /** Kafle równolegle (≤ limit), wyniki w kolejności wejścia; `postep(zrobione, razem)` po każdym. */
  pobierzKafle(
    kafle: readonly { poziom: number; wiersz: number; kolumna: number }[],
    opcje?: OpcjePobrania & { postep?: (zrobione: number, razem: number) => void },
  ): Promise<Wynik<PobranieGis<ArrayBuffer>, BladKlienta>[]>;
  pobierzSiatke(
    p: ParametrySiatki,
    opcje?: OpcjePobrania,
  ): Promise<Wynik<PobranieGis<SiatkaNmtOdpowiedz>, BladKlienta>>;
  /** Plan miejscowy w punkcie EPSG:2180 (mm: wschód, północ). */
  pobierzPlan(
    wschodMm: number,
    polnocMm: number,
    opcje?: OpcjePobrania,
  ): Promise<Wynik<PobranieGis<readonly PlanMiejscowy[]>, BladKlienta>>;
}

interface Swieze<T> {
  dane: T;
  rozmiar: number;
}

export function utworzKlienta(opcje: OpcjeKlienta): KlientGis {
  const teraz = opcje.teraz ?? Date.now;
  const baza = opcje.adres ?? '/api/gis';
  const czyOnline = opcje.czyOnline ?? ((): boolean => true);
  const limitCzasu = opcje.limitCzasuMs ?? 10_000;
  const kolejkaKafli = semafor(opcje.rownolegleKafle ?? 6);
  const kolejkaInnych = semafor(opcje.rownolegleInne ?? 2);

  /** Jedno zapytanie do proxy: limit czasu, przerwanie z zewnątrz, mapowanie błędów. */
  async function zapytaj(
    parametry: string,
    sygnal: AbortSignal | undefined,
  ): Promise<Wynik<Response, BladKlienta>> {
    if (sygnal?.aborted) return porazka(blad('przerwano', 'Pobieranie przerwane.'));
    if (!czyOnline()) return porazka(blad('offline', KOMUNIKAT_OFFLINE));
    const kontroler = new AbortController();
    let czas = false;
    const zegar = setTimeout(() => {
      czas = true;
      kontroler.abort();
    }, limitCzasu);
    const przerwij = (): void => kontroler.abort();
    sygnal?.addEventListener('abort', przerwij, { once: true });
    try {
      const odp = await opcje.pobierz(`${baza}?${parametry}`, { signal: kontroler.signal });
      if (odp.ok) return sukces(odp);
      return porazka(await bladZOdpowiedzi(odp));
    } catch {
      if (sygnal?.aborted) return porazka(blad('przerwano', 'Pobieranie przerwane.'));
      if (czas) return porazka(blad('usluga-niedostepna', KOMUNIKAT_NIEDOSTEPNA));
      return porazka(blad('offline', KOMUNIKAT_OFFLINE));
    } finally {
      clearTimeout(zegar);
      sygnal?.removeEventListener('abort', przerwij);
    }
  }

  async function bladZOdpowiedzi(odp: Response): Promise<BladKlienta> {
    if (odp.status === 429) {
      const s = Number(odp.headers.get('Retry-After'));
      const sek = Number.isFinite(s) && s > 0 ? Math.ceil(s) : 60;
      return blad('limit', `Zbyt wiele zapytań — spróbuj za ${sek} s`, sek);
    }
    if (odp.status === 400 || odp.status === 404) {
      let komunikat = odp.status === 404 ? 'Nie znaleziono danych.' : 'Niepoprawne zapytanie.';
      try {
        const p = BladOdpowiedz.safeParse(await odp.json());
        if (p.success) komunikat = p.data.blad.komunikat.slice(0, 300);
      } catch {
        /* treść błędu nieczytelna — zostaje komunikat domyślny */
      }
      return blad(odp.status === 404 ? 'nie-znaleziono' : 'niepoprawne-dane', komunikat);
    }
    return blad('usluga-niedostepna', KOMUNIKAT_NIEDOSTEPNA);
  }

  const niezgodna = (): BladKlienta => blad('usluga-niedostepna', KOMUNIKAT_NIEDOSTEPNA);

  /** Wspólny obieg: pamięć → sieć → zapis → awaryjnie nieaktualne dane z pamięci. */
  async function zPamiecia<T>(
    klucz: string,
    rodzaj: RodzajDanych,
    sygnal: AbortSignal | undefined,
    kolejka: <U>(z: () => Promise<U>) => Promise<U>,
    siec: () => Promise<Wynik<Swieze<T>, BladKlienta>>,
  ): Promise<Wynik<PobranieGis<T>, BladKlienta>> {
    const odczyt = await opcje.pamiec.odczytaj(klucz);
    if (odczyt?.aktualny) {
      return sukces({
        dane: odczyt.wpis.dane as T,
        pobrano: odczyt.wpis.pobrano,
        zrodlo: 'pamiec',
        nieaktualne: false,
        bezZapisu: false,
      });
    }
    const w = await kolejka(async () =>
      sygnal?.aborted ? porazka(blad('przerwano', 'Pobieranie przerwane.')) : siec(),
    );
    if (w.ok) {
      const zapisano = await opcje.pamiec.zapisz(klucz, rodzaj, w.wartosc.dane, w.wartosc.rozmiar);
      return sukces({
        dane: w.wartosc.dane,
        pobrano: teraz(),
        zrodlo: 'siec',
        nieaktualne: false,
        bezZapisu: !zapisano,
      });
    }
    const kod = w.blad.kod;
    if (
      odczyt !== undefined &&
      (kod === 'offline' || kod === 'usluga-niedostepna' || kod === 'limit')
    ) {
      const opis = kod === 'offline' ? 'Brak połączenia' : 'Usługa geoportalu jest niedostępna';
      return sukces({
        dane: odczyt.wpis.dane as T,
        pobrano: odczyt.wpis.pobrano,
        zrodlo: 'pamiec',
        nieaktualne: true,
        bezZapisu: false,
        komunikat: `${opis} — pokazuję zapisane dane z dnia ${dataPobrania(odczyt.wpis.pobrano)} (nieaktualne)`,
      });
    }
    return w;
  }

  /** Dane z pamięci pokazujemy bez ostrzeżenia, gdy są świeże; offline z wpisem po TTL → wyżej. */
  async function pobierzKafel(
    poziom: number,
    wiersz: number,
    kolumna: number,
    o: OpcjePobrania = {},
  ): Promise<Wynik<PobranieGis<ArrayBuffer>, BladKlienta>> {
    if (!tylkoLiczby(poziom, wiersz, kolumna)) {
      return porazka(blad('niepoprawne-dane', 'Niepoprawny kafel.'));
    }
    return zPamiecia(
      kluczOrto(poziom, wiersz, kolumna),
      'orto',
      o.sygnal,
      kolejkaKafli,
      async () => {
        const r = await zapytaj(
          `usluga=orto&poziom=${poziom}&wiersz=${wiersz}&kolumna=${kolumna}`,
          o.sygnal,
        );
        if (!r.ok) return r;
        const typ = r.wartosc.headers.get('Content-Type') ?? '';
        if (!typ.startsWith('image/jpeg')) return porazka(niezgodna());
        let bufor: ArrayBuffer;
        try {
          bufor = await r.wartosc.arrayBuffer();
        } catch {
          return porazka(
            o.sygnal?.aborted ? blad('przerwano', 'Pobieranie przerwane.') : niezgodna(),
          );
        }
        const b = new Uint8Array(bufor);
        const jpeg = b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
        if (!jpeg || b.length > MAKS_KAFEL_B) return porazka(niezgodna());
        return sukces({ dane: bufor, rozmiar: bufor.byteLength });
      },
    );
  }

  async function jsonZOdpowiedzi(
    r: Response,
    sygnal: AbortSignal | undefined,
  ): Promise<Wynik<{ dane: unknown; rozmiar: number }, BladKlienta>> {
    if (!(r.headers.get('Content-Type') ?? '').startsWith('application/json')) {
      return porazka(niezgodna());
    }
    try {
      const t = await r.text();
      if (t.length > MAKS_JSON_B) return porazka(niezgodna());
      return sukces({ dane: JSON.parse(t) as unknown, rozmiar: t.length });
    } catch {
      return porazka(sygnal?.aborted ? blad('przerwano', 'Pobieranie przerwane.') : niezgodna());
    }
  }

  async function pobierzSiatke(
    p: ParametrySiatki,
    o: OpcjePobrania = {},
  ): Promise<Wynik<PobranieGis<SiatkaNmtOdpowiedz>, BladKlienta>> {
    const k = p.krokMm;
    const dobre =
      (k === 1000 || k === 2000) &&
      tylkoLiczby(p.e0Mm, p.n0Mm, p.kolumny, p.wiersze) &&
      p.e0Mm % k === 0 &&
      p.n0Mm % k === 0 &&
      p.kolumny >= 1 &&
      p.wiersze >= 1 &&
      p.kolumny * p.wiersze <= MAKS_WEZLOW;
    if (!dobre) return porazka(blad('niepoprawne-dane', 'Niepoprawna siatka terenu.'));
    const klucz = kluczNmt(k, p.e0Mm, p.n0Mm, p.kolumny, p.wiersze);
    return zPamiecia(klucz, 'nmt', o.sygnal, kolejkaInnych, async () => {
      const r = await zapytaj(
        `usluga=nmt&e0=${p.e0Mm / 1000}&n0=${p.n0Mm / 1000}&krok=${k / 1000}&kolumny=${p.kolumny}&wiersze=${p.wiersze}`,
        o.sygnal,
      );
      if (!r.ok) return r;
      const j = await jsonZOdpowiedzi(r.wartosc, o.sygnal);
      if (!j.ok) return j;
      const s = SiatkaOdpowiedz.safeParse(j.wartosc.dane);
      if (!s.success) return porazka(niezgodna());
      const g = s.data.siatka;
      const zgodna =
        g.e0Mm === p.e0Mm &&
        g.n0Mm === p.n0Mm &&
        g.krokMm === k &&
        g.kolumny === p.kolumny &&
        g.wiersze === p.wiersze &&
        g.h.length === p.kolumny * p.wiersze;
      return zgodna ? sukces({ dane: g, rozmiar: j.wartosc.rozmiar }) : porazka(niezgodna());
    });
  }

  async function pobierzPlan(
    wschodMm: number,
    polnocMm: number,
    o: OpcjePobrania = {},
  ): Promise<Wynik<PobranieGis<readonly PlanMiejscowy[]>, BladKlienta>> {
    if (!tylkoLiczby(wschodMm, polnocMm)) {
      return porazka(blad('niepoprawne-dane', 'Niepoprawny punkt.'));
    }
    return zPamiecia(kluczPlanu(wschodMm, polnocMm), 'plan', o.sygnal, kolejkaInnych, async () => {
      const r = await zapytaj(
        `usluga=mpzp-info&e=${formatM(wschodMm)}&n=${formatM(polnocMm)}`,
        o.sygnal,
      );
      if (!r.ok) return r;
      const j = await jsonZOdpowiedzi(r.wartosc, o.sygnal);
      if (!j.ok) return j;
      const s = PlanOdpowiedz.safeParse(j.wartosc.dane);
      return s.success
        ? sukces({ dane: s.data.plany as readonly PlanMiejscowy[], rozmiar: j.wartosc.rozmiar })
        : porazka(niezgodna());
    });
  }

  return {
    pobierzKafel,
    async pobierzKafle(kafle, o = {}) {
      let zrobione = 0;
      return Promise.all(
        kafle.map(async (k) => {
          const w = await pobierzKafel(k.poziom, k.wiersz, k.kolumna, o);
          o.postep?.(++zrobione, kafle.length);
          return w;
        }),
      );
    },
    pobierzSiatke,
    pobierzPlan,
  };
}
