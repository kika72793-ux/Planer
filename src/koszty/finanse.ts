import { dodajMiesiace } from '@/budowa/daty';
import type { StanEtapu } from '@/budowa/harmonogram';
import type { Proces } from '@/budowa/proces';
import type { ListaEtapu } from '@/budowa/listy';
import type { Kredyt, Projekt, Transza, ZmianaZakresu } from '@/projekt/schemat';
import { wartoscRekordu } from '@/wspolne/rekord';
import { bruttoWydatku, stawkiWydatkow, type Budzet } from './budzet';
import { kwotaCsv, liczba, zapiszCsv, type Komorka, type OpcjeCsv } from './csv';
import type { Kosztorys } from './kosztorys';
import type { DaneStanowBudowy } from './wskazniki';

/**
 * Finanse budowy (E22-03a, ADR-051 p. 7): harmonogram rzeczowo-finansowy transz, kompletność
 * dowodów, propozycja transz, rata informacyjna (bez oprocentowania), wpływ zmian zakresu i CSV.
 * Moduł tylko czyta — budżet, tabela, CSV i PDF kosztorysu nie uwzględniają transz ani zmian.
 * Kwoty w groszach całkowitych; sumy na `bigint`, ograniczone do ±(2⁵³ − 1).
 * Odwołania (etapy, dowody) nie są sprawdzane przez schemat — dowód usunięty z projektu to „brak”
 * i jest zgłaszany osobno (`usuniete`), bez kaskady (ADR-051 p. 4).
 */

const MAKS = BigInt(Number.MAX_SAFE_INTEGER);

function ogranicz(x: bigint): { wartosc: number; poza: boolean } {
  if (x > MAKS) return { wartosc: Number.MAX_SAFE_INTEGER, poza: true };
  if (x < -MAKS) return { wartosc: -Number.MAX_SAFE_INTEGER, poza: true };
  return { wartosc: Number(x), poza: false };
}

export interface WierszHRF {
  id: string;
  nazwa: string;
  etapy: string[];
  /** Suma planów etapów transzy (z `budzet`); `null` — żaden etap nie ma planu. */
  planKosztuGr: number | null;
  etapyBezPlanu: string[];
  kwotaGr: number;
  /** Koniec ostatniego etapu w harmonogramie; bez niego `planOn` transzy. */
  dataPlanu: string | null;
  zrodloDaty: 'harmonogram' | 'plan-transzy' | null;
  /** Wydatki brutto minus zwroty etapów transzy z datą ≤ `dzien`. */
  wydatkiDoDniaGr: number;
  /** Wydatki do dnia − kwota transzy (dodatnie = wydano więcej niż transza). */
  roznicaGr: number;
  /** Suma poza ±(2⁵³ − 1) albo wydatek netto bez stawki VAT (liczony jak brutto). */
  niepelny: boolean;
}

export function harmonogramRzeczowoFinansowy(
  kosztorys: Kosztorys,
  budzet: Pick<Budzet, 'etapy'>,
  harmonogram: { etapy: readonly Pick<StanEtapu, 'id' | 'plan'>[] } | null,
  projekt: Pick<Projekt, 'costs'>,
  dzien: string,
): WierszHRF[] {
  const costs = projekt.costs;
  const transze = costs?.tranches ?? [];
  if (transze.length === 0) return [];
  const stawki = stawkiWydatkow(kosztorys, costs);
  const doDnia = new Map<string, { suma: bigint; bezStawki: boolean }>();
  for (const w of costs?.expenses ?? []) {
    if (w.date > dzien) continue;
    const { brutto, bezStawki } = bruttoWydatku(w, stawki);
    const s = doDnia.get(w.stageId) ?? { suma: 0n, bezStawki: false };
    s.suma += w.kind === 'refund' ? -brutto : brutto;
    s.bezStawki ||= bezStawki;
    doDnia.set(w.stageId, s);
  }
  const plany = new Map(budzet.etapy.map((e) => [e.etap, e.plan?.kwotaGr ?? null]));
  const koniec = new Map(harmonogram?.etapy.map((e) => [e.id, e.plan?.koniec ?? null]) ?? []);
  return transze.map((t): WierszHRF => {
    let plan = 0n;
    let jestPlan = false;
    let wydatki = 0n;
    let niepelny = false;
    const bezPlanu: string[] = [];
    let dataH: string | null = null;
    for (const e of t.stages) {
      const p = plany.get(e) ?? null;
      if (p === null) bezPlanu.push(e);
      else {
        jestPlan = true;
        plan += BigInt(p);
      }
      const w = doDnia.get(e);
      if (w) {
        wydatki += w.suma;
        niepelny ||= w.bezStawki;
      }
      const k = koniec.get(e) ?? null;
      if (k !== null && (dataH === null || k > dataH)) dataH = k;
    }
    const pl = ogranicz(plan);
    const wy = ogranicz(wydatki);
    const roz = ogranicz(wydatki - BigInt(t.amount));
    const dataPlanu = dataH ?? t.planOn ?? null;
    return {
      id: t.id,
      nazwa: t.name,
      etapy: [...t.stages],
      planKosztuGr: jestPlan ? pl.wartosc : null,
      etapyBezPlanu: bezPlanu,
      kwotaGr: t.amount,
      dataPlanu,
      zrodloDaty: dataH !== null ? 'harmonogram' : dataPlanu !== null ? 'plan-transzy' : null,
      wydatkiDoDniaGr: wy.wartosc,
      roznicaGr: roz.wartosc,
      niepelny: niepelny || pl.poza || wy.poza || roz.poza,
    };
  });
}

export interface KompletnoscTranszy {
  brakuje: { faktury: number; zdjecia: number; wpisy: number; punkty: string[] };
  /** Dowody i wymagane punkty, których nie ma już w projekcie (bez powtórzeń). */
  usuniete: string[];
  komplet: boolean;
}

const PREFIKS_WLASNEGO = 'moj-';

/**
 * Czego brakuje do wniosku o transzę. Faktura = wydatek z `document.kind: 'invoice'` (także zwrot);
 * wymagane punkty muszą mieć status `done`. Dowód usunięty z projektu nie liczy się do wymagań
 * i trafia do `usuniete`; punkt `moj-…` istnieje, gdy jest w `checks.custom`, inny — gdy jest
 * w `listy` (bez `listy` nie da się stwierdzić usunięcia punktu z danych). Zdjęcie istnieje, gdy
 * jest użyte w wydatku, wpisie notatnika, punkcie listy albo zmianie zakresu.
 * `komplet` = nic nie brakuje i nic nie zostało usunięte.
 */
export function kompletnoscTranszy(
  transza: Transza,
  projekt: Pick<Projekt, 'costs' | 'construction' | 'checks'>,
  listy: readonly Pick<ListaEtapu, 'punkty'>[] | null,
): KompletnoscTranszy {
  const dowody = transza.evidence;
  const wymagane = transza.required;
  const usuniete = new Set<string>();
  const dodajUsuniety = (id: string) => usuniete.add(id);

  let faktury = 0;
  if (dowody?.expenses?.length) {
    const wydatki = new Map((projekt.costs?.expenses ?? []).map((w) => [w.id, w]));
    for (const id of dowody.expenses) {
      const w = wydatki.get(id);
      if (w === undefined) dodajUsuniety(id);
      else if (w.document?.kind === 'invoice') faktury++;
    }
  }

  let zdjecia = 0;
  if (dowody?.photos?.length) {
    const uzyte = new Set<string>();
    for (const w of projekt.costs?.expenses ?? []) for (const f of w.photos) uzyte.add(f);
    for (const z of projekt.costs?.changes ?? []) for (const f of z.photos ?? []) uzyte.add(f);
    for (const w of projekt.construction?.journal ?? []) for (const f of w.photos) uzyte.add(f);
    for (const s of Object.values(projekt.checks?.state ?? {})) {
      for (const f of s.photos ?? []) uzyte.add(f);
      for (const f of s.coveredPhotos ?? []) uzyte.add(f);
    }
    for (const id of dowody.photos) {
      if (uzyte.has(id)) zdjecia++;
      else dodajUsuniety(id);
    }
  }

  let wpisy = 0;
  if (dowody?.journal?.length) {
    const istnieja = new Set((projekt.construction?.journal ?? []).map((w) => w.id));
    for (const id of dowody.journal) {
      if (istnieja.has(id)) wpisy++;
      else dodajUsuniety(id);
    }
  }

  const wlasne = new Set((projekt.checks?.custom ?? []).map((p) => p.id));
  const zListy = listy === null ? null : new Set(listy.flatMap((l) => l.punkty.map((p) => p.id)));
  const punktIstnieje = (id: string): boolean =>
    id.startsWith(PREFIKS_WLASNEGO) ? wlasne.has(id) : zListy === null || zListy.has(id);
  for (const id of dowody?.checks ?? []) if (!punktIstnieje(id)) dodajUsuniety(id);
  const punkty: string[] = [];
  for (const id of wymagane?.checks ?? []) {
    if (projekt.checks?.state[id]?.status !== 'done') punkty.push(id);
    if (!punktIstnieje(id)) dodajUsuniety(id);
  }

  const brakuje = {
    faktury: Math.max(0, (wymagane?.invoices ?? 0) - faktury),
    zdjecia: Math.max(0, (wymagane?.photos ?? 0) - zdjecia),
    wpisy: Math.max(0, (wymagane?.journal ?? 0) - wpisy),
    punkty,
  };
  const ubytki = [...usuniete];
  return {
    brakuje,
    usuniete: ubytki,
    komplet:
      brakuje.faktury === 0 &&
      brakuje.zdjecia === 0 &&
      brakuje.wpisy === 0 &&
      punkty.length === 0 &&
      ubytki.length === 0,
  };
}

export interface PropozycjaTranszy {
  /** Id stanu budowy (`sso`, `ssz`, `deweloperski`) — do edycji przy dodawaniu transzy. */
  id: string;
  nazwa: string;
  /** Etapy stanu istniejące w procesie, w kolejności procesu. */
  etapy: string[];
}

/** Propozycja transz ze stanów budowy (podział umowny, bez kwot); stany bez etapów procesu pomijane. */
export function propozycjaTransz(
  stany: Pick<DaneStanowBudowy, 'stany'>,
  proces: Pick<Proces, 'etapy'>,
): PropozycjaTranszy[] {
  const wProcesie = proces.etapy.map((e) => e.id);
  return stany.stany.flatMap((s) => {
    const etapy = wProcesie.filter((e) => s.etapy.includes(e));
    return etapy.length === 0 ? [] : [{ id: s.id, nazwa: s.nazwa, etapy }];
  });
}

export interface RataInformacyjna {
  /** Dzień wypłaty pierwszej transzy. */
  odDnia: string;
  /** Pełne miesiące od `odDnia` do `dzien` (koniec miesiąca: przycięcie jak `dodajMiesiace`). */
  liczbaRat: number;
  sumaGr: number;
  ograniczona: boolean;
}

/**
 * Rata × pełne miesiące od wypłaty pierwszej transzy; bez oprocentowania, stóp i banku.
 * `null` — brak kredytu albo żadna transza nie ma `paidOn`; przed wypłatą `liczbaRat` = 0.
 */
export function rataInformacyjna(
  kredyt: Kredyt | null | undefined,
  transze: readonly Pick<Transza, 'paidOn'>[] | undefined,
  dzien: string,
): RataInformacyjna | null {
  if (!kredyt) return null;
  let od: string | null = null;
  for (const t of transze ?? [])
    if (t.paidOn !== undefined && (od === null || t.paidOn < od)) od = t.paidOn;
  if (od === null) return null;
  let n = 0;
  if (dzien >= od) {
    n =
      (Number(dzien.slice(0, 4)) - Number(od.slice(0, 4))) * 12 +
      Number(dzien.slice(5, 7)) -
      Number(od.slice(5, 7));
    const kotwica = dodajMiesiace(od, n);
    if (kotwica === null || kotwica > dzien) n--;
    n = Math.max(0, n);
  }
  const s = ogranicz(BigInt(kredyt.installment) * BigInt(n));
  return { odDnia: od, liczbaRat: n, sumaGr: s.wartosc, ograniczona: s.poza };
}

export interface WplywZmian {
  przyjeteGr: number;
  proponowaneGr: number;
  odrzuconeGr: number;
  /** Przyjęte zmiany wg etapu (`null` — zmiana bez etapu); etapy rosnąco, `null` na końcu. */
  wgEtapu: { etap: string | null; przyjeteGr: number }[];
  ograniczona: boolean;
}

export function wplywZmian(zmiany: readonly ZmianaZakresu[] | undefined): WplywZmian {
  const suma = { accepted: 0n, proposed: 0n, rejected: 0n };
  const wg = new Map<string | null, bigint>();
  for (const z of zmiany ?? []) {
    suma[z.status] += BigInt(z.delta);
    if (z.status === 'accepted') {
      const k = z.stageId ?? null;
      wg.set(k, (wg.get(k) ?? 0n) + BigInt(z.delta));
    }
  }
  const p = ogranicz(suma.accepted);
  const q = ogranicz(suma.proposed);
  const r = ogranicz(suma.rejected);
  let poza = p.poza || q.poza || r.poza;
  const wgEtapu = [...wg]
    .sort(([a], [b]) => (a === b ? 0 : a === null ? 1 : b === null ? -1 : a < b ? -1 : 1))
    .map(([etap, v]) => {
      const o = ogranicz(v);
      poza ||= o.poza;
      return { etap, przyjeteGr: o.wartosc };
    });
  return {
    przyjeteGr: p.wartosc,
    proponowaneGr: q.wartosc,
    odrzuconeGr: r.wartosc,
    wgEtapu,
    ograniczona: poza,
  };
}

export interface OpcjeCsvFinansow extends OpcjeCsv {
  /** Nazwy wykonawców wg id; bez nich w kolumnie jest id. */
  nazwyWykonawcow?: Readonly<Record<string, string>>;
}

export interface DaneCsvFinansow {
  wiersze: readonly WierszHRF[];
  /** Kompletność wg id transzy; bez wpisu kolumna braków jest pusta. */
  kompletnosc: ReadonlyMap<string, KompletnoscTranszy>;
  rata: RataInformacyjna | null;
  zmiany: readonly ZmianaZakresu[];
}

const STATUSY: Record<ZmianaZakresu['status'], string> = {
  proposed: 'proponowana',
  accepted: 'przyjęta',
  rejected: 'odrzucona',
};
const RODZAJE: Record<ZmianaZakresu['kind'], string> = { annex: 'aneks', scope: 'zmiana zakresu' };

function opisBrakow(k: KompletnoscTranszy | undefined): string {
  if (!k) return '';
  const b = k.brakuje;
  const czesci = [
    b.faktury > 0 ? `faktury: ${b.faktury}` : '',
    b.zdjecia > 0 ? `zdjęcia: ${b.zdjecia}` : '',
    b.wpisy > 0 ? `wpisy: ${b.wpisy}` : '',
    b.punkty.length > 0 ? `punkty: ${b.punkty.join(', ')}` : '',
    k.usuniete.length > 0 ? `dowód usunięty: ${k.usuniete.join(', ')}` : '',
  ].filter((c) => c !== '');
  return czesci.join('; ');
}

/**
 * CSV finansów (format jak CSV kosztorysu: BOM, `;`, CRLF, przecinek dziesiętny): transze (HRF),
 * rata informacyjna, zmiany zakresu i ich wpływ; sekcje oddzielone pustym wierszem.
 */
export function csvFinansow(dane: DaneCsvFinansow, opcje: OpcjeCsvFinansow = {}): string {
  const nazwa = (m: Readonly<Record<string, string>> | undefined, id: string) =>
    wartoscRekordu(m, id) ?? id;
  const kwota = (gr: number | null): Komorka => (gr === null ? '' : liczba(kwotaCsv(gr)));
  const wiersze: Komorka[][] = [
    [
      'Transza',
      'Etapy',
      'Plan kosztu etapów (zł)',
      'Kwota transzy (zł)',
      'Data planu',
      'Wydatki do dnia (zł)',
      'Różnica (zł)',
      'Braki w dowodach',
    ],
    ...dane.wiersze.map((w): Komorka[] => [
      w.nazwa,
      w.etapy.map((e) => nazwa(opcje.nazwyEtapow, e)).join(', '),
      kwota(w.planKosztuGr),
      kwota(w.kwotaGr),
      w.dataPlanu ?? '',
      kwota(w.wydatkiDoDniaGr),
      kwota(w.roznicaGr),
      opisBrakow(dane.kompletnosc.get(w.id)),
    ]),
    [],
    ['Rata informacyjna (bez oprocentowania)', 'Od dnia', 'Liczba rat', 'Suma rat (zł)'],
    dane.rata
      ? ['', dane.rata.odDnia, liczba(String(dane.rata.liczbaRat)), kwota(dane.rata.sumaGr)]
      : ['brak'],
    [],
    [
      'Data',
      'Rodzaj',
      'Zmiana zakresu',
      'Etap',
      'Wykonawca',
      'Różnica brutto (zł)',
      'Status',
      'Uwagi',
    ],
    ...dane.zmiany.map((z): Komorka[] => [
      z.date,
      RODZAJE[z.kind],
      z.title,
      z.stageId === undefined ? '' : nazwa(opcje.nazwyEtapow, z.stageId),
      z.contractorId === undefined ? '' : nazwa(opcje.nazwyWykonawcow, z.contractorId),
      kwota(z.delta),
      STATUSY[z.status],
      z.notes ?? '',
    ]),
  ];
  const w = wplywZmian(dane.zmiany);
  wiersze.push(
    [],
    ['Wpływ zmian (zł)', 'Przyjęte', 'Proponowane', 'Odrzucone'],
    ['', kwota(w.przyjeteGr), kwota(w.proponowaneGr), kwota(w.odrzuconeGr)],
  );
  return zapiszCsv(wiersze);
}
