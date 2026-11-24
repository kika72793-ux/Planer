import type { Zestaw } from '@/reguly/schemat';
import type { Projekt, ProceduraProjektu } from '@/projekt/schemat';
import { coBlokuje, type Bloker, type StatusKroku } from './blokery';
import { dataZNumeru, numerDnia, poprawnaData } from './daty';
import { kolejnoscTopologiczna } from './graf';
import { krokiObowiazujace, type KrokProcesu, type Proces } from './proces';
import type { PrzerwaObowiazujaca } from './przerwy';

/**
 * Harmonogram (E16-02a, ADR-041): stan kroków procesu z projektu — status, daty planu
 * (zapisane albo wyliczone przejściem w przód od `construction.start`), opóźnienie, blokery,
 * postęp etapów i ostrzeżenia o niespójnych danych. Dni kalendarzowe, daty ISO.
 */

export interface Przedzial {
  start: string;
  koniec: string;
}

export interface StanKroku {
  id: string;
  etapId: string;
  status: StatusKroku;
  /** Plan zapisany w projekcie (`true`) albo wyliczony; `null` — brak planu. */
  plan: Przedzial | null;
  planZapisany: boolean;
  start: string | null;
  koniec: string | null;
  /** Własny dzień przypomnienia z projektu. */
  przypomnijDnia: string | null;
  /** Dni opóźnienia (≥ 0): niezrobiony po końcu planu albo zrobiony po planie. */
  opoznienieDni: number;
  blokery: Bloker[];
  /** Jest bloker twardy (informacyjny — termin — nie blokuje). */
  zablokowany: boolean;
}

export interface StanEtapu {
  id: string;
  /** Zrobione i obowiązujące (bez pominiętych). */
  zrobione: number;
  obowiazujace: number;
  pominiete: number;
  plan: Przedzial | null;
}

export type RodzajOstrzezenia =
  | 'nieznany-proces'
  | 'nieznany-krok'
  | 'nieznany-dokument'
  | 'zrobiony-bez-dat'
  | 'kolejnosc-sprzeczna'
  | 'niezgodnosc-listy-kontrolnej'
  | 'lamie-przerwe'
  | 'sezon-zimowy';

export interface Ostrzezenie {
  rodzaj: RodzajOstrzezenia;
  krokId?: string;
  komunikat: string;
}

export interface Harmonogram {
  procedura: ProceduraProjektu | null;
  kroki: StanKroku[];
  etapy: StanEtapu[];
  ostrzezenia: Ostrzezenie[];
  dzien: string;
}

export interface OpcjeHarmonogramu {
  /** Zestawy reguł wg id (terminy ustawowe); bez nich terminy to „brak danych”. */
  zestawy?: ReadonlyMap<string, Zestaw>;
  /** Przerwy technologiczne (`przerwyObowiazujace`); bez nich harmonogram jak przed E22-01. */
  przerwy?: ReadonlyMap<string, PrzerwaObowiazujaca>;
  /** Rezerwa pogodowa (dni) dodawana do końca ostatniego kroku; domyślnie `construction.weatherReserve`. */
  rezerwaDni?: number;
}

/** Opcje planu przejściem w przód (przerwy i rezerwa pogodowa). */
export interface OpcjePlanu {
  przerwy?: ReadonlyMap<string, Pick<PrzerwaObowiazujaca, 'po' | 'przed' | 'dni'>>;
  rezerwaDni?: number;
}

/** Procedura pierwszego domu w projekcie (ADR-033); brak domu albo wyboru — `null`. */
export function proceduraDomu(projekt: Projekt): ProceduraProjektu | null {
  const dom = projekt.objects.find((o) => o.type === 'house');
  return (dom && projekt.procedures?.[dom.id]) ?? null;
}

/**
 * Daty planu przejściem w przód od `start`: krok zaczyna najwcześniej w dniu końca ostatniej
 * obowiązującej zależności, trwa `max` czasu typowego; pominięty — 0 dni (zależne nie czekają
 * na niego, ale czekają na jego zależności). `opcje.przerwy`: krok `przed` zaczyna najwcześniej
 * w dniu końca `po` + `dni` (przerwy z `dni` ≤ 0 albo przy kroku pominiętym nie działają, tak samo
 * gdy `po` nie jest obowiązującym krokiem); `opcje.rezerwaDni` wydłuża koniec ostatniego
 * (niepominiętego) kroku — nie przesuwa żadnego kroku. `zapisane` (np. z `planStart/planEnd`) mają
 * pierwszeństwo, ale następne kroki liczą się od ich końca. Cykl albo zły start → pusta mapa.
 */
export function planPrzejsciemWPrzod(
  kroki: readonly KrokProcesu[],
  start: string | undefined,
  zapisane: ReadonlyMap<string, Partial<Przedzial>> = new Map(),
  pominiete: ReadonlySet<string> = new Set(),
  opcje: OpcjePlanu = {},
): Map<string, Przedzial> {
  const wynik = new Map<string, Przedzial>();
  const dzien0 = start === undefined ? null : numerDnia(start);
  const { kolejnosc, wCyklu } = kolejnoscTopologiczna(kroki);
  if (wCyklu.length > 0) return wynik;
  const poId = new Map(kroki.map((k) => [k.id, k]));
  const numery = new Map<string, { start: number; koniec: number }>();
  const przerwyPrzed = new Map<string, { po: string; dni: number }[]>();
  for (const p of opcje.przerwy?.values() ?? []) {
    if (p.dni > 0) przerwyPrzed.set(p.przed, [...(przerwyPrzed.get(p.przed) ?? []), p]);
  }
  for (const id of kolejnosc) {
    const k = poId.get(id) as KrokProcesu;
    const z = zapisane.get(id);
    const zs = z?.start === undefined ? null : numerDnia(z.start);
    const ze = z?.koniec === undefined ? null : numerDnia(z.koniec);
    const wczesniej = k.zaleznosci.flatMap((d) => {
      const n = numery.get(d);
      return n ? [n.koniec] : [];
    });
    const poPrzerwach = pominiete.has(id)
      ? []
      : (przerwyPrzed.get(id) ?? []).flatMap((p) => {
          const n = pominiete.has(p.po) ? undefined : numery.get(p.po);
          return n ? [n.koniec + p.dni] : [];
        });
    const baza = dzien0 === null ? null : Math.max(dzien0, ...wczesniej, ...poPrzerwach);
    const poczatek = zs ?? baza ?? (ze === null ? null : ze - k.czasTypowyDni.max);
    if (poczatek === null) continue;
    const czas = pominiete.has(id) ? 0 : k.czasTypowyDni.max;
    const koniec = Math.max(poczatek, ze ?? poczatek + czas);
    numery.set(id, { start: poczatek, koniec });
    wynik.set(id, { start: dataZNumeru(poczatek), koniec: dataZNumeru(koniec) });
  }
  const rezerwa = opcje.rezerwaDni ?? 0;
  if (rezerwa > 0) {
    // Ostatni w kolejności topologicznej spośród kroków o największym końcu — bez zależnych o tym samym końcu.
    let ostatni: string | null = null;
    for (const id of kolejnosc) {
      const n = numery.get(id);
      if (n === undefined || pominiete.has(id)) continue;
      if (ostatni === null || n.koniec >= (numery.get(ostatni) as { koniec: number }).koniec) {
        ostatni = id;
      }
    }
    if (ostatni !== null) {
      const n = numery.get(ostatni) as { start: number; koniec: number };
      wynik.set(ostatni, { start: dataZNumeru(n.start), koniec: dataZNumeru(n.koniec + rezerwa) });
    }
  }
  return wynik;
}

const dni = (a: string, b: string): number => (numerDnia(b) as number) - (numerDnia(a) as number);

export function harmonogram(
  proces: Proces,
  projekt: Projekt,
  dzis: string,
  opcje: OpcjeHarmonogramu = {},
): Harmonogram {
  const procedura = proceduraDomu(projekt);
  const budowa = projekt.construction;
  const obowiazujace = krokiObowiazujace(proces, procedura);
  const poId = new Map(obowiazujace.map((k) => [k.id, k]));
  const etapKroku = new Map(proces.etapy.flatMap((e) => e.kroki.map((k) => [k.id, e.id] as const)));
  const zrobioneListy = new Set(projekt.checklist ?? []);
  const ostrzezenia: Ostrzezenie[] = [];
  const ostrzez = (rodzaj: RodzajOstrzezenia, komunikat: string, krokId?: string) =>
    ostrzezenia.push(krokId === undefined ? { rodzaj, komunikat } : { rodzaj, komunikat, krokId });

  if (budowa && budowa.processId !== proces.id) {
    ostrzez('nieznany-proces', `Plan wskazuje inny proces („${budowa.processId}”).`);
  }
  const zapisy = budowa && budowa.processId === proces.id ? budowa.steps : {};
  const wszystkieIdKrokow = new Set(etapKroku.keys());
  for (const id of Object.keys(zapisy)) {
    if (!wszystkieIdKrokow.has(id)) ostrzez('nieznany-krok', `Nieznany krok „${id}”.`, id);
  }

  // Status: dla kroku listy kontrolnej wygrywa `checklist` (jedno źródło prawdy).
  const statusy = new Map<string, StatusKroku>();
  for (const k of obowiazujace) {
    const zapis = zapisy[k.id];
    let status: StatusKroku = zapis?.status ?? 'todo';
    if (k.listaKontrolna !== undefined) {
      const zrobiony = zrobioneListy.has(k.listaKontrolna);
      if (zrobiony !== (status === 'done')) {
        if (zapis !== undefined) {
          ostrzez(
            'niezgodnosc-listy-kontrolnej',
            `Lista kontrolna i plan różnią się: „${k.id}”.`,
            k.id,
          );
        }
        status = zrobiony ? 'done' : status === 'done' ? (zapis?.start ? 'doing' : 'todo') : status;
      }
    }
    statusy.set(k.id, status);
  }
  const pominiete = new Set([...statusy].filter(([, s]) => s === 'skipped').map(([id]) => id));

  const zapisanePlany = new Map<string, Partial<Przedzial>>();
  for (const k of obowiazujace) {
    const z = zapisy[k.id];
    if (z?.planStart !== undefined || z?.planEnd !== undefined) {
      zapisanePlany.set(k.id, {
        ...(z.planStart === undefined ? {} : { start: z.planStart }),
        ...(z.planEnd === undefined ? {} : { koniec: z.planEnd }),
      });
    }
  }
  const przerwy = opcje.przerwy ?? new Map<string, PrzerwaObowiazujaca>();
  const plany = planPrzejsciemWPrzod(obowiazujace, budowa?.start, zapisanePlany, pominiete, {
    przerwy,
    rezerwaDni: opcje.rezerwaDni ?? budowa?.weatherReserve ?? 0,
  });

  const zebrane = new Map(
    obowiazujace.map((k) => [k.id, new Set(zapisy[k.id]?.documents ?? [])] as const),
  );
  for (const k of obowiazujace) {
    const znane = new Set(k.dokumenty.map((d) => d.id));
    for (const d of zapisy[k.id]?.documents ?? []) {
      if (!znane.has(d))
        ostrzez('nieznany-dokument', `Krok „${k.id}”: nieznany dokument „${d}”.`, k.id);
    }
  }
  const ctx = {
    obowiazujace: poId,
    statusy,
    zebrane,
    procedura,
    zestawy: opcje.zestawy ?? new Map<string, Zestaw>(),
    dzien: dzis,
  };

  const kroki = obowiazujace.map((k): StanKroku => {
    const status = statusy.get(k.id) as StatusKroku;
    const zapis = zapisy[k.id];
    const plan = plany.get(k.id) ?? null;
    const aktywny = status === 'todo' || status === 'doing';
    const blokery = aktywny ? coBlokuje(ctx, k) : [];
    let opoznienie = 0;
    if (plan) {
      if (aktywny && poprawnaData(dzis)) opoznienie = Math.max(0, dni(plan.koniec, dzis));
      else if (status === 'done' && zapis?.end)
        opoznienie = Math.max(0, dni(plan.koniec, zapis.end));
    }
    if (
      status === 'done' &&
      zapis !== undefined &&
      zapis.start === undefined &&
      zapis.end === undefined
    ) {
      ostrzez('zrobiony-bez-dat', `Krok „${k.id}” oznaczony jako zrobiony bez dat.`, k.id);
    }
    return {
      id: k.id,
      etapId: etapKroku.get(k.id) as string,
      status,
      plan,
      planZapisany: zapisanePlany.has(k.id),
      start: zapis?.start ?? null,
      koniec: zapis?.end ?? null,
      przypomnijDnia: zapis?.remindOn ?? null,
      opoznienieDni: opoznienie,
      blokery,
      zablokowany: blokery.some((b) => b.waga === 'twarda'),
    };
  });

  // Kolejność sprzeczna z zależnościami: krok rozpoczęty/zrobiony, gdy zależność jeszcze się nie zaczęła
  // albo trwa, albo zaczął się przed jej faktycznym końcem.
  const stan = new Map(kroki.map((s) => [s.id, s]));
  for (const k of obowiazujace) {
    const s = stan.get(k.id) as StanKroku;
    if (s.status !== 'doing' && s.status !== 'done') continue;
    for (const zId of k.zaleznosci) {
      const z = stan.get(zId);
      if (!z || z.status === 'skipped') continue;
      const przed =
        z.status !== 'done' || (s.start !== null && z.koniec !== null && s.start < z.koniec);
      if (przed) {
        ostrzez(
          'kolejnosc-sprzeczna',
          `Krok „${k.id}” rozpoczęty przed zakończeniem „${zId}”.`,
          k.id,
        );
      }
    }
  }

  // Przerwy technologiczne: start `przed` wpisany ręcznie albo faktyczny wcześniej niż koniec `po` + dni
  // (plan wyliczony przerwę zawsze zachowuje); informacja sezonowa tylko z warunku temperatury ze źródłem.
  for (const [idPrzerwy, p] of przerwy) {
    const aktywna = (k: string) => poId.has(k) && !pominiete.has(k);
    if (p.dni <= 0 || !aktywna(p.po) || !aktywna(p.przed)) continue;
    const koniecPo =
      zapisy[p.po]?.end ?? zapisanePlany.get(p.po)?.koniec ?? plany.get(p.po)?.koniec ?? null;
    const startPrzed = zapisy[p.przed]?.start ?? zapisanePlany.get(p.przed)?.start ?? null;
    const nKoniecPo = koniecPo === null ? null : numerDnia(koniecPo);
    const nStartPrzed = startPrzed === null ? null : numerDnia(startPrzed);
    if (nKoniecPo !== null && nStartPrzed !== null && nStartPrzed < nKoniecPo + p.dni) {
      ostrzez(
        'lamie-przerwe',
        `Krok „${p.przed}” zaczyna się przed końcem przerwy technologicznej „${idPrzerwy}” po „${p.po}”.`,
        p.przed,
      );
    }
    const planPo = plany.get(p.po);
    const nPlanPo = planPo === undefined ? null : numerDnia(planPo.koniec);
    if (p.miesiace !== undefined && nPlanPo !== null) {
      for (let d = nPlanPo; d < nPlanPo + p.dni; d++) {
        if (p.miesiace.includes(Number(dataZNumeru(d).slice(5, 7)))) {
          ostrzez(
            'sezon-zimowy',
            `Przerwa „${idPrzerwy}” wypada w miesiącach z warunkiem temperatury — sprawdź kartę techniczną.`,
            p.przed,
          );
          break;
        }
      }
    }
  }

  const etapy = proces.etapy.map((e): StanEtapu => {
    const swoje = kroki.filter((s) => s.etapId === e.id);
    const plany = swoje.flatMap((s) => (s.plan ? [s.plan] : []));
    return {
      id: e.id,
      zrobione: swoje.filter((s) => s.status === 'done').length,
      obowiazujace: swoje.filter((s) => s.status !== 'skipped').length,
      pominiete: swoje.filter((s) => s.status === 'skipped').length,
      plan:
        plany.length === 0
          ? null
          : {
              start: plany.map((p) => p.start).reduce((a, b) => (b < a ? b : a)),
              koniec: plany.map((p) => p.koniec).reduce((a, b) => (b > a ? b : a)),
            },
    };
  });

  return { procedura, kroki, etapy, ostrzezenia, dzien: dzis };
}
