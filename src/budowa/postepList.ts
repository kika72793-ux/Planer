import type { Projekt, ProceduraProjektu } from '@/projekt/schemat';
import { roznicaDni } from './daty';
import type { Harmonogram } from './harmonogram';
import type { ListaEtapu, PunktListy } from './listy';
import type { Proces } from './proces';

/**
 * Logika list kontrolnych (E21-03b, ADR-049 p. 12): widok punktów (dane + własne + stan z projektu),
 * postęp etapu i całości, filtry, „co teraz” i terminy. Warstwa czysta i leniwa (poza startem).
 * Postęp nie zależy od poziomu szczegółów. Punkty z `listaKontrolna` (E4-09) mają status z
 * `projekt.checklist` — nie ma drugiego źródła prawdy. Własne punkty (`checks.custom`) są liczone.
 */

/** Poziom szczegółów list (preferencja urządzenia, E21-01): prosty pokazuje tylko punkty podstawowe. */
export type PoziomSzczegolow = 'prosty' | 'pelny' | 'ekspert';

/**
 * Decyzja „najpóźniej przed” jest pilna, gdy termin kroku przypada w ciągu tylu dni (albo minął).
 * To wartość interfejsu (jak wcześnie ostrzegać) — wygoda, nie przepis; żaden przepis jej nie narzuca.
 */
export const DNI_PILNEJ_DECYZJI = 14;
/** Ile punktów pokazuje „Co teraz” (ADR-049 p. 12) — wygoda, nie przepis. */
export const LIMIT_CO_TERAZ = 3;

export type StatusPunktu = 'todo' | 'done' | 'na';
export type RodzajPunktuWidoku = 'zadanie' | 'odbior' | 'decyzja' | 'dokument' | 'usterka';

export interface PunktWidoku {
  id: string;
  etapId: string;
  krok: string | null;
  tytul: string;
  poCo: string | null;
  poziom: 'podstawowy' | 'zaawansowany';
  krytyczny: boolean;
  odpowiada: string;
  rodzaj: RodzajPunktuWidoku;
  przedZakryciem: boolean;
  najpozniejPrzed: string | null;
  listaKontrolna: string | null;
  /** Punkt własny użytkownika (`moj-…`). */
  wlasny: boolean;
  /** Wycofany z danych (ale ze stanem w projekcie) — poza postępem i filtrami. */
  wycofany: boolean;
  /** Wynik z procedury domu i statusu: liczy się w postępie. */
  obowiazuje: boolean;
  status: StatusPunktu;
  due: string | null;
  mine: boolean;
  /** Pozycja w globalnej kolejności (etapy listy, potem punkty danych, potem własne). */
  kolejnosc: number;
}

export type RodzajOstrzezeniaList =
  | 'nieznany-punkt'
  | 'nieznany-etap-wlasnego'
  | 'krok-wlasnego-spoza-etapu'
  | 'rozbieznosc-listy-kontrolnej';

export interface OstrzezenieList {
  rodzaj: RodzajOstrzezeniaList;
  punktId: string;
  komunikat: string;
}

export interface WidokList {
  procedura: ProceduraProjektu | null;
  /** Punkty niewycofane (dane i własne) w kolejności etapów. */
  punkty: PunktWidoku[];
  /** Punkty wycofane z danych, które mają stan w projekcie — osobno. */
  wycofane: PunktWidoku[];
  ostrzezenia: OstrzezenieList[];
}

const RODZAJ_WLASNEGO = { task: 'zadanie', defect: 'usterka', decision: 'decyzja' } as const;

function pasujeDoProcedury(punkt: PunktListy, procedura: ProceduraProjektu | null): boolean {
  return procedura === null || punkt.procedura === undefined || punkt.procedura.includes(procedura);
}

/**
 * Punkty wszystkich etapów z projektu. `listy` w kolejności indeksu; `proces` (opcjonalny) pozwala
 * ostrzec o kroku własnego punktu spoza jego etapu. Wpisy stanu bez punktu → ostrzeżenie.
 */
export function punktyEtapu(
  listy: readonly ListaEtapu[],
  projekt: Projekt,
  procedura: ProceduraProjektu | null,
  proces?: Proces,
): WidokList {
  const stan = projekt.checks?.state ?? {};
  const wlasne = projekt.checks?.custom ?? [];
  const zrobioneListy = new Set(projekt.checklist ?? []);
  const kroki = new Map<string, Set<string>>(
    (proces?.etapy ?? []).map((e) => [e.id, new Set(e.kroki.map((k) => k.id))]),
  );
  const znane = new Set<string>();
  const punkty: PunktWidoku[] = [];
  const wycofane: PunktWidoku[] = [];
  const ostrzezenia: OstrzezenieList[] = [];
  let kolejnosc = 0;

  const zbuduj = (
    baza: Omit<PunktWidoku, 'status' | 'due' | 'mine' | 'obowiazuje' | 'kolejnosc'>,
    pasuje: boolean,
  ): PunktWidoku => {
    const s = stan[baza.id];
    let status: StatusPunktu = s?.status === 'done' ? 'done' : s?.status === 'na' ? 'na' : 'todo';
    if (baza.listaKontrolna !== null && status !== 'na') {
      const wChecklist = zrobioneListy.has(baza.listaKontrolna);
      if (wChecklist !== (status === 'done') && (s?.status === 'done' || s?.status === 'na')) {
        ostrzezenia.push({
          rodzaj: 'rozbieznosc-listy-kontrolnej',
          punktId: baza.id,
          komunikat: `Punkt „${baza.id}”: stan listy i lista kontrolna procedury różnią się — liczy się lista kontrolna.`,
        });
      }
      status = wChecklist ? 'done' : 'todo';
    }
    return {
      ...baza,
      status,
      due: s?.due ?? null,
      mine: s?.mine ?? baza.odpowiada === 'inwestor',
      obowiazuje: !baza.wycofany && pasuje && status !== 'na',
      kolejnosc: kolejnosc++,
    };
  };

  const idEtapow = new Set(listy.map((l) => l.etap));
  for (const lista of listy) {
    for (const p of lista.punkty) {
      znane.add(p.id);
      const w = zbuduj(
        {
          id: p.id,
          etapId: lista.etap,
          krok: p.krok ?? null,
          tytul: p.tytul,
          poCo: p.poCo,
          poziom: p.poziom,
          krytyczny: p.krytyczny === true,
          odpowiada: p.odpowiada,
          rodzaj: p.rodzaj ?? 'zadanie',
          przedZakryciem: p.przedZakryciem === true,
          najpozniejPrzed: p.najpozniejPrzed ?? null,
          listaKontrolna: p.listaKontrolna ?? null,
          wlasny: false,
          wycofany: p.wycofany === true,
        },
        pasujeDoProcedury(p, procedura),
      );
      (p.wycofany === true ? wycofane : punkty).push(w);
    }
    for (const c of wlasne) {
      if (c.stageId !== lista.etap) continue;
      znane.add(c.id);
      if (
        c.stepId !== undefined &&
        kroki.size > 0 &&
        kroki.get(lista.etap)?.has(c.stepId) !== true
      ) {
        ostrzezenia.push({
          rodzaj: 'krok-wlasnego-spoza-etapu',
          punktId: c.id,
          komunikat: `Punkt własny „${c.id}”: krok „${c.stepId}” nie należy do etapu „${lista.etap}”.`,
        });
      }
      punkty.push(
        zbuduj(
          {
            id: c.id,
            etapId: lista.etap,
            krok: c.stepId ?? null,
            tytul: c.title,
            poCo: c.why ?? null,
            poziom: 'podstawowy',
            krytyczny: false,
            odpowiada: 'inwestor',
            rodzaj: RODZAJ_WLASNEGO[c.kind ?? 'task'],
            przedZakryciem: false,
            najpozniejPrzed: null,
            listaKontrolna: null,
            wlasny: true,
            wycofany: false,
          },
          true,
        ),
      );
    }
  }
  for (const c of wlasne) {
    if (!idEtapow.has(c.stageId)) {
      znane.add(c.id);
      ostrzezenia.push({
        rodzaj: 'nieznany-etap-wlasnego',
        punktId: c.id,
        komunikat: `Punkt własny „${c.id}”: nieznany etap „${c.stageId}”.`,
      });
    }
  }
  for (const klucz of Object.keys(stan)) {
    if (!znane.has(klucz)) {
      ostrzezenia.push({
        rodzaj: 'nieznany-punkt',
        punktId: klucz,
        komunikat: `Stan dotyczy nieznanego punktu „${klucz}” (usunięty z danych?).`,
      });
    }
  }
  return { procedura, punkty, wycofane, ostrzezenia };
}

export interface Postep {
  zrobione: number;
  obowiazujace: number;
  pominiete: number;
  /** ⌊100 · zrobione / obowiązujące⌋; `null` (w interfejsie „—”), gdy nie ma obowiązujących. */
  procent: number | null;
}

function postep(zrobione: number, obowiazujace: number, pominiete: number): Postep {
  return {
    zrobione,
    obowiazujace,
    pominiete,
    procent: obowiazujace === 0 ? null : Math.floor((100 * zrobione) / obowiazujace),
  };
}

function licz(punkty: readonly PunktWidoku[]): Postep {
  let zrobione = 0;
  let obowiazujace = 0;
  let pominiete = 0;
  for (const p of punkty) {
    if (p.wycofany) continue;
    if (p.status === 'na') pominiete++;
    else if (p.obowiazuje) {
      obowiazujace++;
      if (p.status === 'done') zrobione++;
    }
  }
  return postep(zrobione, obowiazujace, pominiete);
}

/** Postęp jednego etapu. Pominięte („nie dotyczy”) są poza mianownikiem. */
export const postepEtapu = (widok: WidokList, etapId: string): Postep =>
  licz(widok.punkty.filter((p) => p.etapId === etapId));

/** Postęp całości: suma liczników wszystkich etapów (nie średnia procentów). */
export const postepCalosci = (widok: WidokList): Postep => licz(widok.punkty);

export type FiltrList = 'wszystkie' | 'do-zrobienia' | 'moje' | 'krytyczne' | 'przed-zakryciem';

/**
 * Filtr widoku. `do-zrobienia`, `moje`, `krytyczne` i `przed-zakryciem` dotyczą tylko punktów
 * obowiązujących i niezrobionych (`moje` i tak pokazuje własne i swoje do zrobienia).
 * `poziom` „prosty” ukrywa punkty zaawansowane — własne punkty zawsze są widoczne.
 */
export function filtruj(
  punkty: readonly PunktWidoku[],
  filtr: FiltrList,
  poziom: PoziomSzczegolow = 'pelny',
): PunktWidoku[] {
  const widoczne = punkty.filter(
    (p) => p.wlasny || poziom !== 'prosty' || p.poziom === 'podstawowy',
  );
  const doZrobienia = (p: PunktWidoku) => p.obowiazuje && p.status === 'todo';
  switch (filtr) {
    case 'wszystkie':
      return widoczne;
    case 'do-zrobienia':
      return widoczne.filter(doZrobienia);
    case 'moje':
      return widoczne.filter((p) => doZrobienia(p) && p.mine);
    case 'krytyczne':
      return widoczne.filter((p) => doZrobienia(p) && p.krytyczny);
    case 'przed-zakryciem':
      return widoczne.filter((p) => doZrobienia(p) && p.przedZakryciem);
  }
}

/** Termin kroku z planu budowy: faktyczny start (jeśli krok ruszył), inaczej plan; `null` bez planu. */
function terminKroku(h: Harmonogram | null, krokId: string | null): string | null {
  if (h === null || krokId === null) return null;
  const k = h.kroki.find((s) => s.id === krokId);
  return k === undefined ? null : (k.start ?? k.plan?.start ?? null);
}

export interface TerminPunktu {
  punktId: string;
  /** Data ISO terminu. */
  termin: string;
  /** `wlasny` — `due` z projektu; `najpozniej-przed` — start kroku z planu budowy. */
  zrodlo: 'wlasny' | 'najpozniej-przed';
  /** Dni do terminu (ujemne = po terminie). */
  dniDo: number;
  kategoria: 'zalegly' | 'dzis' | 'nadchodzacy';
}

/**
 * Terminy niezrobionych, obowiązujących punktów: własny `due` oraz „najpóźniej przed” (start kroku
 * z harmonogramu; brak planu → brak terminu). Punkt z oboma — wcześniejszy termin. Od najbliższego.
 */
export function terminyPunktow(
  widok: WidokList,
  harmonogram: Harmonogram | null,
  dzien: string,
): TerminPunktu[] {
  const wynik: TerminPunktu[] = [];
  for (const p of widok.punkty) {
    if (!p.obowiazuje || p.status !== 'todo') continue;
    const kandydaci: { termin: string; zrodlo: TerminPunktu['zrodlo'] }[] = [];
    if (p.due !== null) kandydaci.push({ termin: p.due, zrodlo: 'wlasny' });
    const t = terminKroku(harmonogram, p.najpozniejPrzed);
    if (t !== null) kandydaci.push({ termin: t, zrodlo: 'najpozniej-przed' });
    if (kandydaci.length === 0) continue;
    const najblizszy = kandydaci.reduce((a, b) => (b.termin < a.termin ? b : a));
    const dniDo = roznicaDni(dzien, najblizszy.termin);
    if (dniDo === null) continue;
    wynik.push({
      punktId: p.id,
      ...najblizszy,
      dniDo,
      kategoria: dniDo < 0 ? 'zalegly' : dniDo === 0 ? 'dzis' : 'nadchodzacy',
    });
  }
  return wynik.sort(
    (a, b) => a.termin.localeCompare(b.termin) || a.punktId.localeCompare(b.punktId),
  );
}

export type PowodCoTeraz = 'zalegly' | 'pilna-decyzja' | 'krytyczny' | 'kolejny';

export interface PozycjaCoTeraz {
  punkt: PunktWidoku;
  powod: PowodCoTeraz;
  termin: string | null;
}

export interface OpcjeCoTeraz {
  /** Tylko punkty „moje” (preferencja/filtr). */
  tylkoMoje?: boolean;
  poziom?: PoziomSzczegolow;
  limit?: number;
}

/**
 * „Co teraz” (ADR-049 p. 12): zaległe `due` (i terminy „najpóźniej przed” po dacie) →
 * decyzje pilne (termin kroku ≤ `DNI_PILNEJ_DECYZJI` dni) → punkty krytyczne → kolejność danych,
 * w etapie bieżącym: etap kroku „w toku” z harmonogramu, inaczej pierwszy etap procesu poniżej
 * 100 % (etapy tylko list — dopiero gdy procesowe są zrobione). Najwyżej `limit` (3) pozycji.
 * Wyjątek: jedno miejsce (ostatnie) zajmuje pierwszy krytyczny, niezrobiony i obowiązujący punkt etapów
 * przygotowania — etapów `lista` stojących w indeksie przed pierwszym etapem procesu (dziś `finanse`).
 */
export function coTeraz(
  listy: readonly ListaEtapu[],
  widok: WidokList,
  proces: Proces,
  harmonogram: Harmonogram | null,
  dzien: string,
  opcje: OpcjeCoTeraz = {},
): PozycjaCoTeraz[] {
  const limit = opcje.limit ?? LIMIT_CO_TERAZ;
  const kandydaci = filtruj(
    widok.punkty,
    opcje.tylkoMoje === true ? 'moje' : 'do-zrobienia',
    opcje.poziom,
  );
  if (kandydaci.length === 0 || limit <= 0) return [];
  const terminy = new Map(terminyPunktow(widok, harmonogram, dzien).map((t) => [t.punktId, t]));

  const procesowe = new Set(proces.etapy.map((e) => e.id));
  const kolejnoscEtapow = [
    ...listy.filter((l) => procesowe.has(l.etap)),
    ...listy.filter((l) => !procesowe.has(l.etap)),
  ].map((l) => l.etap);
  const etapyZKandydatem = new Set(kandydaci.map((p) => p.etapId));
  let biezacy: string | undefined;
  const wToku = harmonogram?.kroki.find(
    (k) => k.status === 'doing' && etapyZKandydatem.has(k.etapId),
  );
  if (wToku !== undefined) biezacy = wToku.etapId;
  else {
    biezacy = kolejnoscEtapow.find((e) => {
      const p = postepEtapu(widok, e);
      return p.procent !== null && p.procent < 100 && etapyZKandydatem.has(e);
    });
  }

  const wynik: PozycjaCoTeraz[] = [];
  const uzyte = new Set<string>();
  const dodaj = (punkty: PunktWidoku[], powod: PowodCoTeraz) => {
    for (const p of punkty) {
      if (wynik.length >= limit) return;
      if (uzyte.has(p.id)) continue;
      uzyte.add(p.id);
      wynik.push({ punkt: p, powod, termin: terminy.get(p.id)?.termin ?? null });
    }
  };
  const poTerminie = (a: PunktWidoku, b: PunktWidoku) =>
    (terminy.get(a.id)?.termin ?? '').localeCompare(terminy.get(b.id)?.termin ?? '') ||
    a.kolejnosc - b.kolejnosc;

  dodaj(
    kandydaci.filter((p) => terminy.get(p.id)?.kategoria === 'zalegly').sort(poTerminie),
    'zalegly',
  );
  dodaj(
    kandydaci
      .filter((p) => {
        const t = terminy.get(p.id);
        return (
          p.rodzaj === 'decyzja' &&
          t?.zrodlo === 'najpozniej-przed' &&
          t.dniDo >= 0 &&
          t.dniDo <= DNI_PILNEJ_DECYZJI
        );
      })
      .sort(poTerminie),
    'pilna-decyzja',
  );
  const wEtapie = kandydaci.filter((p) => p.etapId === biezacy);
  dodaj(
    wEtapie.filter((p) => p.krytyczny),
    'krytyczny',
  );
  dodaj(wEtapie, 'kolejny');

  // Miejsce na krytyczny punkt przygotowania (E21-08b): etap `lista` stojący w indeksie przed pierwszym
  // etapem procesu (dziś `finanse`) — reguła z kolejności danych, nie z id. Zajmuje ostatnie miejsce
  // (po zaległych i pilnych), o ile limit ≥ 2 i taki punkt jeszcze nie trafił do wyniku.
  const poczatekProcesu = listy.findIndex((l) => procesowe.has(l.etap));
  const przygotowanie = new Set(
    listy.slice(0, poczatekProcesu < 0 ? 0 : poczatekProcesu).map((l) => l.etap),
  );
  const przygotowawczy = kandydaci
    .filter((p) => przygotowanie.has(p.etapId) && p.krytyczny)
    .sort((a, b) => a.kolejnosc - b.kolejnosc)[0];
  if (przygotowawczy !== undefined && limit >= 2 && !uzyte.has(przygotowawczy.id)) {
    wynik.splice(limit - 1);
    wynik.push({
      punkt: przygotowawczy,
      powod: terminy.get(przygotowawczy.id)?.kategoria === 'zalegly' ? 'zalegly' : 'krytyczny',
      termin: terminy.get(przygotowawczy.id)?.termin ?? null,
    });
  }
  return wynik;
}

/**
 * Propozycja zamknięcia kroku: wszystkie obowiązujące punkty kroku są zrobione (i jest ich ≥ 1),
 * a jest co najmniej jeden niepominięty — wtedy interfejs może zaproponować „Oznacz krok jako zrobiony”.
 */
export function propozycjaZamknieciaKroku(widok: WidokList, krokId: string): boolean {
  const punkty = widok.punkty.filter((p) => p.krok === krokId && p.obowiazuje);
  return punkty.length > 0 && punkty.every((p) => p.status === 'done');
}
