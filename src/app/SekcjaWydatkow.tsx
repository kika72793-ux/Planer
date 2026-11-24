import { useId, useMemo, useRef, useState, type ChangeEvent } from 'react';
import { harmonogram } from '@/budowa/harmonogram';
import type { Proces } from '@/budowa/proces';
import { budzet } from '@/koszty/budzet';
import { KLUCZE_STAWEK_VAT } from '@/koszty/cennik';
import type { Kosztorys } from '@/koszty/kosztorys';
import { formatujKwote, parsujKwote } from '@/koszty/kwoty';
import { MAKS_ZDJEC_WYDATKU, type Operacja } from '@/projekt/schemat';
import { PoleLiczbowe } from '@/ui/PoleLiczbowe';
import { Przycisk } from '@/ui/Przycisk';
import { zMinusem } from '@/ui/minus';
import { wartoscRekordu } from '@/wspolne/rekord';
import { useMagazyn, useProjekt } from './kontekst';
import { kwotaDoEdycji, nazwaStawkiVat, opisBleduKosztorysu } from './kosztorysUi';
import { biezacyEtap } from './notatnikUi';
import { useOpcjeHarmonogramu } from './przerwyDane';
import {
  filtrujWydatki,
  NAZWA_DOKUMENTU,
  NAZWA_RODZAJU_WYDATKU,
  noweIdWydatku,
  PUSTY_FILTR_WYDATKOW,
  slupki,
  type FiltrWydatkow,
  type RodzajDokumentu,
  type RodzajWydatku,
  type Wydatek,
} from './wydatkiUi';
import { Miniatura, Podglad, zdjecia } from './ZdjeciaUi';

const DOTYK = 'max-sm:min-h-11 max-sm:min-w-11';
const POLE =
  'min-w-0 rounded-pole border border-obramowanie-mocne bg-powierzchnia px-2 py-1 max-sm:min-h-11';
const STRONA = 20;
/** Wysokość obszaru słupków i szerokości (px SVG). */
const WYSOKOSC = 140;
const SZEROKOSC_GRUPY = 44;
const MARGINES_GORNY = 18;

interface Formularz {
  data: string;
  etap: string;
  rodzaj: RodzajWydatku;
  kwota: string;
  zVat: boolean;
  vatKey: string;
  opis: string;
  platnik: string;
  dokument: '' | RodzajDokumentu;
  numer: string;
  skany: string[];
}

/**
 * Budżet i wydatki (E17-03b, ADR-042): wykres słupkowy SVG per etap (plan — obrys, wydatki — wypełnienie,
 * przekroczenie — kreskowanie i tekst „+…”), tabela jako odpowiednik dostępny, „Gdzie zaoszczędziłem”,
 * lista wydatków z filtrem oraz dodawanie, edycja i usuwanie (jedna operacja każde) ze skanami (≤ 4)
 * w magazynie zdjęć. Leniwy kawałek panelu „Kosztorys”.
 */
export function SekcjaWydatkow({
  kosztorys,
  proces,
  dzis,
}: {
  kosztorys: Kosztorys;
  proces: Proces;
  dzis: string;
}) {
  const magazyn = useMagazyn();
  const projekt = useProjekt((s) => s.historia.projekt);
  const costs = projekt.costs;
  const id = useId();
  const [blad, ustawBlad] = useState<string | null>(null);
  const [filtr, ustawFiltr] = useState<FiltrWydatkow>(PUSTY_FILTR_WYDATKOW);
  const [edytowany, ustawEdytowany] = useState<string | null>(null);
  const [podglad, ustawPodglad] = useState<string | null>(null);
  const [wysyla, ustawWysyla] = useState(false);
  const [strona, ustawStrone] = useState({ ile: STRONA, klucz: '' });
  const opcjeH = useOpcjeHarmonogramu(proces, projekt);
  const etapDomyslny = useMemo(
    () => biezacyEtap(proces, projekt, dzis, opcjeH),
    [proces, projekt, dzis, opcjeH],
  );
  const [form, ustawForm] = useState<Formularz>(() => ({
    data: dzis,
    etap: etapDomyslny,
    rodzaj: 'expense',
    kwota: '',
    zVat: true,
    vatKey: KLUCZE_STAWEK_VAT[0],
    opis: '',
    platnik: '',
    dokument: '',
    numer: '',
    skany: [],
  }));
  const h = useMemo(
    () => harmonogram(proces, projekt, dzis, opcjeH),
    [proces, projekt, dzis, opcjeH],
  );
  const b = useMemo(() => budzet(kosztorys, projekt, proces, h), [kosztorys, projekt, proces, h]);
  const etapy = proces.etapy.filter((e) => e.wycofany !== true);
  const nazwaEtapu = (e: string) => etapy.find((x) => x.id === e)?.nazwa ?? e;
  const { slupki: sl, maksGr } = useMemo(() => slupki(b.etapy, WYSOKOSC), [b.etapy]);
  if (!costs) return null;

  const sprobuj = (op: Operacja): string | null => {
    const w = magazyn.getState().sprobuj(op);
    return w.ok ? null : opisBleduKosztorysu(w.blad);
  };
  const wykonaj = (op: Operacja): boolean => {
    const b = sprobuj(op);
    ustawBlad(b);
    return b === null;
  };
  const wyczysc = () => {
    ustawEdytowany(null);
    ustawForm((f) => ({
      ...f,
      kwota: '',
      opis: '',
      platnik: '',
      dokument: '',
      numer: '',
      skany: [],
      rodzaj: 'expense',
    }));
  };
  const zapisz = () => {
    const kwota = parsujKwote(form.kwota);
    if (!kwota.ok) return ustawBlad(kwota.blad);
    if (kwota.wartosc < 1) return ustawBlad('Kwota musi być większa od zera.');
    const opis = form.opis.trim();
    if (opis === '') return ustawBlad('Wpisz opis wydatku.');
    const expense: Wydatek = {
      id: edytowany ?? noweIdWydatku(costs.expenses),
      date: form.data,
      stageId: form.etap,
      kind: form.rodzaj,
      amount: kwota.wartosc,
      includesVat: form.zVat,
      ...(form.zVat ? {} : { vatKey: form.vatKey }),
      description: opis,
      ...(form.platnik.trim() === '' ? {} : { payee: form.platnik.trim() }),
      ...(form.dokument === ''
        ? {}
        : {
            document: {
              kind: form.dokument,
              ...(form.numer.trim() === '' ? {} : { number: form.numer.trim() }),
            },
          }),
      photos: form.skany,
    };
    if (wykonaj({ type: 'setExpense', expense })) wyczysc();
  };
  const edytuj = (w: Wydatek) => {
    ustawEdytowany(w.id);
    ustawBlad(null);
    ustawForm({
      data: w.date,
      etap: w.stageId,
      rodzaj: w.kind,
      kwota: kwotaDoEdycji(w.amount),
      zVat: w.includesVat,
      vatKey: w.vatKey ?? KLUCZE_STAWEK_VAT[0],
      opis: w.description,
      platnik: w.payee ?? '',
      dokument: w.document?.kind ?? '',
      numer: w.document?.number ?? '',
      skany: [...w.photos],
    });
  };
  const dodajSkany = async (e: ChangeEvent<HTMLInputElement>) => {
    const wybrane = [...(e.target.files ?? [])];
    e.target.value = '';
    if (wybrane.length === 0) return;
    // Wydatek ma najwyżej `MAKS_ZDJEC_WYDATKU` skanów: nadmiar nie jest zapisywany w magazynie.
    const miejsce = Math.max(0, MAKS_ZDJEC_WYDATKU - form.skany.length);
    const pliki = wybrane.slice(0, miejsce);
    const komunikatLimitu =
      wybrane.length > pliki.length
        ? `Wydatek może mieć najwyżej ${MAKS_ZDJEC_WYDATKU} skany — pominięto ${wybrane.length - pliki.length}.`
        : null;
    if (pliki.length === 0) return ustawBlad(komunikatLimitu);
    ustawWysyla(true);
    const m = await zdjecia();
    void m.zadajTrwalosc();
    const nowe: string[] = [];
    let bladSkanu: string | null = null;
    for (const p of pliki) {
      const w = await m.dodajZdjecie(p);
      if (w.ok) nowe.push(w.wartosc.id);
      else bladSkanu = w.blad;
    }
    ustawWysyla(false);
    ustawBlad(bladSkanu ?? komunikatLimitu);
    if (nowe.length > 0) ustawForm((f) => ({ ...f, skany: [...f.skany, ...nowe] }));
  };

  const wszystkie = filtrujWydatki(costs.expenses, filtr);
  const klucz = JSON.stringify(filtr);
  const ile = strona.klucz === klucz ? strona.ile : STRONA;
  const wydatki = wszystkie.slice(0, ile);
  const szerokosc = Math.max(240, sl.length * SZEROKOSC_GRUPY + 16);
  const wysokoscSvg = WYSOKOSC + MARGINES_GORNY + 22;
  const dolna = MARGINES_GORNY + WYSOKOSC;
  const zl = (gr: number) => zMinusem(formatujKwote(gr));

  return (
    <section aria-label="Budżet i wydatki" className="mt-4" data-testid="budzet-wydatki">
      <h3 className="text-sm font-semibold">Budżet i wydatki</h3>
      <p className="mb-2 text-xs text-tekst-slaby">
        Plan etapu to Twój budżet albo kosztorys. Wydatki w brutto; zwrot pomniejsza wydatki.
      </p>
      <dl className="mb-2 grid grid-cols-[auto_1fr] gap-x-3 text-sm" data-testid="razem-budzet">
        <dt className="text-tekst-slaby">Plan razem</dt>
        <dd className="tabular-nums" data-gr={b.razem.planGr}>
          {zl(b.razem.planGr)}
        </dd>
        <dt className="text-tekst-slaby">Wydatki razem</dt>
        <dd className="tabular-nums" data-testid="wydatki-razem" data-gr={b.razem.wydatkiGr}>
          {zl(b.razem.wydatkiGr)}
        </dd>
        <dt className="text-tekst-slaby">Odchylenie</dt>
        <dd className="tabular-nums" data-gr={b.razem.odchylenieGr}>
          {b.razem.odchylenieGr > 0 ? '+' : ''}
          {zl(b.razem.odchylenieGr)}
        </dd>
      </dl>
      {b.razem.niepelny && (
        <p className="mb-2 text-xs text-ostrzezenie" data-testid="budzet-niepelny">
          Sumy budżetu niepełne — szczegóły w ostrzeżeniach pod listą wydatków.
        </p>
      )}

      <div
        className="overflow-x-auto"
        tabIndex={0}
        role="region"
        aria-label="Wykres budżetu — przewijany"
      >
        <svg
          role="img"
          aria-label="Wykres słupkowy: plan etapu (obrys) i wydatki (wypełnienie) z kreskowaniem przekroczenia; wartości w tabeli poniżej"
          aria-describedby={`${id}-tabela`}
          width={szerokosc}
          height={wysokoscSvg}
          data-testid="wykres-budzetu"
          data-max-gr={maksGr}
          data-wysokosc-px={WYSOKOSC}
          className="block"
        >
          <defs>
            <pattern id={`${id}-kreski`} width="5" height="5" patternUnits="userSpaceOnUse">
              <path d="M-1 6 L6 -1" strokeWidth="1.5" className="stroke-budzet-przekroczenie" />
            </pattern>
          </defs>
          <line x1={0} x2={szerokosc} y1={dolna} y2={dolna} className="stroke-obramowanie" />
          {sl.map((s, i) => {
            const x = 8 + i * SZEROKOSC_GRUPY;
            return (
              <g key={s.etap} data-testid="slupek-etapu" data-etap={s.etap}>
                <rect
                  data-testid="slupek-plan"
                  data-plan={s.planGr}
                  x={x}
                  y={dolna - s.planPx}
                  width={14}
                  height={s.planPx}
                  className="fill-transparent stroke-budzet-plan"
                  strokeWidth="1.5"
                />
                <rect
                  data-testid="slupek-wydatki"
                  data-wydatki={s.wydatkiGr}
                  x={x + 17}
                  y={dolna - s.wydatkiPx}
                  width={14}
                  height={s.wydatkiPx}
                  className="fill-budzet-wydatki"
                />
                {s.przekroczenieGr > 0 && (
                  <>
                    <rect
                      data-testid="slupek-przekroczenie"
                      data-przekroczenie={s.przekroczenieGr}
                      x={x + 17}
                      y={dolna - s.wydatkiPx}
                      width={14}
                      height={s.przekroczeniePx}
                      fill={`url(#${id}-kreski)`}
                      className="stroke-budzet-przekroczenie"
                      strokeWidth="1"
                    />
                    <text
                      x={x + 24}
                      y={dolna - s.wydatkiPx - 4}
                      textAnchor="middle"
                      className="fill-budzet-przekroczenie text-[9px] font-semibold"
                    >
                      +{zl(s.przekroczenieGr)}
                    </text>
                  </>
                )}
                <text
                  x={x + 15}
                  y={dolna + 13}
                  textAnchor="middle"
                  className="fill-tekst-slaby text-[10px]"
                >
                  {i + 1}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
      <p className="text-xs text-tekst-slaby">
        Obrys — plan, wypełnienie — wydatki, kreskowanie i tekst „+” — przekroczenie planu. Numery
        słupków odpowiadają wierszom tabeli.
      </p>

      <div className="mt-2 overflow-x-auto">
        <table
          id={`${id}-tabela`}
          className="w-full text-left text-xs"
          data-testid="tabela-budzetu"
        >
          <caption className="mb-1 text-left text-sm font-semibold">
            Budżet vs wydatki per etap
          </caption>
          <thead>
            <tr className="text-tekst-slaby">
              <th scope="col" className="py-0.5 font-normal">
                Nr
              </th>
              <th scope="col" className="py-0.5 font-normal">
                Etap
              </th>
              <th scope="col" className="py-0.5 text-right font-normal">
                Plan
              </th>
              <th scope="col" className="py-0.5 text-right font-normal">
                Wydatki
              </th>
              <th scope="col" className="py-0.5 text-right font-normal">
                Odchylenie
              </th>
              <th scope="col" className="py-0.5 font-normal">
                Plan ręczny (zł)
              </th>
            </tr>
          </thead>
          <tbody>
            {sl.map((s, i) => {
              const e = b.etapy.find((x) => x.etap === s.etap);
              const plan = wartoscRekordu(costs.budget, s.etap);
              return (
                <tr key={s.etap} data-testid="wiersz-budzetu" data-etap={s.etap}>
                  <td className="py-0.5">{i + 1}</td>
                  <th scope="row" className="py-0.5 font-normal">
                    {nazwaEtapu(s.etap)}
                    {e?.zakonczony ? ' (zakończony)' : ''}
                    {e?.niepelny ? ' (niepełny)' : ''}
                  </th>
                  <td className="py-0.5 text-right tabular-nums" data-gr={s.planGr}>
                    {zl(s.planGr)}
                  </td>
                  <td className="py-0.5 text-right tabular-nums" data-gr={s.wydatkiGr}>
                    {zl(s.wydatkiGr)}
                  </td>
                  <td
                    className={`py-0.5 text-right tabular-nums ${s.przekroczenieGr > 0 ? 'font-semibold text-budzet-przekroczenie' : ''}`}
                  >
                    {s.przekroczenieGr > 0
                      ? `przekroczenie +${zl(s.przekroczenieGr)}`
                      : e?.odchylenieGr !== null && e?.odchylenieGr !== undefined
                        ? zl(e.odchylenieGr)
                        : '—'}
                  </td>
                  <td className="py-0.5 [&_input]:max-sm:min-h-11">
                    <PoleLiczbowe
                      etykieta={`Plan ręczny etapu (zł): ${nazwaEtapu(s.etap)}`}
                      etykietaWidoczna={false}
                      wartosc={plan ?? 0}
                      pusta={plan === undefined}
                      formatuj={(gr) => (plan === undefined ? '' : zl(gr))}
                      doEdycji={(gr) => (plan === undefined ? '' : kwotaDoEdycji(gr))}
                      parsuj={parsujKwote}
                      naZatwierdz={(gr) => {
                        ustawBlad(null);
                        return sprobuj({ type: 'setStageBudget', stageId: s.etap, amount: gr });
                      }}
                    />
                    {plan !== undefined && (
                      <Przycisk
                        rozmiar="xs"
                        className={DOTYK}
                        aria-label={`z kosztorysu: plan etapu ${nazwaEtapu(s.etap)}`}
                        onClick={() =>
                          wykonaj({ type: 'setStageBudget', stageId: s.etap, amount: null })
                        }
                      >
                        z kosztorysu
                      </Przycisk>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <section aria-label="Gdzie zaoszczędziłem" className="mt-3" data-testid="oszczednosci">
        <h4 className="text-sm font-semibold">Gdzie zaoszczędziłem</h4>
        {b.oszczednosci.length === 0 ? (
          <p className="text-xs text-tekst-slaby">Brak zakończonych etapów poniżej planu.</p>
        ) : (
          <ul className="text-sm">
            {b.oszczednosci.map((o) => (
              <li key={o.etap} data-gr={o.oszczednoscGr}>
                {nazwaEtapu(o.etap)}: plan {zl(o.planGr)}, wydatki {zl(o.wydatkiGr)} —{' '}
                <strong>oszczędność {zl(o.oszczednoscGr)}</strong>
              </li>
            ))}
          </ul>
        )}
      </section>

      <form
        aria-label={edytowany ? 'Edycja wydatku' : 'Nowy wydatek'}
        className="mt-4 flex flex-col gap-2 rounded-pole border border-obramowanie p-2"
        data-testid="formularz-wydatku"
        onSubmit={(e) => {
          e.preventDefault();
          zapisz();
        }}
      >
        <h4 className="text-sm font-semibold">{edytowany ? 'Edycja wydatku' : 'Dodaj wydatek'}</h4>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <Pole id={`${id}-data`} etykieta="Data wydatku">
            <input
              id={`${id}-data`}
              type="date"
              value={form.data}
              className={POLE}
              onChange={(e) => ustawForm({ ...form, data: e.target.value })}
            />
          </Pole>
          <Pole id={`${id}-rodzaj`} etykieta="Rodzaj (wydatek lub zwrot)">
            <select
              id={`${id}-rodzaj`}
              value={form.rodzaj}
              className={POLE}
              onChange={(e) => ustawForm({ ...form, rodzaj: e.target.value as RodzajWydatku })}
            >
              {(Object.keys(NAZWA_RODZAJU_WYDATKU) as RodzajWydatku[]).map((r) => (
                <option key={r} value={r}>
                  {NAZWA_RODZAJU_WYDATKU[r]}
                </option>
              ))}
            </select>
          </Pole>
          <Pole id={`${id}-etap`} etykieta="Etap wydatku">
            <select
              id={`${id}-etap`}
              value={form.etap}
              className={POLE}
              onChange={(e) => ustawForm({ ...form, etap: e.target.value })}
            >
              {etapy.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.nazwa}
                </option>
              ))}
            </select>
          </Pole>
          <Pole id={`${id}-kwota`} etykieta="Kwota wydatku (zł)">
            <input
              id={`${id}-kwota`}
              value={form.kwota}
              inputMode="decimal"
              className={POLE}
              onChange={(e) => ustawForm({ ...form, kwota: e.target.value })}
            />
          </Pole>
          <Pole id={`${id}-vat`} etykieta="Kwota brutto czy netto">
            <select
              id={`${id}-vat`}
              value={form.zVat ? 'brutto' : 'netto'}
              className={POLE}
              onChange={(e) => ustawForm({ ...form, zVat: e.target.value === 'brutto' })}
            >
              <option value="brutto">brutto (z VAT)</option>
              <option value="netto">netto (bez VAT)</option>
            </select>
          </Pole>
          {!form.zVat && (
            <Pole id={`${id}-stawka`} etykieta="Stawka VAT wydatku">
              <select
                id={`${id}-stawka`}
                value={form.vatKey}
                className={POLE}
                onChange={(e) => ustawForm({ ...form, vatKey: e.target.value })}
              >
                {KLUCZE_STAWEK_VAT.map((k) => (
                  <option key={k} value={k}>
                    {nazwaStawkiVat(k)}
                  </option>
                ))}
              </select>
            </Pole>
          )}
        </div>
        <Pole id={`${id}-opis`} etykieta="Opis wydatku">
          <input
            id={`${id}-opis`}
            value={form.opis}
            maxLength={200}
            className={POLE}
            onChange={(e) => ustawForm({ ...form, opis: e.target.value })}
          />
        </Pole>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          <Pole id={`${id}-platnik`} etykieta="Sprzedawca lub wykonawca (opcjonalnie)">
            <input
              id={`${id}-platnik`}
              value={form.platnik}
              maxLength={120}
              className={POLE}
              onChange={(e) => ustawForm({ ...form, platnik: e.target.value })}
            />
          </Pole>
          <Pole id={`${id}-dokument`} etykieta="Dokument">
            <select
              id={`${id}-dokument`}
              value={form.dokument}
              className={POLE}
              onChange={(e) =>
                ustawForm({ ...form, dokument: e.target.value as '' | RodzajDokumentu })
              }
            >
              <option value="">— brak —</option>
              {(Object.keys(NAZWA_DOKUMENTU) as RodzajDokumentu[]).map((r) => (
                <option key={r} value={r}>
                  {NAZWA_DOKUMENTU[r]}
                </option>
              ))}
            </select>
          </Pole>
          <Pole id={`${id}-numer`} etykieta="Numer dokumentu">
            <input
              id={`${id}-numer`}
              value={form.numer}
              maxLength={60}
              className={POLE}
              onChange={(e) => ustawForm({ ...form, numer: e.target.value })}
            />
          </Pole>
        </div>

        <PrzyciskiSkanow wysyla={wysyla} naPliki={(e) => void dodajSkany(e)} />
        {form.skany.length > 0 && (
          <ul aria-label="Skany we wpisie" className="flex flex-wrap gap-2">
            {form.skany.map((z) => (
              <li key={z} className="flex items-center gap-1">
                <Miniatura id={z} naPodglad={ustawPodglad} />
                <Przycisk
                  className={DOTYK}
                  aria-label="Usuń skan z wydatku"
                  onClick={() => ustawForm({ ...form, skany: form.skany.filter((x) => x !== z) })}
                >
                  ×
                </Przycisk>
              </li>
            ))}
          </ul>
        )}
        {blad && (
          <p role="alert" className="text-sm text-blad">
            {blad}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <Przycisk type="submit" wariant="podstawowy" className={DOTYK}>
            {edytowany ? 'Zapisz zmiany' : 'Dodaj wydatek'}
          </Przycisk>
          {edytowany && (
            <Przycisk className={DOTYK} onClick={wyczysc}>
              Anuluj edycję
            </Przycisk>
          )}
        </div>
      </form>

      <fieldset className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3" data-testid="filtr-wydatkow">
        <legend className="text-sm font-semibold">Filtr wydatków</legend>
        <Pole id={`${id}-f-etap`} etykieta="Filtr: etap">
          <select
            id={`${id}-f-etap`}
            value={filtr.etap}
            className={POLE}
            onChange={(e) => ustawFiltr({ ...filtr, etap: e.target.value })}
          >
            <option value="">wszystkie etapy</option>
            {etapy.map((e) => (
              <option key={e.id} value={e.id}>
                {e.nazwa}
              </option>
            ))}
          </select>
        </Pole>
        <Pole id={`${id}-f-od`} etykieta="Filtr: od dnia">
          <input
            id={`${id}-f-od`}
            type="date"
            value={filtr.od}
            className={POLE}
            onChange={(e) => ustawFiltr({ ...filtr, od: e.target.value })}
          />
        </Pole>
        <Pole id={`${id}-f-do`} etykieta="Filtr: do dnia">
          <input
            id={`${id}-f-do`}
            type="date"
            value={filtr.doDnia}
            className={POLE}
            onChange={(e) => ustawFiltr({ ...filtr, doDnia: e.target.value })}
          />
        </Pole>
      </fieldset>

      <ul aria-label="Wydatki" className="mt-2 flex flex-col gap-2">
        {wydatki.length === 0 && (
          <li className="text-sm text-tekst-slaby" data-testid="brak-wydatkow">
            {costs.expenses.length === 0 ? 'Brak wydatków.' : 'Brak wydatków dla tego filtra.'}
          </li>
        )}
        {wydatki.map((w) => (
          <li
            key={w.id}
            data-testid="wydatek"
            data-id={w.id}
            data-amount={w.amount}
            className="rounded-pole border border-obramowanie p-2 text-sm"
          >
            <p className="text-xs text-tekst-slaby">
              <time dateTime={w.date}>{w.date}</time> · {NAZWA_RODZAJU_WYDATKU[w.kind]} ·{' '}
              {nazwaEtapu(w.stageId)}
            </p>
            <p>
              <strong className="tabular-nums">
                {w.kind === 'refund' ? '−' : ''}
                {zl(w.amount)} {w.includesVat ? 'brutto' : 'netto'}
              </strong>{' '}
              — {w.description}
              {w.payee ? ` (${w.payee})` : ''}
              {w.document
                ? `, ${NAZWA_DOKUMENTU[w.document.kind]}${w.document.number ? ` ${w.document.number}` : ''}`
                : ''}
            </p>
            {w.photos.length > 0 && (
              <ul aria-label="Skany wydatku" className="mt-1 flex flex-wrap gap-2">
                {w.photos.map((z) => (
                  <li key={z}>
                    <Miniatura id={z} naPodglad={ustawPodglad} />
                  </li>
                ))}
              </ul>
            )}
            <div className="mt-1 flex gap-2">
              <Przycisk
                className={DOTYK}
                aria-label={`Edytuj wydatek: ${w.description}`}
                onClick={() => edytuj(w)}
              >
                Edytuj
              </Przycisk>
              <Przycisk
                className={DOTYK}
                aria-label={`Usuń wydatek: ${w.description}`}
                onClick={() => {
                  if (wykonaj({ type: 'removeExpense', expenseId: w.id }) && edytowany === w.id)
                    wyczysc();
                }}
              >
                Usuń
              </Przycisk>
            </div>
          </li>
        ))}
      </ul>
      {wszystkie.length > wydatki.length && (
        <Przycisk
          className={`mt-2 ${DOTYK}`}
          onClick={() => ustawStrone({ ile: ile + STRONA, klucz })}
        >
          Pokaż starsze ({wszystkie.length - wydatki.length})
        </Przycisk>
      )}
      {b.ostrzezenia.length > 0 && (
        <ul className="mt-2 text-xs text-ostrzezenie" data-testid="ostrzezenia-budzetu">
          {b.ostrzezenia.slice(0, 5).map((o, i) => (
            <li key={`${i}-${o.rodzaj}-${o.wydatekId ?? o.etap ?? ''}`}>⚠ {o.komunikat}</li>
          ))}
        </ul>
      )}
      {podglad && <Podglad id={podglad} naZamknij={() => ustawPodglad(null)} />}
    </section>
  );
}

function Pole({
  id,
  etykieta,
  children,
}: {
  id: string;
  etykieta: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <label htmlFor={id} className="text-xs text-tekst-slaby">
        {etykieta}
      </label>
      {children}
    </div>
  );
}

/** Dwa wejścia na skany: aparat (`capture`) i plik; ukryte `input`y otwierane przyciskami. */
function PrzyciskiSkanow({
  wysyla,
  naPliki,
}: {
  wysyla: boolean;
  naPliki: (e: ChangeEvent<HTMLInputElement>) => void;
}) {
  const aparat = useRef<HTMLInputElement>(null);
  const plik = useRef<HTMLInputElement>(null);
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Przycisk className={DOTYK} disabled={wysyla} onClick={() => aparat.current?.click()}>
        Zrób zdjęcie dokumentu
      </Przycisk>
      <Przycisk className={DOTYK} disabled={wysyla} onClick={() => plik.current?.click()}>
        Dodaj skan z pliku
      </Przycisk>
      <input
        ref={aparat}
        type="file"
        accept="image/*"
        capture="environment"
        hidden
        aria-label="Zdjęcie dokumentu z aparatu"
        data-testid="skan-aparat"
        onChange={naPliki}
      />
      <input
        ref={plik}
        type="file"
        accept="image/*"
        multiple
        hidden
        aria-label="Skan z pliku"
        data-testid="skan-plik"
        onChange={naPliki}
      />
      {wysyla && (
        <span aria-live="polite" className="text-xs text-tekst-slaby">
          Zapisuję skan…
        </span>
      )}
    </div>
  );
}
