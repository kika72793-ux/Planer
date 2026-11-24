import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type ReactNode,
} from 'react';
import { harmonogram, type OpcjeHarmonogramu } from '@/budowa/harmonogram';
import type { ListaEtapu } from '@/budowa/listy';
import type { Proces } from '@/budowa/proces';
import { budzet } from '@/koszty/budzet';
import {
  csvFinansow,
  harmonogramRzeczowoFinansowy,
  kompletnoscTranszy,
  propozycjaTransz,
  rataInformacyjna,
  wplywZmian,
} from '@/koszty/finanse';
import type { Kosztorys } from '@/koszty/kosztorys';
import { formatujKwote, parsujKwote } from '@/koszty/kwoty';
import {
  kosztStanu,
  porownajZeWskaznikiem,
  wczytajWskazniki,
  type DaneStanowBudowy,
  type DaneWskaznikow,
} from '@/koszty/wskazniki';
import type {
  Operacja,
  OperacjaPojedyncza,
  Projekt,
  Transza,
  ZmianaZakresu,
} from '@/projekt/schemat';
import { wskaznikiProjektu } from '@/reguly/wskazniki';
import { Przycisk } from '@/ui/Przycisk';
import { pobierzPlik } from '@/ui/Udostepnij';
import { zMinusem } from '@/ui/minus';
import { odmien } from '@/wspolne/liczebniki';
import { wczytajDaneList } from './daneList';
import {
  brakiTranszy,
  DOPISEK_RATY,
  noweIdTranszy,
  noweIdZmiany,
  parsujRoznice,
  zDowodem,
  zWymaganiem,
  ZASTRZEZENIE_FINANSOW,
} from './finanseUi';
import { dataPl } from './dataPl';
import { funkcjaWlaczona } from './funkcje';
import { projektDoPliku } from './infoProjektu';
import { useMagazyn, useProjekt } from './kontekst';
import { kwotaDoEdycji, nazwaPlikuCsv, opisBleduKosztorysu } from './kosztorysUi';
import { Potwierdzenie } from './Potwierdzenie';
import { useOpcjeHarmonogramu } from './przerwyDane';
import { Miniatura, Podglad, zdjecia } from './ZdjeciaUi';
import { PrzyciskPomocy } from './PrzyciskPomocy';

const DOTYK = 'max-sm:min-h-11 max-sm:min-w-11';
const POLE =
  'min-w-0 rounded-pole border border-obramowanie-mocne bg-powierzchnia px-2 py-1 max-sm:min-h-11';
const MAKS_OPCJI = 100;
const MAKS_ZDJEC_ZMIANY = 4;

const NAZWA_STATUSU: Record<ZmianaZakresu['status'], string> = {
  proposed: 'Proponowana',
  accepted: 'Przyjęta',
  rejected: 'Odrzucona',
};
const NAZWA_RODZAJU: Record<ZmianaZakresu['kind'], string> = {
  annex: 'Aneks',
  scope: 'Zmiana zakresu',
};

function Pole({ id, etykieta, children }: { id: string; etykieta: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <label htmlFor={id} className="text-xs text-tekst-slaby">
        {etykieta}
      </label>
      {children}
    </div>
  );
}

interface Opcja {
  id: string;
  etykieta: string;
}

/** Wybór elementów z listy pól wyboru; zaznaczone, których już nie ma w opcjach, zostają do odpięcia. */
function WyborId({
  etykieta,
  opcje,
  wybrane,
  naZmiane,
  pusty,
  usuniety = 'usunięty z projektu',
}: {
  etykieta: string;
  opcje: readonly Opcja[];
  wybrane: readonly string[];
  naZmiane: (ids: string[]) => void;
  pusty: string;
  /** Opis pozycji, której już nie ma w projekcie (zamiast surowego identyfikatora). */
  usuniety?: string;
}) {
  const [filtr, ustawFiltr] = useState('');
  const idFiltra = useId();
  const znane = new Set(opcje.map((o) => o.id));
  const brakujace: Opcja[] = wybrane
    .filter((id) => !znane.has(id))
    .map((id) => ({ id, etykieta: usuniety }));
  // Usunięte z projektu i zaznaczone na początku — przy długiej liście nie giną poza limitem.
  const zaznaczone = [...brakujace, ...opcje.filter((o) => wybrane.includes(o.id))];
  const reszta = opcje.filter((o) => !wybrane.includes(o.id));
  const szukane = filtr.trim().toLocaleLowerCase('pl');
  const pasujace =
    szukane === ''
      ? reszta
      : reszta.filter((o) => o.etykieta.toLocaleLowerCase('pl').includes(szukane));
  const wszystkie: Opcja[] = [...zaznaczone, ...pasujace];
  const przelacz = (id: string) =>
    naZmiane(wybrane.includes(id) ? wybrane.filter((x) => x !== id) : [...wybrane, id]);
  return (
    <fieldset className="min-w-0 rounded-pole border border-obramowanie p-2">
      <legend className="px-1 text-xs text-tekst-slaby">{etykieta}</legend>
      {opcje.length + brakujace.length === 0 && <p className="text-xs text-tekst-slaby">{pusty}</p>}
      {opcje.length > 12 && (
        <div className="mb-1 flex flex-col gap-1">
          <label htmlFor={idFiltra} className="text-xs text-tekst-slaby">
            Szukaj: {etykieta}
          </label>
          <input
            id={idFiltra}
            type="search"
            autoComplete="off"
            value={filtr}
            onChange={(e) => ustawFiltr(e.target.value)}
            className="min-w-0 rounded-pole border border-obramowanie-mocne bg-powierzchnia px-2 py-1 text-sm max-sm:min-h-11"
          />
        </div>
      )}
      <ul className="flex max-h-48 flex-col gap-1 overflow-y-auto">
        {wszystkie.slice(0, MAKS_OPCJI).map((o) => (
          <li key={o.id}>
            <label className="flex items-start gap-2 text-sm max-sm:min-h-11 max-sm:items-center">
              <input
                type="checkbox"
                checked={wybrane.includes(o.id)}
                onChange={() => przelacz(o.id)}
                className="mt-0.5 size-4 shrink-0"
              />
              <span className="min-w-0 break-words">{o.etykieta}</span>
            </label>
          </li>
        ))}
      </ul>
      {szukane !== '' && pasujace.length === 0 && (
        <p className="mt-1 text-xs text-tekst-slaby">Brak pasujących pozycji.</p>
      )}
      {wszystkie.length > MAKS_OPCJI && (
        <p className="mt-1 text-xs text-tekst-slaby">
          Pokazano {MAKS_OPCJI} pierwszych — zawęź wyszukiwaniem.
        </p>
      )}
    </fieldset>
  );
}

/** Dane doczytywane osobno: listy (nazwy punktów) i wskaźniki z propozycją transz — błąd nie blokuje panelu. */
function useDaneDodatkowe(etapy: readonly string[]) {
  const [listy, ustawListy] = useState<ListaEtapu[] | null>(null);
  const [wskazniki, ustawWskazniki] = useState<{
    wskazniki: DaneWskaznikow;
    stany: DaneStanowBudowy;
  } | null>(null);
  const klucz = etapy.join('|');
  useEffect(() => {
    let zywy = true;
    void wczytajDaneList().then((w) => zywy && ustawListy(w.ok ? w.wartosc.listy : null));
    const e2e =
      import.meta.env.MODE === 'e2e'
        ? (window as unknown as { __PLANER_WSKAZNIKI__?: [unknown, unknown] }).__PLANER_WSKAZNIKI__
        : undefined;
    void wczytajWskazniki(
      () => (e2e ? Promise.resolve(e2e[0]) : import('@dane/ceny/wskazniki.json')),
      () => (e2e ? Promise.resolve(e2e[1]) : import('@dane/ceny/stany-budowy.json')),
      klucz === '' ? undefined : klucz.split('|'),
    ).then((w) => zywy && ustawWskazniki(w.ok ? w.wartosc : null));
    return () => {
      zywy = false;
    };
  }, [klucz]);
  return { listy, wskazniki };
}

/**
 * Budżet i transze z kompletnością dowodów dla raportu postępu „dla banku” (E22-08d) — te same
 * liczby co panel; kosztorys z `kosztorysProjektu` (leniwie, bez własnych kawałków modułów kosztorysu).
 */
export async function finanseRaportu(
  projekt: Projekt,
  listy: readonly ListaEtapu[],
  dzis: string,
  opcjeH: Pick<OpcjeHarmonogramu, 'przerwy'>,
) {
  const k = await import('./PanelKosztorysu').then((m) => m.kosztorysProjektu(projekt, dzis));
  if (k === null) throw new Error('kosztorys');
  const h = harmonogram(k.proces, projekt, dzis, opcjeH);
  const b = budzet(k.kosztorys, projekt, k.proces, h);
  const transze = projekt.costs?.tranches ?? [];
  return {
    budzet: b,
    transze: harmonogramRzeczowoFinansowy(k.kosztorys, b, h, projekt, dzis).map((wiersz) => {
      const t = transze.find((x) => x.id === wiersz.id);
      return { wiersz, kompletnosc: t ? kompletnoscTranszy(t, projekt, listy) : null };
    }),
  };
}

interface FormTranszy {
  id: string | null;
  nazwa: string;
  etapy: string[];
  kwota: string;
  planOn: string;
  paidOn: string;
}
const PUSTA_TRANSZA: FormTranszy = {
  id: null,
  nazwa: '',
  etapy: [],
  kwota: '',
  planOn: '',
  paidOn: '',
};

interface FormZmiany {
  id: string | null;
  data: string;
  rodzaj: ZmianaZakresu['kind'];
  tytul: string;
  etap: string;
  wykonawca: string;
  roznica: string;
  status: ZmianaZakresu['status'];
  zdjecia: string[];
  uwagi: string;
}

/**
 * Panel „Finanse budowy” (E22-03b, ADR-051 p. 2–7): transze kredytu z harmonogramem rzeczowo-finansowym
 * i dowodami, rata informacyjna (bez oprocentowania), rejestr zmian zakresu (aneksy) z sumą wpływu,
 * CSV i — gdy są dane — porównanie ze wskaźnikiem. Czyta projekt i wysyła operacje; budżet, tabela
 * i eksporty kosztorysu nie uwzględniają transz ani zmian. Leniwy kawałek zakładki „Finanse”.
 */
export function PanelFinansow({
  kosztorys,
  proces,
  dzis,
  cennikId,
}: {
  kosztorys: Kosztorys;
  proces: Proces;
  dzis: string;
  cennikId: string;
}) {
  const magazyn = useMagazyn();
  const projekt = useProjekt((s) => s.historia.projekt);
  const costs = projekt.costs;
  const id = useId();
  const finanse = funkcjaWlaczona('finanse-budowy');
  const zmianyWl = funkcjaWlaczona('zmiany');
  const etapy = useMemo(() => proces.etapy.filter((e) => e.wycofany !== true), [proces]);
  const nazwaEtapu = (e: string) => etapy.find((x) => x.id === e)?.nazwa ?? e;
  const { listy, wskazniki } = useDaneDodatkowe(etapy.map((e) => e.id));

  const [blad, ustawBlad] = useState<string | null>(null);
  const [formT, ustawFormT] = useState<FormTranszy>(PUSTA_TRANSZA);
  const [formOtwarty, ustawFormOtwarty] = useState(false);
  const [dowody, ustawDowody] = useState<string | null>(null);
  const [tylkoFaktury, ustawTylkoFaktury] = useState(true);
  const [rata, ustawRate] = useState<string | null>(null);
  const [zmiana, ustawZmiane] = useState<FormZmiany | null>(null);
  const [wysyla, ustawWysyla] = useState(false);
  const [podglad, ustawPodglad] = useState<string | null>(null);
  const [rodo, ustawRodo] = useState(false);
  const [stanCsv, ustawStanCsv] = useState<string | null>(null);
  const plikZdjecia = useRef<HTMLInputElement>(null);

  const opcjeH = useOpcjeHarmonogramu(proces, projekt);
  const h = useMemo(
    () => harmonogram(proces, projekt, dzis, opcjeH),
    [proces, projekt, dzis, opcjeH],
  );
  const b = useMemo(() => budzet(kosztorys, projekt, proces, h), [kosztorys, projekt, proces, h]);
  const transze = useMemo(() => costs?.tranches ?? [], [costs?.tranches]);
  const zmiany = useMemo(() => costs?.changes ?? [], [costs?.changes]);
  const hrf = useMemo(
    () => harmonogramRzeczowoFinansowy(kosztorys, b, h, projekt, dzis),
    [kosztorys, b, h, projekt, dzis],
  );
  const kompletnosc = useMemo(
    () => new Map(transze.map((t) => [t.id, kompletnoscTranszy(t, projekt, listy)])),
    [transze, projekt, listy],
  );
  const rataInf = rataInformacyjna(costs?.loan, transze, dzis);
  const wplyw = useMemo(() => wplywZmian(zmiany), [zmiany]);
  const propozycje = useMemo(
    () => (wskazniki ? propozycjaTransz(wskazniki.stany, proces) : []),
    [wskazniki, proces],
  );

  const wykonawcy = projekt.construction?.contractors ?? [];
  const nazwaWykonawcy = (w: string) => wykonawcy.find((x) => x.id === w)?.name ?? w;
  const punkty = useMemo(() => {
    const m = new Map<string, string>();
    for (const l of listy ?? []) for (const p of l.punkty) m.set(p.id, p.tytul);
    for (const p of projekt.checks?.custom ?? []) m.set(p.id, p.title);
    return m;
  }, [listy, projekt.checks?.custom]);
  const nazwaPunktu = (p: string) => punkty.get(p) ?? p;

  const sprobuj = (op: Operacja): string | null => {
    const w = magazyn.getState().sprobuj(op);
    return w.ok ? null : opisBleduKosztorysu(w.blad);
  };
  const wykonaj = (op: Operacja): boolean => {
    const e = sprobuj(op);
    ustawBlad(e);
    return e === null;
  };
  /** Bez kosztorysu pierwsza zmiana finansowa tworzy go w tej samej operacji (jedno „Cofnij”). */
  const zKosztorysem = (op: OperacjaPojedyncza): Operacja =>
    costs
      ? op
      : {
          type: 'batch',
          ops: [{ type: 'setCostPlan', plan: { priceSetId: cennikId, region: 'PL' } }, op],
        };
  const zapiszTranszeOp = (t: Transza) => wykonaj(zKosztorysem({ type: 'setTranche', tranche: t }));

  /* ——— transze ——— */
  const zapiszFormularzTranszy = () => {
    const nazwa = formT.nazwa.trim();
    if (nazwa === '') return ustawBlad('Wpisz nazwę transzy.');
    if (formT.etapy.length === 0) return ustawBlad('Wybierz co najmniej jeden etap transzy.');
    const kwota = parsujKwote(formT.kwota);
    if (!kwota.ok) return ustawBlad(kwota.blad);
    if (kwota.wartosc < 1) return ustawBlad('Kwota transzy musi być większa od zera.');
    const stara = transze.find((t) => t.id === formT.id);
    const { planOn: _p, paidOn: _w, ...reszta } = stara ?? ({} as Partial<Transza>);
    const t = {
      ...reszta,
      id: stara?.id ?? noweIdTranszy(transze),
      name: nazwa,
      stages: formT.etapy,
      amount: kwota.wartosc,
      ...(formT.planOn === '' ? {} : { planOn: formT.planOn }),
      ...(formT.paidOn === '' ? {} : { paidOn: formT.paidOn }),
    } as Transza;
    if (zapiszTranszeOp(t)) {
      ustawFormT(PUSTA_TRANSZA);
      ustawFormOtwarty(false);
    }
  };
  const edytujTranszeForm = (t: Transza) => {
    ustawFormT({
      id: t.id,
      nazwa: t.name,
      etapy: [...t.stages],
      kwota: kwotaDoEdycji(t.amount),
      planOn: t.planOn ?? '',
      paidOn: t.paidOn ?? '',
    });
    ustawFormOtwarty(true);
  };

  /* ——— opcje dowodów ——— */
  const opcjeWydatkow = (t: Transza): Opcja[] => {
    const wybrane = new Set(t.evidence?.expenses ?? []);
    return (costs?.expenses ?? [])
      .filter((w) => wybrane.has(w.id) || !tylkoFaktury || w.document?.kind === 'invoice')
      .sort(
        (a, c) =>
          Number(t.stages.includes(c.stageId)) - Number(t.stages.includes(a.stageId)) ||
          (a.date < c.date ? 1 : a.date > c.date ? -1 : 0),
      )
      .map((w) => ({
        id: w.id,
        etykieta: `${w.document?.kind === 'invoice' ? `Faktura ${w.document.number ?? ''}`.trim() : 'Wydatek'} · ${w.date} · ${w.description} · ${formatujKwote(w.amount)}`,
      }));
  };
  const opcjeZdjec = (): Opcja[] => {
    const m = new Map<string, string>();
    const dodaj = (f: string, zrodlo: string) => {
      if (!m.has(f)) m.set(f, zrodlo);
    };
    for (const w of costs?.expenses ?? [])
      for (const f of w.photos) dodaj(f, `skan wydatku: ${w.description}`);
    for (const w of projekt.construction?.journal ?? [])
      for (const f of w.photos) dodaj(f, `notatnik ${w.date}`);
    for (const z of zmiany) for (const f of z.photos ?? []) dodaj(f, `zmiana: ${z.title}`);
    for (const s of Object.values(projekt.checks?.state ?? {}))
      for (const f of [...(s.photos ?? []), ...(s.coveredPhotos ?? [])])
        dodaj(f, 'lista kontrolna');
    return [...m].map(([zid, zrodlo]) => ({
      id: zid,
      etykieta: `Zdjęcie …${zid.slice(-6)} — ${zrodlo}`,
    }));
  };
  const opcjePunktow = (t: Transza): Opcja[] => {
    const wlasne = (projekt.checks?.custom ?? []).map((p) => ({ id: p.id, etykieta: p.title }));
    const zList = (listy ?? [])
      .filter((l) => t.stages.includes(l.etap))
      .flatMap((l) => l.punkty.map((p) => ({ id: p.id, etykieta: p.tytul })));
    return [...zList, ...wlasne];
  };
  const opcjeWpisow = (): Opcja[] =>
    [...(projekt.construction?.journal ?? [])]
      .sort((a, c) => (a.date < c.date ? 1 : a.date > c.date ? -1 : 0))
      .map((w) => ({ id: w.id, etykieta: `${w.date} · ${w.text.slice(0, 80)}` }));

  /* ——— rata ——— */
  const zapiszRate = () => {
    const w = parsujKwote(rata ?? '');
    if (!w.ok) return ustawBlad(w.blad);
    if (w.wartosc < 1) return ustawBlad('Rata musi być większa od zera.');
    if (
      wykonaj(zKosztorysem({ type: 'setLoan', loan: { ...costs?.loan, installment: w.wartosc } }))
    )
      ustawRate(null);
  };

  /* ——— zmiany zakresu ——— */
  const nowaZmiana = (): FormZmiany => ({
    id: null,
    data: dzis,
    rodzaj: 'annex',
    tytul: '',
    etap: '',
    wykonawca: '',
    roznica: '',
    status: 'proposed',
    zdjecia: [],
    uwagi: '',
  });
  const zapiszZmiane = () => {
    if (!zmiana) return;
    const tytul = zmiana.tytul.trim();
    if (tytul === '') return ustawBlad('Wpisz tytuł zmiany.');
    const r = parsujRoznice(zmiana.roznica);
    if (!r.ok) return ustawBlad(r.blad);
    const uwagi = zmiana.uwagi.trim();
    const z: ZmianaZakresu = {
      id: zmiana.id ?? noweIdZmiany(zmiany),
      date: zmiana.data,
      kind: zmiana.rodzaj,
      title: tytul,
      ...(zmiana.etap === '' ? {} : { stageId: zmiana.etap }),
      ...(zmiana.wykonawca === '' ? {} : { contractorId: zmiana.wykonawca }),
      delta: r.wartosc,
      status: zmiana.status,
      ...(zmiana.zdjecia.length > 0 ? { photos: zmiana.zdjecia } : {}),
      ...(uwagi === '' ? {} : { notes: uwagi }),
    };
    if (wykonaj(zKosztorysem({ type: 'setScopeChange', change: z }))) ustawZmiane(null);
  };
  const dodajZdjeciaZmiany = async (e: ChangeEvent<HTMLInputElement>) => {
    const wybrane = [...(e.target.files ?? [])];
    e.target.value = '';
    if (!zmiana || wybrane.length === 0) return;
    const miejsce = Math.max(0, MAKS_ZDJEC_ZMIANY - zmiana.zdjecia.length);
    const pliki = wybrane.slice(0, miejsce);
    const limit =
      wybrane.length > pliki.length
        ? `Zmiana może mieć najwyżej ${MAKS_ZDJEC_ZMIANY} zdjęcia — pominięto ${wybrane.length - pliki.length}.`
        : null;
    if (pliki.length === 0) return ustawBlad(limit);
    ustawWysyla(true);
    const m = await zdjecia();
    void m.zadajTrwalosc();
    const nowe: string[] = [];
    let bladZdjecia: string | null = null;
    for (const p of pliki) {
      const w = await m.dodajZdjecie(p);
      if (w.ok) nowe.push(w.wartosc.id);
      else bladZdjecia = w.blad;
    }
    ustawWysyla(false);
    ustawBlad(bladZdjecia ?? limit);
    if (nowe.length > 0) ustawZmiane((f) => (f ? { ...f, zdjecia: [...f.zdjecia, ...nowe] } : f));
  };

  /* ——— CSV ——— */
  const pobierzCsv = () => {
    ustawRodo(false);
    const tekst = csvFinansow(
      { wiersze: hrf, kompletnosc, rata: rataInf, zmiany: zmianyWl ? zmiany : [] },
      {
        nazwyEtapow: Object.fromEntries(proces.etapy.map((e) => [e.id, e.nazwa])),
        nazwyWykonawcow: Object.fromEntries(wykonawcy.map((w) => [w.id, w.name])),
      },
    );
    const plik = new File([tekst], nazwaPlikuCsv('finanse', projektDoPliku(projekt), dzis), {
      type: 'text/csv;charset=utf-8',
    });
    pobierzPlik(plik);
    ustawStanCsv(`Zapisano ${plik.name}.`);
  };

  /* ——— porównanie ze wskaźnikami (tylko z danymi) ——— */
  const porownania = useMemo(() => {
    if (!wskazniki || !funkcjaWlaczona('wskazniki')) return [];
    const powierzchnie = wskaznikiProjektu(projekt);
    return wskazniki.wskazniki.wskazniki.flatMap((w) => {
      const koszt = kosztStanu(b, wskazniki.stany, w.stan, 'plan');
      if (koszt === null) return [];
      const p = porownajZeWskaznikiem(
        koszt,
        w.podstawa === 'zabudowy' ? powierzchnie.powierzchniaZabudowy : null,
        w,
        dzis,
      );
      const stan = wskazniki.stany.stany.find((s) => s.id === w.stan);
      return p ? [{ w, p, koszt, nazwa: stan?.nazwa ?? w.stan }] : [];
    });
  }, [wskazniki, projekt, b, dzis]);

  const hrfWg = new Map(hrf.map((w) => [w.id, w]));
  const idTytulu = `${id}-tytul`;

  return (
    <section aria-labelledby={idTytulu} data-testid="finanse-budowy">
      <div className="mb-1 flex flex-wrap items-center gap-2">
        <h3 id={idTytulu} className="mr-auto font-semibold">
          Finanse budowy
        </h3>
        <PrzyciskPomocy panel="finanse" tytul="Finanse budowy" />
      </div>
      <p className="mb-3 text-xs text-tekst-slaby" data-testid="zastrzezenie-finansow">
        {ZASTRZEZENIE_FINANSOW} Suma w zakładce „Kosztorys” nie uwzględnia transz ani zmian.
      </p>
      {blad && (
        <p role="alert" className="mb-2 text-sm text-blad" data-testid="blad-finansow">
          {blad}
        </p>
      )}

      {finanse && (
        <section aria-label="Transze kredytu" className="mb-4" data-testid="transze">
          <h4 className="mb-2 text-sm font-semibold">Transze kredytu</h4>
          {transze.length === 0 && (
            <p className="mb-2 text-sm text-tekst-slaby">
              Nie masz jeszcze transz. Dodaj transzę z propozycji albo ręcznie — kwoty wpisujesz
              sam, planer ich nie podpowiada.
            </p>
          )}
          <ul className="flex flex-col gap-2">
            {transze.map((t) => {
              const w = hrfWg.get(t.id);
              const k = kompletnosc.get(t.id);
              const braki = k ? brakiTranszy(k, nazwaPunktu) : [];
              const otwarte = dowody === t.id;
              return (
                <li
                  key={t.id}
                  className="rounded-pole border border-obramowanie p-2"
                  data-testid="transza"
                  data-id={t.id}
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <h5 className="mr-auto min-w-0 break-words text-sm font-semibold">{t.name}</h5>
                    <Przycisk rozmiar="xs" className={DOTYK} onClick={() => edytujTranszeForm(t)}>
                      Edytuj
                    </Przycisk>
                    <Przycisk
                      rozmiar="xs"
                      className={DOTYK}
                      aria-label={`Usuń transzę ${t.name}`}
                      onClick={() => wykonaj({ type: 'removeTranche', id: t.id })}
                    >
                      Usuń
                    </Przycisk>
                  </div>
                  <p className="text-xs text-tekst-slaby">{t.stages.map(nazwaEtapu).join(', ')}</p>
                  <dl className="mt-1 grid grid-cols-1 gap-x-3 gap-y-0.5 text-sm sm:grid-cols-[1fr_auto]">
                    <dt>Kwota transzy</dt>
                    <dd className="tabular-nums" data-testid="kwota-transzy" data-gr={t.amount}>
                      {formatujKwote(t.amount)}
                    </dd>
                    <dt>Plan kosztu etapów</dt>
                    <dd
                      className="tabular-nums"
                      data-testid="plan-kosztu"
                      data-gr={w?.planKosztuGr ?? ''}
                    >
                      {w?.planKosztuGr === null || w?.planKosztuGr === undefined
                        ? 'brak planu'
                        : formatujKwote(w.planKosztuGr)}
                    </dd>
                    <dt>Wydatki do dnia {dataPl(dzis)}</dt>
                    <dd
                      className="tabular-nums"
                      data-testid="wydatki-transzy"
                      data-gr={w?.wydatkiDoDniaGr ?? 0}
                    >
                      {formatujKwote(w?.wydatkiDoDniaGr ?? 0)}
                    </dd>
                    <dt>
                      {(w?.roznicaGr ?? 0) > 0 ? 'Wydano ponad transzę' : 'Zostało z transzy'}
                    </dt>
                    <dd
                      className="tabular-nums"
                      data-testid="roznica-transzy"
                      data-gr={w?.roznicaGr ?? 0}
                    >
                      {formatujKwote(Math.abs(w?.roznicaGr ?? 0))}
                    </dd>
                    <dt>Data planu</dt>
                    <dd data-testid="data-planu">
                      {w?.dataPlanu ? dataPl(w.dataPlanu) : 'brak'}
                      {w?.zrodloDaty === 'harmonogram' ? ' (z harmonogramu)' : ''}
                    </dd>
                    <dt>Wypłata</dt>
                    <dd>{t.paidOn ? dataPl(t.paidOn) : 'jeszcze nie'}</dd>
                  </dl>
                  {w?.niepelny && (
                    <p className="text-xs text-ostrzezenie">
                      Suma niepełna: kwota poza zakresem obliczeń albo wydatek bez stawki VAT.
                    </p>
                  )}
                  {k && (
                    <div
                      className="mt-1 text-sm"
                      data-testid="braki-transzy"
                      data-komplet={k.komplet}
                      data-faktury={k.brakuje.faktury}
                      data-zdjecia={k.brakuje.zdjecia}
                      data-wpisy={k.brakuje.wpisy}
                      data-punkty={k.brakuje.punkty.join(' ')}
                    >
                      {braki.length > 0 && <p>Do wniosku o transzę brakuje: {braki.join('; ')}.</p>}
                      {braki.length === 0 && k.komplet && <p>Dowody kompletne.</p>}
                      {k.usuniete.length > 0 && (
                        <p className="text-ostrzezenie">
                          Dowody usunięte z projektu: {k.usuniete.length}. Odepnij je w „Dowody i
                          wymagania” albo dodaj ponownie.
                        </p>
                      )}
                    </div>
                  )}
                  <Przycisk
                    rozmiar="xs"
                    className={`mt-2 ${DOTYK}`}
                    aria-expanded={otwarte}
                    onClick={() => ustawDowody(otwarte ? null : t.id)}
                  >
                    Dowody i wymagania
                  </Przycisk>
                  {otwarte && (
                    <div className="mt-2 flex flex-col gap-2" data-testid="dowody-transzy">
                      <p className="text-xs text-tekst-slaby">
                        „Wymagane” to to, czego oczekujesz do wniosku o transzę (np. bank albo
                        inspektor). „Dowody” to to, co do tej transzy dołączasz. Brak dowodów do
                        wymaganej liczby pokazujemy jako „brakuje”.
                      </p>
                      <div className="grid grid-cols-1 gap-2 min-[420px]:grid-cols-3">
                        {(
                          [
                            ['invoices', 'Wymagane faktury'],
                            ['photos', 'Wymagane zdjęcia'],
                            ['journal', 'Wymagane wpisy notatnika'],
                          ] as const
                        ).map(([pole, nazwa]) => (
                          <Pole key={pole} id={`${id}-${t.id}-${pole}`} etykieta={nazwa}>
                            <input
                              id={`${id}-${t.id}-${pole}`}
                              inputMode="numeric"
                              className={POLE}
                              defaultValue={t.required?.[pole] ?? 0}
                              onBlur={(e) => {
                                const n = Number(e.target.value.trim());
                                if (!Number.isInteger(n) || n < 0 || n > 50)
                                  return ustawBlad(
                                    'Wymagana liczba to liczba całkowita od 0 do 50.',
                                  );
                                if (n !== (t.required?.[pole] ?? 0))
                                  wykonaj({ type: 'setTranche', tranche: zWymaganiem(t, pole, n) });
                              }}
                            />
                          </Pole>
                        ))}
                      </div>
                      <WyborId
                        etykieta="Wymagane punkty list (muszą być odhaczone)"
                        usuniety="punkt usunięty z projektu"
                        opcje={opcjePunktow(t)}
                        wybrane={t.required?.checks ?? []}
                        pusty="Brak punktów dla etapów tej transzy."
                        naZmiane={(ids) =>
                          wykonaj({ type: 'setTranche', tranche: zWymaganiem(t, 'checks', ids) })
                        }
                      />
                      <label className="flex items-center gap-2 text-xs max-sm:min-h-11">
                        <input
                          type="checkbox"
                          checked={tylkoFaktury}
                          onChange={(e) => ustawTylkoFaktury(e.target.checked)}
                          className="size-4"
                        />
                        Wydatki: tylko faktury
                      </label>
                      <WyborId
                        etykieta="Dowody: wydatki i faktury"
                        usuniety="wydatek usunięty z projektu"
                        opcje={opcjeWydatkow(t)}
                        wybrane={t.evidence?.expenses ?? []}
                        pusty="Brak wydatków."
                        naZmiane={(ids) =>
                          wykonaj({ type: 'setTranche', tranche: zDowodem(t, 'expenses', ids) })
                        }
                      />
                      <WyborId
                        etykieta="Dowody: zdjęcia"
                        usuniety="zdjęcie usunięte z projektu"
                        opcje={opcjeZdjec()}
                        wybrane={t.evidence?.photos ?? []}
                        pusty="Brak zdjęć w projekcie."
                        naZmiane={(ids) =>
                          wykonaj({ type: 'setTranche', tranche: zDowodem(t, 'photos', ids) })
                        }
                      />
                      <WyborId
                        etykieta="Dowody: punkty list"
                        usuniety="punkt usunięty z projektu"
                        opcje={opcjePunktow(t)}
                        wybrane={t.evidence?.checks ?? []}
                        pusty="Brak punktów dla etapów tej transzy."
                        naZmiane={(ids) =>
                          wykonaj({ type: 'setTranche', tranche: zDowodem(t, 'checks', ids) })
                        }
                      />
                      <WyborId
                        etykieta="Dowody: wpisy notatnika"
                        usuniety="wpis usunięty z projektu"
                        opcje={opcjeWpisow()}
                        wybrane={t.evidence?.journal ?? []}
                        pusty="Brak wpisów notatnika."
                        naZmiane={(ids) =>
                          wykonaj({ type: 'setTranche', tranche: zDowodem(t, 'journal', ids) })
                        }
                      />
                    </div>
                  )}
                </li>
              );
            })}
          </ul>

          {!formOtwarty ? (
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <Przycisk
                wariant="podstawowy"
                className={DOTYK}
                onClick={() => {
                  ustawFormT(PUSTA_TRANSZA);
                  ustawFormOtwarty(true);
                }}
              >
                Dodaj transzę
              </Przycisk>
              {propozycje.map((p) => (
                <Przycisk
                  key={p.id}
                  className={DOTYK}
                  onClick={() => {
                    ustawFormT({ ...PUSTA_TRANSZA, nazwa: p.nazwa, etapy: p.etapy });
                    ustawFormOtwarty(true);
                  }}
                >
                  Z propozycji: {p.nazwa}
                </Przycisk>
              ))}
              {propozycje.length > 0 && (
                <p className="w-full text-xs text-tekst-slaby">
                  Podział etapów jest umowny — banki liczą inaczej. Propozycję poprawisz w
                  formularzu.
                </p>
              )}
            </div>
          ) : (
            <form
              aria-label={formT.id ? 'Edycja transzy' : 'Nowa transza'}
              className="mt-2 flex flex-col gap-2 rounded-pole border border-obramowanie p-2"
              data-testid="formularz-transzy"
              onSubmit={(e) => {
                e.preventDefault();
                zapiszFormularzTranszy();
              }}
            >
              <Pole id={`${id}-t-nazwa`} etykieta="Nazwa transzy">
                <input
                  id={`${id}-t-nazwa`}
                  value={formT.nazwa}
                  maxLength={120}
                  className={POLE}
                  onChange={(e) => ustawFormT({ ...formT, nazwa: e.target.value })}
                />
              </Pole>
              <fieldset className="rounded-pole border border-obramowanie p-2">
                <legend className="px-1 text-xs text-tekst-slaby">Etapy transzy</legend>
                <ul className="flex max-h-48 flex-col gap-1 overflow-y-auto">
                  {etapy.map((e) => (
                    <li key={e.id}>
                      <label className="flex items-center gap-2 text-sm max-sm:min-h-11">
                        <input
                          type="checkbox"
                          className="size-4"
                          checked={formT.etapy.includes(e.id)}
                          onChange={() =>
                            ustawFormT({
                              ...formT,
                              etapy: formT.etapy.includes(e.id)
                                ? formT.etapy.filter((x) => x !== e.id)
                                : [...formT.etapy, e.id],
                            })
                          }
                        />
                        {e.nazwa}
                      </label>
                    </li>
                  ))}
                </ul>
              </fieldset>
              <div className="grid grid-cols-1 gap-2 min-[420px]:grid-cols-3">
                <Pole id={`${id}-t-kwota`} etykieta="Kwota transzy (zł)">
                  <input
                    id={`${id}-t-kwota`}
                    inputMode="decimal"
                    value={formT.kwota}
                    className={POLE}
                    onChange={(e) => ustawFormT({ ...formT, kwota: e.target.value })}
                  />
                </Pole>
                <Pole id={`${id}-t-plan`} etykieta="Data planu">
                  <input
                    id={`${id}-t-plan`}
                    type="date"
                    value={formT.planOn}
                    className={POLE}
                    onChange={(e) => ustawFormT({ ...formT, planOn: e.target.value })}
                  />
                </Pole>
                <Pole id={`${id}-t-wyplata`} etykieta="Data wypłaty">
                  <input
                    id={`${id}-t-wyplata`}
                    type="date"
                    value={formT.paidOn}
                    className={POLE}
                    onChange={(e) => ustawFormT({ ...formT, paidOn: e.target.value })}
                  />
                </Pole>
              </div>
              <div className="flex flex-wrap gap-2">
                <Przycisk type="submit" wariant="podstawowy" className={DOTYK}>
                  {formT.id ? 'Zapisz transzę' : 'Dodaj transzę do projektu'}
                </Przycisk>
                <Przycisk
                  className={DOTYK}
                  onClick={() => {
                    ustawFormT(PUSTA_TRANSZA);
                    ustawFormOtwarty(false);
                    ustawBlad(null);
                  }}
                >
                  Anuluj
                </Przycisk>
              </div>
            </form>
          )}
        </section>
      )}

      {finanse && (
        <section aria-label="Rata kredytu" className="mb-4" data-testid="rata">
          <h4 className="mb-1 text-sm font-semibold">Rata kredytu (informacyjnie)</h4>
          {rata === null ? (
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span data-testid="rata-wpisana" data-gr={costs?.loan?.installment ?? ''}>
                {costs?.loan
                  ? `Rata miesięczna: ${formatujKwote(costs.loan.installment)}`
                  : 'Nie wpisano raty.'}
              </span>
              <Przycisk
                rozmiar="xs"
                className={DOTYK}
                onClick={() => ustawRate(costs?.loan ? kwotaDoEdycji(costs.loan.installment) : '')}
              >
                {costs?.loan ? 'Zmień ratę' : 'Wpisz ratę'}
              </Przycisk>
              {costs?.loan && (
                <Przycisk
                  rozmiar="xs"
                  className={DOTYK}
                  onClick={() => wykonaj({ type: 'setLoan', loan: null })}
                >
                  Usuń ratę
                </Przycisk>
              )}
            </div>
          ) : (
            <form
              className="flex flex-wrap items-end gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                zapiszRate();
              }}
            >
              <Pole id={`${id}-rata`} etykieta="Rata miesięczna (zł) — wpisz kwotę od banku">
                <input
                  id={`${id}-rata`}
                  inputMode="decimal"
                  value={rata}
                  className={POLE}
                  onChange={(e) => ustawRate(e.target.value)}
                />
              </Pole>
              <Przycisk type="submit" wariant="podstawowy" className={DOTYK}>
                Zapisz ratę
              </Przycisk>
              <Przycisk className={DOTYK} onClick={() => ustawRate(null)}>
                Anuluj
              </Przycisk>
            </form>
          )}
          {costs?.loan && (
            <p className="mt-1 text-sm" data-testid="rata-informacyjna">
              {rataInf === null ? (
                'Rata liczy się od wypłaty pierwszej transzy — wpisz jej datę wypłaty.'
              ) : rataInf.liczbaRat === 0 ? (
                `Rata zacznie się liczyć po miesiącu od wypłaty pierwszej transzy — od ${dataPl(rataInf.odDnia)}`
              ) : (
                <>
                  Informacyjnie: {rataInf.liczbaRat}{' '}
                  {odmien(rataInf.liczbaRat, ['rata', 'raty', 'rat'])} od {dataPl(rataInf.odDnia)},
                  razem{' '}
                  <strong
                    className="tabular-nums"
                    data-testid="rata-suma"
                    data-gr={rataInf.sumaGr}
                    data-rat={rataInf.liczbaRat}
                  >
                    {formatujKwote(rataInf.sumaGr)}
                  </strong>
                </>
              )}{' '}
              ({DOPISEK_RATY}).
            </p>
          )}
        </section>
      )}

      {zmianyWl && (
        <section aria-label="Rejestr zmian zakresu" className="mb-4" data-testid="rejestr-zmian">
          <h4 className="mb-1 text-sm font-semibold">Zmiany zakresu i aneksy</h4>
          {zmiany.length === 0 && (
            <p className="mb-2 text-sm text-tekst-slaby">Brak zmian zakresu.</p>
          )}
          <ul className="flex flex-col gap-2">
            {zmiany.map((z) => (
              <li
                key={z.id}
                className="rounded-pole border border-obramowanie p-2 text-sm"
                data-testid="zmiana"
                data-id={z.id}
                data-status={z.status}
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="mr-auto min-w-0 break-words font-medium">{z.title}</span>
                  <span className="rounded-pole border border-obramowanie-mocne px-1.5 text-xs">
                    {NAZWA_STATUSU[z.status]}
                  </span>
                  <Przycisk
                    rozmiar="xs"
                    className={DOTYK}
                    onClick={() =>
                      ustawZmiane({
                        id: z.id,
                        data: z.date,
                        rodzaj: z.kind,
                        tytul: z.title,
                        etap: z.stageId ?? '',
                        wykonawca: z.contractorId ?? '',
                        roznica: `${z.delta < 0 ? '-' : ''}${kwotaDoEdycji(Math.abs(z.delta))}`,
                        status: z.status,
                        zdjecia: [...(z.photos ?? [])],
                        uwagi: z.notes ?? '',
                      })
                    }
                  >
                    Edytuj
                  </Przycisk>
                  <Przycisk
                    rozmiar="xs"
                    className={DOTYK}
                    aria-label={`Usuń zmianę ${z.title}`}
                    onClick={() => wykonaj({ type: 'removeScopeChange', id: z.id })}
                  >
                    Usuń
                  </Przycisk>
                </div>
                <p className="text-xs text-tekst-slaby">
                  {NAZWA_RODZAJU[z.kind]} · {dataPl(z.date)}
                  {z.stageId ? ` · ${nazwaEtapu(z.stageId)}` : ''}
                  {z.contractorId ? ` · ${nazwaWykonawcy(z.contractorId)}` : ''}
                </p>
                <p className="tabular-nums" data-gr={z.delta}>
                  Różnica brutto: {z.delta > 0 ? '+' : ''}
                  {zMinusem(formatujKwote(z.delta))}
                </p>
                {z.photos && z.photos.length > 0 && (
                  <ul aria-label="Zdjęcia zmiany" className="mt-1 flex flex-wrap gap-2">
                    {z.photos.map((f) => (
                      <li key={f}>
                        <Miniatura id={f} naPodglad={ustawPodglad} />
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ul>
          <dl
            className="mt-2 grid grid-cols-1 gap-x-3 gap-y-0.5 text-sm sm:grid-cols-[1fr_auto]"
            data-testid="wplyw-zmian"
            data-ograniczona={wplyw.ograniczona}
          >
            <dt className="font-semibold">Wpływ zmian przyjętych</dt>
            <dd
              className="font-semibold tabular-nums"
              data-testid="wplyw-przyjete"
              data-gr={wplyw.przyjeteGr}
            >
              {formatujKwote(wplyw.przyjeteGr)}
            </dd>
            <dt className="text-tekst-slaby">Proponowane</dt>
            <dd
              className="tabular-nums"
              data-testid="wplyw-proponowane"
              data-gr={wplyw.proponowaneGr}
            >
              {formatujKwote(wplyw.proponowaneGr)}
            </dd>
            <dt className="text-tekst-slaby">Odrzucone</dt>
            <dd className="tabular-nums" data-testid="wplyw-odrzucone" data-gr={wplyw.odrzuconeGr}>
              {formatujKwote(wplyw.odrzuconeGr)}
            </dd>
          </dl>
          {wplyw.wgEtapu.length > 0 && (
            <>
              <h5 className="mt-2 text-xs font-semibold">Przyjęte wg etapów</h5>
              <dl className="grid grid-cols-1 gap-x-3 gap-y-0.5 sm:grid-cols-[1fr_auto]">
                {wplyw.wgEtapu.map((e) => (
                  <div key={e.etap ?? 'bez-etapu'} className="contents" data-testid="wplyw-etapu">
                    <dt className="pl-3 text-xs text-tekst-slaby">
                      {e.etap === null ? 'Bez etapu' : nazwaEtapu(e.etap)}
                    </dt>
                    <dd className="text-xs tabular-nums" data-gr={e.przyjeteGr}>
                      {formatujKwote(e.przyjeteGr)}
                    </dd>
                  </div>
                ))}
              </dl>
            </>
          )}
          {wplyw.ograniczona && (
            <p className="text-xs text-ostrzezenie">
              Suma przekroczyła zakres obliczeń i została ograniczona.
            </p>
          )}

          {zmiana === null ? (
            <Przycisk
              wariant="podstawowy"
              className={`mt-2 ${DOTYK}`}
              onClick={() => ustawZmiane(nowaZmiana())}
            >
              Dodaj zmianę
            </Przycisk>
          ) : (
            <form
              aria-label={zmiana.id ? 'Edycja zmiany zakresu' : 'Nowa zmiana zakresu'}
              className="mt-2 flex flex-col gap-2 rounded-pole border border-obramowanie p-2"
              data-testid="formularz-zmiany"
              onSubmit={(e) => {
                e.preventDefault();
                zapiszZmiane();
              }}
            >
              <Pole id={`${id}-z-tytul`} etykieta="Tytuł zmiany">
                <input
                  id={`${id}-z-tytul`}
                  value={zmiana.tytul}
                  maxLength={200}
                  className={POLE}
                  onChange={(e) => ustawZmiane({ ...zmiana, tytul: e.target.value })}
                />
              </Pole>
              <div className="grid grid-cols-1 gap-2 min-[420px]:grid-cols-2">
                <Pole id={`${id}-z-rodzaj`} etykieta="Rodzaj">
                  <select
                    id={`${id}-z-rodzaj`}
                    value={zmiana.rodzaj}
                    className={POLE}
                    onChange={(e) =>
                      ustawZmiane({ ...zmiana, rodzaj: e.target.value as ZmianaZakresu['kind'] })
                    }
                  >
                    <option value="annex">Aneks</option>
                    <option value="scope">Zmiana zakresu</option>
                  </select>
                </Pole>
                <Pole id={`${id}-z-status`} etykieta="Status">
                  <select
                    id={`${id}-z-status`}
                    value={zmiana.status}
                    className={POLE}
                    onChange={(e) =>
                      ustawZmiane({ ...zmiana, status: e.target.value as ZmianaZakresu['status'] })
                    }
                  >
                    <option value="proposed">Proponowana</option>
                    <option value="accepted">Przyjęta</option>
                    <option value="rejected">Odrzucona</option>
                  </select>
                </Pole>
                <Pole id={`${id}-z-data`} etykieta="Data zmiany">
                  <input
                    id={`${id}-z-data`}
                    type="date"
                    value={zmiana.data}
                    className={POLE}
                    onChange={(e) => ustawZmiane({ ...zmiana, data: e.target.value })}
                  />
                </Pole>
                <Pole id={`${id}-z-roznica`} etykieta="Różnica brutto (zł, ze znakiem)">
                  <input
                    id={`${id}-z-roznica`}
                    inputMode="decimal"
                    value={zmiana.roznica}
                    className={POLE}
                    onChange={(e) => ustawZmiane({ ...zmiana, roznica: e.target.value })}
                  />
                </Pole>
                <Pole id={`${id}-z-etap`} etykieta="Etap (opcjonalnie)">
                  <select
                    id={`${id}-z-etap`}
                    value={zmiana.etap}
                    className={POLE}
                    onChange={(e) => ustawZmiane({ ...zmiana, etap: e.target.value })}
                  >
                    <option value="">— bez etapu —</option>
                    {etapy.map((e) => (
                      <option key={e.id} value={e.id}>
                        {e.nazwa}
                      </option>
                    ))}
                  </select>
                </Pole>
                <Pole id={`${id}-z-wykonawca`} etykieta="Wykonawca (opcjonalnie)">
                  <select
                    id={`${id}-z-wykonawca`}
                    value={zmiana.wykonawca}
                    className={POLE}
                    onChange={(e) => ustawZmiane({ ...zmiana, wykonawca: e.target.value })}
                  >
                    <option value="">— bez wykonawcy —</option>
                    {wykonawcy.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.name}
                      </option>
                    ))}
                  </select>
                </Pole>
              </div>
              <Pole id={`${id}-z-uwagi`} etykieta="Uwagi (opcjonalnie)">
                <textarea
                  id={`${id}-z-uwagi`}
                  value={zmiana.uwagi}
                  maxLength={1000}
                  rows={2}
                  className={POLE}
                  onChange={(e) => ustawZmiane({ ...zmiana, uwagi: e.target.value })}
                />
              </Pole>
              <div className="flex flex-wrap items-center gap-2">
                <Przycisk
                  className={DOTYK}
                  disabled={wysyla}
                  onClick={() => plikZdjecia.current?.click()}
                >
                  Dodaj zdjęcie do zmiany
                </Przycisk>
                <input
                  ref={plikZdjecia}
                  type="file"
                  accept="image/*"
                  multiple
                  hidden
                  aria-label="Zdjęcie zmiany z pliku"
                  data-testid="zdjecie-zmiany"
                  onChange={(e) => void dodajZdjeciaZmiany(e)}
                />
                {wysyla && (
                  <span aria-live="polite" className="text-xs text-tekst-slaby">
                    Zapisuję zdjęcie…
                  </span>
                )}
              </div>
              {zmiana.zdjecia.length > 0 && (
                <ul aria-label="Zdjęcia w zmianie" className="flex flex-wrap gap-2">
                  {zmiana.zdjecia.map((f) => (
                    <li key={f} className="flex items-center gap-1">
                      <Miniatura id={f} naPodglad={ustawPodglad} />
                      <Przycisk
                        className={DOTYK}
                        aria-label="Usuń zdjęcie ze zmiany"
                        onClick={() =>
                          ustawZmiane({ ...zmiana, zdjecia: zmiana.zdjecia.filter((x) => x !== f) })
                        }
                      >
                        ×
                      </Przycisk>
                    </li>
                  ))}
                </ul>
              )}
              <div className="flex flex-wrap gap-2">
                <Przycisk type="submit" wariant="podstawowy" className={DOTYK}>
                  {zmiana.id ? 'Zapisz zmianę' : 'Dodaj zmianę do rejestru'}
                </Przycisk>
                <Przycisk
                  className={DOTYK}
                  onClick={() => {
                    ustawZmiane(null);
                    ustawBlad(null);
                  }}
                >
                  Anuluj
                </Przycisk>
              </div>
            </form>
          )}
        </section>
      )}

      {porownania.length > 0 && (
        <section
          aria-label="Porównanie ze wskaźnikiem"
          className="mb-4"
          data-testid="porownanie-wskaznikow"
        >
          <h4 className="mb-1 text-sm font-semibold">Porównanie ze wskaźnikiem zł/m²</h4>
          <ul className="text-sm">
            {porownania.map(({ w, p, koszt, nazwa }) => (
              <li key={w.id} data-testid="porownanie" data-bp={p.odchylenieBp}>
                {nazwa}: plan {formatujKwote(koszt)}, wg wskaźnika {formatujKwote(p.oczekiwanyGr)},
                odchylenie {p.odchylenieBp > 0 ? '+' : ''}
                {zMinusem((p.odchylenieBp / 100).toFixed(2).replace('.', ','))} % — {p.opis}.
              </li>
            ))}
          </ul>
        </section>
      )}

      {finanse && (
        <div className="mt-2" data-testid="eksport-finansow">
          <Przycisk
            rozmiar="xs"
            className={DOTYK}
            disabled={transze.length === 0 && zmiany.length === 0}
            onClick={() => (transze.length + zmiany.length > 0 ? ustawRodo(true) : undefined)}
          >
            Pobierz CSV
          </Przycisk>
          <p
            aria-live="polite"
            className="mt-1 text-xs text-tekst-slaby"
            data-testid="stan-csv-finansow"
          >
            {stanCsv ?? ''}
          </p>
        </div>
      )}
      {rodo && (
        <Potwierdzenie
          tytul="Pobrać plik z danymi finansowymi?"
          opis="Plik zawiera kwoty transz, ratę kredytu i zmiany zakresu (także nazwy wykonawców) — dane finansowe i osobowe. Przed udostępnieniem pliku pamiętaj o RODO."
          pozycje={[]}
          zatwierdz="Pobierz plik"
          naAnuluj={() => ustawRodo(false)}
          naZgode={pobierzCsv}
        />
      )}
      {podglad !== null && <Podglad id={podglad} naZamknij={() => ustawPodglad(null)} />}
    </section>
  );
}
