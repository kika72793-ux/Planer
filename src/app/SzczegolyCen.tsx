import { useEffect, useId, useMemo, useState, type FormEvent } from 'react';
import type { ListaEtapu } from '@/budowa/listy';
import { KLUCZE_STAWEK_VAT } from '@/koszty/cennik';
import { kosztorys } from '@/koszty/kosztorys';
import { formatujKwote, parsujKwote } from '@/koszty/kwoty';
import { cenyPunktow, operacjeCenyPlanowanej, operacjeWydatkuPunktu } from '@/koszty/listy';
import { przedmiar } from '@/koszty/przedmiar';
import { MAKS_ZDJEC_WYDATKU, type Operacja, type Projekt } from '@/projekt/schemat';
import type { KatalogMebli } from '@/wnetrza/katalogMebli';
import { Przycisk } from '@/ui/Przycisk';
import type { Wynik } from '@/wspolne/wynik';
import {
  wczytajDaneKosztorysu,
  wczytajKatalogDoKosztorysu,
  type DaneKosztorysu,
} from './daneKosztorysu';
import { useMagazyn, useProjekt } from './kontekst';
import {
  nazwaStawkiVat,
  noweIdPozycji,
  opisBleduKosztorysu,
  zalozeniaZProjektu,
} from './kosztorysUi';
import { PODWOJNE_LICZENIE } from './listyUi';
import { noweIdWydatku } from './wydatkiUi';
import { SzczegolyZdjecia } from './SzczegolyZdjecia';

const DOTYK = 'max-sm:min-h-11 max-sm:min-w-11';
const POLE =
  'min-w-0 rounded-pole border border-obramowanie-mocne bg-powierzchnia px-2 py-1 max-sm:min-h-11';

const maMeble = (p: Projekt) =>
  p.objects.some((o) => o.type === 'house' && o.floors.some((f) => f.furniture.length > 0));

interface Cel {
  id: string;
  tytul: string;
  etapId: string;
  krok: string | null;
}

function useDane(): Wynik<DaneKosztorysu, string[]> | null {
  const [wynik, ustaw] = useState<Wynik<DaneKosztorysu, string[]> | null>(null);
  useEffect(() => {
    let zywy = true;
    void wczytajDaneKosztorysu().then((w) => {
      if (zywy) ustaw(w);
    });
    return () => {
      zywy = false;
    };
  }, []);
  return wynik;
}

/**
 * Ceny punktu listy (E21-05b, ADR-049 p. 11), tylko przy włączonym kosztorysie: cena planowana
 * (model + własna, odczyt), wydatki punktu, „Dodaj cenę planowaną” i „Dodaj wydatek” z etapem, krokiem
 * i punktem. Bez kosztorysu operacja jest paczką [`setCostPlan`, dodanie] — jedno „Cofnij”.
 * Leniwy kawałek (cennik i kosztorys doczytują się dopiero przy otwarciu cen).
 */
export function SzczegolyCen({
  cel,
  listy,
  dzis,
}: {
  cel: Cel;
  listy: readonly ListaEtapu[];
  dzis: string;
}) {
  const wynik = useDane();
  if (wynik === null) return <p className="text-xs text-tekst-slaby">Ładowanie: ceny…</p>;
  if (!wynik.ok) {
    return (
      <p role="alert" className="text-xs text-blad">
        Nie udało się wczytać cennika: {wynik.blad[0]}
      </p>
    );
  }
  return <Tresc dane={wynik.wartosc} cel={cel} listy={listy} dzis={dzis} />;
}

function Tresc({
  dane,
  cel,
  listy,
  dzis,
}: {
  dane: DaneKosztorysu;
  cel: Cel;
  listy: readonly ListaEtapu[];
  dzis: string;
}) {
  const magazyn = useMagazyn();
  const projekt = useProjekt((s) => s.historia.projekt);
  const [katalog, ustawKatalog] = useState<KatalogMebli | null | undefined>(undefined);
  const [blad, ustawBlad] = useState<string | null>(null);
  const [formularz, ustawFormularz] = useState<'cena' | 'wydatek' | null>(null);
  const potrzebujeKatalogu = maMeble(projekt);
  useEffect(() => {
    if (!potrzebujeKatalogu) return;
    let zywy = true;
    void wczytajKatalogDoKosztorysu().then((k) => {
      if (zywy) ustawKatalog(k);
    });
    return () => {
      zywy = false;
    };
  }, [potrzebujeKatalogu]);
  const costs = projekt.costs;
  const ceny = useMemo(() => {
    const prz = przedmiar(projekt, katalog ?? null, zalozeniaZProjektu(dane.zalozenia, costs));
    const k = kosztorys(prz, dane.cennik, projekt, dane.vat, dzis, {
      warianty: dane.warianty?.grupy ?? [],
    });
    return cenyPunktow(k, projekt, listy);
  }, [projekt, katalog, dane, costs, dzis, listy]);
  const cena = ceny.get(cel.id);
  const wydatki = (costs?.expenses ?? []).filter((e) => e.checkItemId === cel.id);
  const zl = (gr: number) => formatujKwote(gr);

  const wykonaj = (op: Operacja): boolean => {
    const w = magazyn.getState().sprobuj(op);
    ustawBlad(w.ok ? null : opisBleduKosztorysu(w.blad));
    return w.ok;
  };

  return (
    <section aria-label="Ceny punktu" data-testid="ceny-punktu" className="flex flex-col gap-1">
      <h5 className="text-xs font-semibold">Ceny</h5>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 text-sm">
        <dt className="text-tekst-slaby">Cena planowana (brutto)</dt>
        <dd className="tabular-nums" data-testid="cena-planowana" data-gr={cena?.planGr ?? ''}>
          {cena?.planGr === undefined || cena.planGr === null ? 'brak' : zl(cena.planGr)}
          {cena && cena.planGr !== null && (
            <span className="text-xs text-tekst-slaby">
              {' '}
              (z modelu: {zl(cena.zModeluGr)}, własna: {zl(cena.wlasneGr)})
            </span>
          )}
        </dd>
        <dt className="text-tekst-slaby">Wydatki punktu (brutto)</dt>
        <dd className="tabular-nums" data-testid="cena-wydatki" data-gr={cena?.wydatkiGr ?? 0}>
          {zl(cena?.wydatkiGr ?? 0)}
        </dd>
      </dl>
      {cena?.podwojne && (
        <p className="text-xs text-ostrzezenie" data-testid="ostrzezenie-podwojne">
          {PODWOJNE_LICZENIE}
        </p>
      )}
      {wydatki.length > 0 && (
        <ul aria-label="Wydatki punktu" className="flex flex-col gap-1 text-sm">
          {wydatki.map((w) => (
            <li
              key={w.id}
              data-testid="wydatek-punktu"
              className="flex flex-wrap items-center gap-2"
            >
              <span className="min-w-0 flex-1">
                <time dateTime={w.date}>{w.date}</time> — {w.description}:{' '}
                <strong className="tabular-nums">
                  {w.kind === 'refund' ? '−' : ''}
                  {zl(w.amount)} {w.includesVat ? 'brutto' : 'netto'}
                </strong>
                {w.photos.length > 0 ? `, skanów: ${w.photos.length}` : ''}
              </span>
              <Przycisk
                rozmiar="xs"
                className={DOTYK}
                aria-label={`Usuń wydatek: ${w.description}`}
                onClick={() => wykonaj({ type: 'removeExpense', expenseId: w.id })}
              >
                Usuń
              </Przycisk>
            </li>
          ))}
        </ul>
      )}
      {blad && (
        <p role="alert" className="text-xs text-blad">
          {blad}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Przycisk
          className={DOTYK}
          aria-expanded={formularz === 'cena'}
          onClick={() => ustawFormularz((f) => (f === 'cena' ? null : 'cena'))}
        >
          Dodaj cenę planowaną
        </Przycisk>
        <Przycisk
          className={DOTYK}
          aria-expanded={formularz === 'wydatek'}
          onClick={() => ustawFormularz((f) => (f === 'wydatek' ? null : 'wydatek'))}
        >
          Dodaj wydatek
        </Przycisk>
      </div>
      {formularz === 'cena' && (
        <FormularzKwoty
          rodzaj="cena"
          cel={cel}
          dzis={dzis}
          ostrzezenie={cena !== undefined && cena.zModeluGr > 0 ? PODWOJNE_LICZENIE : null}
          naZapisz={(k) => {
            const op = operacjeCenyPlanowanej(
              projekt,
              {
                id: noweIdPozycji(new Set((costs?.items ?? []).map((x) => x.id))),
                nazwa: k.opis,
                etapId: cel.etapId,
                punktId: cel.id,
                kwotaGr: k.kwota,
                zVat: k.zVat,
                ...(k.zVat ? {} : { kluczStawki: k.vatKey }),
              },
              dane.cennik.id,
              costs?.region,
            );
            if (wykonaj(op)) ustawFormularz(null);
          }}
        />
      )}
      {formularz === 'wydatek' && (
        <FormularzKwoty
          rodzaj="wydatek"
          cel={cel}
          dzis={dzis}
          ostrzezenie={null}
          naZapisz={(k) => {
            const op = operacjeWydatkuPunktu(
              projekt,
              {
                id: noweIdWydatku(costs?.expenses ?? []),
                date: k.data,
                stageId: cel.etapId,
                ...(cel.krok === null ? {} : { stepId: cel.krok }),
                kind: 'expense',
                amount: k.kwota,
                includesVat: k.zVat,
                ...(k.zVat ? {} : { vatKey: k.vatKey }),
                description: k.opis,
                checkItemId: cel.id,
                photos: k.skany,
              },
              dane.cennik.id,
              costs?.region,
            );
            if (wykonaj(op)) ustawFormularz(null);
          }}
        />
      )}
    </section>
  );
}

interface DaneFormularza {
  opis: string;
  kwota: number;
  zVat: boolean;
  vatKey: string;
  data: string;
  skany: string[];
}

/** Wspólny mały formularz: opis, kwota, brutto/netto (+ stawka), dla wydatku także data i skan paragonu. */
function FormularzKwoty({
  rodzaj,
  cel,
  dzis,
  ostrzezenie,
  naZapisz,
}: {
  rodzaj: 'cena' | 'wydatek';
  cel: Cel;
  dzis: string;
  ostrzezenie: string | null;
  naZapisz: (d: DaneFormularza) => void;
}) {
  const id = useId();
  const [opis, ustawOpis] = useState(cel.tytul.slice(0, 120));
  const [kwota, ustawKwote] = useState('');
  const [zVat, ustawZVat] = useState(true);
  const [vatKey, ustawVatKey] = useState<string>(KLUCZE_STAWEK_VAT[0]);
  const [data, ustawData] = useState(dzis);
  const [skany, ustawSkany] = useState<string[]>([]);
  const [blad, ustawBlad] = useState<string | null>(null);
  const wydatek = rodzaj === 'wydatek';
  const wyslij = (e: FormEvent) => {
    e.preventDefault();
    const k = parsujKwote(kwota);
    if (!k.ok) return ustawBlad(k.blad);
    if (k.wartosc < 1) return ustawBlad('Kwota musi być większa od zera.');
    const o = opis.trim();
    if (o === '') return ustawBlad(wydatek ? 'Wpisz opis wydatku.' : 'Wpisz nazwę pozycji.');
    naZapisz({ opis: o, kwota: k.wartosc, zVat, vatKey, data, skany });
  };
  const nazwaFormularza = wydatek ? 'Nowy wydatek punktu' : 'Nowa cena planowana punktu';
  return (
    <form
      aria-label={nazwaFormularza}
      data-testid={wydatek ? 'formularz-wydatku-punktu' : 'formularz-ceny-punktu'}
      className="flex flex-col gap-2 rounded-pole border border-obramowanie p-2"
      onSubmit={wyslij}
    >
      {ostrzezenie && (
        <p className="text-xs text-ostrzezenie" role="note">
          {ostrzezenie}
        </p>
      )}
      <div className="flex flex-col gap-1">
        <label htmlFor={`${id}-opis`} className="text-xs text-tekst-slaby">
          {wydatek ? 'Opis wydatku' : 'Nazwa pozycji planowanej'}
        </label>
        <input
          id={`${id}-opis`}
          value={opis}
          maxLength={wydatek ? 200 : 120}
          className={POLE}
          onChange={(e) => ustawOpis(e.target.value)}
        />
      </div>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <div className="flex flex-col gap-1">
          <label htmlFor={`${id}-kwota`} className="text-xs text-tekst-slaby">
            {wydatek ? 'Kwota wydatku (zł)' : 'Cena planowana (zł)'}
          </label>
          <input
            id={`${id}-kwota`}
            value={kwota}
            inputMode="decimal"
            className={POLE}
            onChange={(e) => ustawKwote(e.target.value)}
          />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor={`${id}-vat`} className="text-xs text-tekst-slaby">
            Kwota brutto czy netto
          </label>
          <select
            id={`${id}-vat`}
            value={zVat ? 'brutto' : 'netto'}
            className={POLE}
            onChange={(e) => ustawZVat(e.target.value === 'brutto')}
          >
            <option value="brutto">brutto (z VAT)</option>
            <option value="netto">netto (bez VAT)</option>
          </select>
        </div>
        {!zVat && (
          <div className="flex flex-col gap-1">
            <label htmlFor={`${id}-stawka`} className="text-xs text-tekst-slaby">
              Stawka VAT
            </label>
            <select
              id={`${id}-stawka`}
              value={vatKey}
              className={POLE}
              onChange={(e) => ustawVatKey(e.target.value)}
            >
              {KLUCZE_STAWEK_VAT.map((k) => (
                <option key={k} value={k}>
                  {nazwaStawkiVat(k)}
                </option>
              ))}
            </select>
          </div>
        )}
        {wydatek && (
          <div className="flex flex-col gap-1">
            <label htmlFor={`${id}-data`} className="text-xs text-tekst-slaby">
              Data wydatku
            </label>
            <input
              id={`${id}-data`}
              type="date"
              value={data}
              className={POLE}
              onChange={(e) => ustawData(e.target.value)}
            />
          </div>
        )}
      </div>
      {wydatek && (
        <SzczegolyZdjecia
          nazwa="Skan paragonu"
          ids={skany}
          maks={MAKS_ZDJEC_WYDATKU}
          testid="skan-paragonu"
          naDodane={(nowe) => ustawSkany((s) => [...s, ...nowe].slice(0, MAKS_ZDJEC_WYDATKU))}
          naUsun={(z) => ustawSkany((s) => s.filter((x) => x !== z))}
        />
      )}
      {blad && (
        <p role="alert" className="text-xs text-blad">
          {blad}
        </p>
      )}
      <div>
        <Przycisk type="submit" wariant="podstawowy" className={DOTYK}>
          {wydatek ? 'Zapisz wydatek' : 'Zapisz cenę planowaną'}
        </Przycisk>
      </div>
    </form>
  );
}
