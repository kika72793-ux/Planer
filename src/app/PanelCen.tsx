import { useEffect, useId, useMemo, useState } from 'react';
import {
  aktualneNotowania,
  bruttoNotowania,
  cenaZNotowania,
  historiaCen,
  type CelNotowania,
} from '@/koszty/bazaCen';
import type { Cennik } from '@/koszty/cennik';
import { szablonPoprawny } from '@/koszty/linkiSklepow';
import { formatujKwote, parsujKwote } from '@/koszty/kwoty';
import {
  REGIONY_KOSZTORYSU,
  type JednostkaZakupu,
  type Notowanie,
  type Operacja,
  type Projekt,
  type Sklep,
} from '@/projekt/schemat';
import { Przycisk } from '@/ui/Przycisk';
import type { Wynik } from '@/wspolne/wynik';
import { wczytajDaneCen, type DaneCen } from './daneCen';
import {
  LISTA_JEDNOSTEK_ZAKUPU,
  LISTA_RODZAJOW_SKLEPU,
  LISTA_ZRODEL_CENY,
  MARGINES_WYKRESU,
  NAZWA_JEDNOSTKI_ZAKUPU,
  NAZWA_RODZAJU_SKLEPU,
  NAZWA_ZRODLA_CENY,
  noweIdCen,
  opisBleduCen,
  opisWieku,
  punktyWykresu,
  WYSOKOSC_WYKRESU,
} from './cenyUi';
import { useMagazyn, useProjekt } from './kontekst';
import { kwotaDoEdycji, NAZWA_REGIONU } from './kosztorysUi';
import { Potwierdzenie } from './Potwierdzenie';
import { PrzyciskPomocy } from './PrzyciskPomocy';

/**
 * Sekcja „Ceny i sklepy” (E18-01e, ADR-047) — leniwy kawałek panelu „Kosztorys”: lista sklepów
 * (dodaj, edytuj, usuń z potwierdzeniem), notowania cen pozycji i materiałów (aktualne per sklep,
 * formularz, historia jako tabela i wykres SVG), „Użyj w kosztorysie” (jedna operacja
 * `setPriceOverride`). Ceny pochodzą tylko od użytkownika — żadnego pobierania stron sklepów.
 * Miejsce na import i eksport pliku cen: E18-02f.
 */

const DOTYK = 'max-sm:min-h-11 max-sm:min-w-11';
const POLE =
  'min-w-0 rounded-pole border border-obramowanie-mocne bg-powierzchnia px-2 py-1 max-sm:min-h-11';
const STRONA_HISTORII = 20;

type Koszty = NonNullable<Projekt['costs']>;

function useDaneCen(): { wynik: Wynik<DaneCen, string[]> | null; ponow: () => void } {
  const [wynik, ustaw] = useState<Wynik<DaneCen, string[]> | null>(null);
  const [proba, ustawProbe] = useState(0);
  useEffect(() => {
    let zywy = true;
    void wczytajDaneCen().then((w) => {
      if (zywy) ustaw(w);
    });
    return () => {
      zywy = false;
    };
  }, [proba]);
  return {
    wynik,
    ponow: () => {
      ustaw(null);
      ustawProbe((p) => p + 1);
    },
  };
}

/** Wykonanie operacji z komunikatem odrzucenia (albo `null`). */
function useOperacja() {
  const magazyn = useMagazyn();
  const [blad, ustawBlad] = useState<string | null>(null);
  const wykonaj = (op: Operacja): boolean => {
    const w = magazyn.getState().sprobuj(op);
    ustawBlad(w.ok ? null : opisBleduCen(w.blad));
    return w.ok;
  };
  return { blad, ustawBlad, wykonaj };
}

const Blad = ({ tekst }: { tekst: string | null }) =>
  tekst ? (
    <p role="alert" className="my-1 text-sm text-blad">
      {tekst}
    </p>
  ) : null;

function Etykieta({ id, tekst }: { id: string; tekst: string }) {
  return (
    <label htmlFor={id} className="text-xs text-tekst-slaby">
      {tekst}
    </label>
  );
}

export function SekcjaCenISklepow({ cennik, dzis }: { cennik: Cennik; dzis: string }) {
  const idNaglowka = useId();
  const { wynik, ponow } = useDaneCen();
  const costs = useProjekt((s) => s.historia.projekt.costs);
  if (!costs) return null;
  return (
    <section aria-labelledby={idNaglowka} className="mt-4" data-testid="ceny-sklepy">
      <div className="flex flex-wrap items-center gap-2">
        <h3 id={idNaglowka} className="mr-auto text-sm font-semibold">
          Ceny i sklepy
        </h3>
        <PrzyciskPomocy panel="ceny-sklepy" tytul="Ceny i sklepy" />
      </div>
      <p className="mb-2 text-xs text-tekst-slaby">
        Ceny wpisujesz sam, z paragonu, półki, oferty albo strony obejrzanej samodzielnie. Aplikacja
        niczego nie pobiera ze sklepów.
      </p>
      <Sklepy costs={costs} />
      {wynik === null && <p className="mt-2 text-sm text-tekst-slaby">Ładowanie: ceny…</p>}
      {wynik && !wynik.ok && (
        <div role="alert" className="mt-2 text-sm text-blad">
          <p>Nie udało się wczytać danych cen.</p>
          <Przycisk className={`mt-2 ${DOTYK}`} onClick={ponow}>
            Spróbuj ponownie
          </Przycisk>
        </div>
      )}
      {wynik?.ok && (
        <NotowaniaPozycji costs={costs} cennik={cennik} dane={wynik.wartosc} dzis={dzis} />
      )}
    </section>
  );
}

/* ----------------------------------------------------------------------------------- sklepy */

interface FormularzSklepu {
  nazwa: string;
  region: Sklep['region'];
  rodzaj: Sklep['kind'];
  dostawa: string;
  dostawaZVat: boolean;
  szablon: string;
  notatka: string;
}

const PUSTY_SKLEP: FormularzSklepu = {
  nazwa: '',
  region: 'PL',
  rodzaj: 'store',
  dostawa: '',
  dostawaZVat: true,
  szablon: '',
  notatka: '',
};

const doFormularza = (s: Sklep): FormularzSklepu => ({
  nazwa: s.name,
  region: s.region,
  rodzaj: s.kind,
  dostawa: s.delivery ? kwotaDoEdycji(s.delivery.amount) : '',
  dostawaZVat: s.delivery?.includesVat ?? true,
  szablon: s.searchUrl ?? '',
  notatka: s.note ?? '',
});

function Sklepy({ costs }: { costs: Koszty }) {
  const id = useId();
  const sklepy = costs.shops ?? [];
  const { blad, ustawBlad, wykonaj } = useOperacja();
  const [edytowany, ustawEdytowany] = useState<string | null>(null);
  const [form, ustawForm] = useState<FormularzSklepu>(PUSTY_SKLEP);
  const [doUsuniecia, ustawDoUsuniecia] = useState<Sklep | null>(null);
  const zmien = (z: Partial<FormularzSklepu>) => ustawForm((f) => ({ ...f, ...z }));
  const liczba = (sklepId: string) =>
    (costs.quotes ?? []).filter((n) => n.shopId === sklepId).length;

  const zapisz = () => {
    const nazwa = form.nazwa.trim();
    if (nazwa === '') return ustawBlad('Wpisz nazwę sklepu.');
    let dostawa: Sklep['delivery'];
    if (form.dostawa.trim() !== '') {
      const k = parsujKwote(form.dostawa);
      if (!k.ok) return ustawBlad(`Koszt dostawy: ${k.blad}`);
      dostawa = { amount: k.wartosc, includesVat: form.dostawaZVat };
    }
    const szablon = form.szablon.trim();
    if (szablon !== '') {
      const poprawny = szablonPoprawny(szablon);
      if (!poprawny.ok) return ustawBlad(`Szablon wyszukiwania: ${poprawny.blad}`);
    }
    const notatka = form.notatka.trim();
    const sklep: Sklep = {
      id:
        edytowany ??
        noweIdCen(
          'sklep',
          new Set([...sklepy.map((s) => s.id), ...(costs.quotes ?? []).map((n) => n.id)]),
        ),
      name: nazwa,
      region: form.region,
      kind: form.rodzaj,
      ...(szablon === '' ? {} : { searchUrl: szablon }),
      ...(dostawa ? { delivery: dostawa } : {}),
      ...(notatka === '' ? {} : { note: notatka }),
    };
    if (wykonaj({ type: 'setShop', shop: sklep })) {
      ustawEdytowany(null);
      ustawForm(PUSTY_SKLEP);
    }
  };

  return (
    <section aria-label="Sklepy" data-testid="sklepy">
      <h4 className="text-sm font-semibold">Sklepy ({sklepy.length})</h4>
      {sklepy.length === 0 ? (
        <p className="text-sm text-tekst-slaby">Nie dodano jeszcze żadnego sklepu.</p>
      ) : (
        <ul className="flex flex-col gap-1 text-sm">
          {sklepy.map((s) => (
            <li
              key={s.id}
              data-testid="sklep"
              data-sklep={s.id}
              className="flex flex-wrap items-center justify-between gap-1 rounded-pole border border-obramowanie p-2"
            >
              <span>
                <strong>{s.name}</strong> — {NAZWA_RODZAJU_SKLEPU[s.kind]},{' '}
                {NAZWA_REGIONU[s.region] ?? s.region}
                {s.delivery
                  ? `, dostawa ${formatujKwote(s.delivery.amount)} ${s.delivery.includesVat ? 'z VAT' : 'netto'}`
                  : ''}
                , notowań: {liczba(s.id)}
                {s.searchUrl !== undefined && !szablonPoprawny(s.searchUrl).ok && (
                  <span role="status" className="block text-blad">
                    Link sklepu niepoprawny — popraw w edycji
                  </span>
                )}
              </span>
              <span className="flex gap-1">
                <Przycisk
                  rozmiar="xs"
                  className={DOTYK}
                  aria-label={`Edytuj sklep ${s.name}`}
                  onClick={() => {
                    ustawEdytowany(s.id);
                    ustawForm(doFormularza(s));
                    ustawBlad(null);
                  }}
                >
                  Edytuj
                </Przycisk>
                <Przycisk
                  rozmiar="xs"
                  className={DOTYK}
                  aria-label={`Usuń sklep ${s.name}`}
                  onClick={() => ustawDoUsuniecia(s)}
                >
                  Usuń
                </Przycisk>
              </span>
            </li>
          ))}
        </ul>
      )}
      <form
        aria-label={edytowany ? 'Edycja sklepu' : 'Nowy sklep'}
        className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault();
          zapisz();
        }}
      >
        <div className="flex flex-col gap-1">
          <Etykieta id={`${id}-nazwa`} tekst="Nazwa sklepu" />
          <input
            id={`${id}-nazwa`}
            value={form.nazwa}
            maxLength={80}
            className={POLE}
            onChange={(e) => zmien({ nazwa: e.target.value })}
          />
        </div>
        <div className="flex flex-col gap-1">
          <Etykieta id={`${id}-region`} tekst="Region sklepu" />
          <select
            id={`${id}-region`}
            value={form.region}
            className={POLE}
            onChange={(e) => zmien({ region: e.target.value as Sklep['region'] })}
          >
            {REGIONY_KOSZTORYSU.map((r) => (
              <option key={r} value={r}>
                {NAZWA_REGIONU[r] ?? r}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-1">
          <Etykieta id={`${id}-rodzaj`} tekst="Rodzaj sklepu" />
          <select
            id={`${id}-rodzaj`}
            value={form.rodzaj}
            className={POLE}
            onChange={(e) => zmien({ rodzaj: e.target.value as Sklep['kind'] })}
          >
            {LISTA_RODZAJOW_SKLEPU.map((r) => (
              <option key={r} value={r}>
                {NAZWA_RODZAJU_SKLEPU[r]}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-1">
          <Etykieta id={`${id}-dostawa`} tekst="Koszt dostawy (zł, puste — brak)" />
          <input
            id={`${id}-dostawa`}
            value={form.dostawa}
            inputMode="decimal"
            className={POLE}
            onChange={(e) => zmien({ dostawa: e.target.value })}
          />
        </div>
        <label className="flex items-center gap-2 text-sm max-sm:min-h-11">
          <input
            type="checkbox"
            checked={form.dostawaZVat}
            onChange={(e) => zmien({ dostawaZVat: e.target.checked })}
          />
          Koszt dostawy z VAT
        </label>
        <div className="flex flex-col gap-1">
          <Etykieta id={`${id}-szablon`} tekst="Szablon wyszukiwania (https, z jednym {q})" />
          <input
            id={`${id}-szablon`}
            value={form.szablon}
            maxLength={300}
            inputMode="url"
            className={POLE}
            onChange={(e) => zmien({ szablon: e.target.value })}
          />
        </div>
        <div className="flex flex-col gap-1 sm:col-span-2">
          <Etykieta id={`${id}-notatka`} tekst="Notatka o sklepie" />
          <input
            id={`${id}-notatka`}
            value={form.notatka}
            maxLength={200}
            className={POLE}
            onChange={(e) => zmien({ notatka: e.target.value })}
          />
        </div>
        <div className="flex flex-wrap gap-2 sm:col-span-2">
          <Przycisk type="submit" className={DOTYK}>
            {edytowany ? 'Zapisz sklep' : 'Dodaj sklep'}
          </Przycisk>
          {edytowany && (
            <Przycisk
              className={DOTYK}
              onClick={() => {
                ustawEdytowany(null);
                ustawForm(PUSTY_SKLEP);
                ustawBlad(null);
              }}
            >
              Anuluj edycję
            </Przycisk>
          )}
        </div>
      </form>
      <Blad tekst={blad} />
      {doUsuniecia && (
        <Potwierdzenie
          tytul={`Usunąć sklep „${doUsuniecia.name}”?`}
          opis="Razem ze sklepem znikną jego notowania cen. „Cofnij” przywraca wszystko."
          pozycje={[`To usunie ${liczba(doUsuniecia.id)} notowań.`]}
          zatwierdz="Usuń sklep"
          naAnuluj={() => ustawDoUsuniecia(null)}
          naZgode={() => {
            wykonaj({ type: 'removeShop', shopId: doUsuniecia.id });
            ustawDoUsuniecia(null);
          }}
        />
      )}
    </section>
  );
}

/* --------------------------------------------------------------------------- notowania celu */

function NotowaniaPozycji({
  costs,
  cennik,
  dane,
  dzis,
}: {
  costs: Koszty;
  cennik: Cennik;
  dane: DaneCen;
  dzis: string;
}) {
  const id = useId();
  const materialy = dane.materialy?.materialy ?? [];
  const [wybor, ustawWybor] = useState(() => {
    const zNotowaniem = (costs.quotes ?? [])[0]?.target;
    return zNotowaniem
      ? `${zNotowaniem.kind}:${zNotowaniem.id}`
      : `price-item:${cennik.pozycje[0]?.id ?? ''}`;
  });
  const [rodzaj, ...reszta] = wybor.split(':');
  const cel: CelNotowania = {
    kind: rodzaj === 'material' ? 'material' : 'price-item',
    id: reszta.join(':'),
  };
  const poz = cel.kind === 'price-item' ? cennik.pozycje.find((p) => p.id === cel.id) : undefined;
  const mat = cel.kind === 'material' ? materialy.find((m) => m.id === cel.id) : undefined;
  const nazwa = poz?.nazwa ?? mat?.nazwa ?? cel.id;
  const jednostka: JednostkaZakupu = poz?.jednostka ?? mat?.jednostkaZakupu ?? 'szt';
  return (
    <section aria-label="Notowania cen" className="mt-3" data-testid="notowania-pozycji">
      <h4 className="text-sm font-semibold">Notowania cen</h4>
      <div className="mb-2 flex flex-col gap-1">
        <Etykieta id={`${id}-cel`} tekst="Pozycja lub materiał" />
        <select
          id={`${id}-cel`}
          value={wybor}
          className={POLE}
          onChange={(e) => ustawWybor(e.target.value)}
        >
          <optgroup label="Pozycje cennika">
            {cennik.pozycje.map((p) => (
              <option key={p.id} value={`price-item:${p.id}`}>
                {p.nazwa}
              </option>
            ))}
          </optgroup>
          {materialy.length > 0 && (
            <optgroup label="Materiały">
              {materialy.map((m) => (
                <option key={m.id} value={`material:${m.id}`}>
                  {m.nazwa}
                </option>
              ))}
            </optgroup>
          )}
        </select>
      </div>
      <CenyCeluTresc
        key={wybor}
        cel={cel}
        nazwa={nazwa}
        jednostka={jednostka}
        stawkaBp={null}
        dzis={dzis}
        dane={dane}
      />
    </section>
  );
}

/**
 * „Ceny w sklepach” przy wierszu kosztorysu: notowania aktualne per sklep, formularz i historia
 * jednej pozycji. Dane (próg nieaktualności) doczytuje samo.
 */
export function CenyCelu({
  cel,
  nazwa,
  jednostka,
  stawkaBp,
  dzis,
}: {
  cel: CelNotowania;
  nazwa: string;
  jednostka: JednostkaZakupu;
  stawkaBp: number | null;
  dzis: string;
}) {
  const { wynik, ponow } = useDaneCen();
  if (wynik === null) return <p className="text-sm text-tekst-slaby">Ładowanie: ceny…</p>;
  if (!wynik.ok) {
    return (
      <div role="alert" className="text-sm text-blad">
        <p>Nie udało się wczytać danych cen.</p>
        <Przycisk className={`mt-2 ${DOTYK}`} onClick={ponow}>
          Spróbuj ponownie
        </Przycisk>
      </div>
    );
  }
  return (
    <CenyCeluTresc
      cel={cel}
      nazwa={nazwa}
      jednostka={jednostka}
      stawkaBp={stawkaBp}
      dzis={dzis}
      dane={wynik.wartosc}
    />
  );
}

function CenyCeluTresc({
  cel,
  nazwa,
  jednostka,
  stawkaBp,
  dzis,
  dane,
}: {
  cel: CelNotowania;
  nazwa: string;
  jednostka: JednostkaZakupu;
  stawkaBp: number | null;
  dzis: string;
  dane: DaneCen;
}) {
  const projekt = useProjekt((s) => s.historia.projekt);
  const costs = projekt.costs;
  const { blad, ustawBlad, wykonaj } = useOperacja();
  const id = useId();
  const sklepy = useMemo(() => costs?.shops ?? [], [costs?.shops]);
  const [sklepId, ustawSklep] = useState('');
  const [kwota, ustawKwote] = useState('');
  const [zVat, ustawZVat] = useState(true);
  const [jedn, ustawJedn] = useState<JednostkaZakupu>(jednostka);
  const [data, ustawDate] = useState(dzis);
  const [zrodlo, ustawZrodlo] = useState<Notowanie['source']['kind']>('receipt');
  const [produkt, ustawProdukt] = useState('');
  const [ile, ustawIle] = useState(STRONA_HISTORII);
  const historia = useMemo(() => historiaCen(projekt, cel), [projekt, cel]);
  if (!costs) return null;
  const aktualne = aktualneNotowania(projekt, cel, dzis, dane.ustawienia);
  const sklep = (sid: string) => sklepy.find((s) => s.id === sid);
  const wybrany = sklepId !== '' && sklep(sklepId) ? sklepId : (sklepy[0]?.id ?? '');
  const uzywane = cel.kind === 'price-item' ? costs.prices[cel.id]?.quoteId : undefined;

  const dodaj = () => {
    const k = parsujKwote(kwota);
    if (wybrany === '') return ustawBlad('Najpierw dodaj sklep.');
    if (!k.ok) return ustawBlad(k.blad);
    if (k.wartosc < 1) return ustawBlad('Kwota musi być większa od zera.');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(data)) return ustawBlad('Wpisz datę notowania.');
    const zajete = new Set([...sklepy.map((s) => s.id), ...(costs.quotes ?? []).map((n) => n.id)]);
    const nazwaProduktu = produkt.trim();
    const notowanie: Notowanie = {
      id: noweIdCen('notowanie', zajete),
      target: cel,
      shopId: wybrany,
      amount: k.wartosc,
      includesVat: zVat,
      unit: jedn,
      date: data,
      source: { kind: zrodlo },
      ...(nazwaProduktu === '' ? {} : { product: nazwaProduktu }),
    };
    if (wykonaj({ type: 'setPriceQuote', quote: notowanie })) {
      ustawKwote('');
      ustawProdukt('');
    }
  };

  return (
    <div data-testid="ceny-celu" data-cel={`${cel.kind}:${cel.id}`}>
      {aktualne.length === 0 ? (
        <p className="text-sm text-tekst-slaby" data-testid="brak-notowan">
          Brak notowań dla: {nazwa}.
        </p>
      ) : (
        <ul className="flex flex-col gap-2" aria-label={`Aktualne ceny w sklepach: ${nazwa}`}>
          {aktualne.map((a) => {
            const s = sklep(a.sklepId);
            const n = a.notowanie;
            const brutto = bruttoNotowania(n, stawkaBp);
            const innaJednostka = n.unit !== jednostka;
            return (
              <li
                key={a.sklepId}
                data-testid="notowanie-aktualne"
                data-sklep={a.sklepId}
                className="rounded-pole border border-obramowanie p-2 text-sm"
              >
                <p className="font-medium">{s?.name ?? a.sklepId}</p>
                <p className="tabular-nums" data-gr={n.amount}>
                  {formatujKwote(n.amount)} {n.includesVat ? 'z VAT' : 'netto'} /{' '}
                  {NAZWA_JEDNOSTKI_ZAKUPU[n.unit]}
                  {!n.includesVat && brutto !== null ? ` (brutto ${formatujKwote(brutto)})` : ''}
                </p>
                <p className="text-xs text-tekst-slaby">
                  {n.date} ({opisWieku(a.wiekDni)}) · {NAZWA_ZRODLA_CENY[n.source.kind]}
                  {n.product ? ` · ${n.product}` : ''}
                </p>
                {a.nieaktualne && (
                  <p className="text-xs text-ostrzezenie" data-testid="plakietka-nieaktualna">
                    może być nieaktualna
                  </p>
                )}
                {innaJednostka && (
                  <p className="text-xs text-ostrzezenie">
                    Inna jednostka ({NAZWA_JEDNOSTKI_ZAKUPU[n.unit]}) niż w pozycji (
                    {NAZWA_JEDNOSTKI_ZAKUPU[jednostka]}).
                  </p>
                )}
                {cel.kind === 'price-item' && s && !innaJednostka && (
                  <Przycisk
                    rozmiar="xs"
                    className={`mt-1 ${DOTYK}`}
                    aria-label={`${uzywane === n.id ? 'Użyte w kosztorysie' : 'Użyj w kosztorysie'}: ${s.name}, ${nazwa}`}
                    disabled={uzywane === n.id}
                    onClick={() =>
                      wykonaj({
                        type: 'setPriceOverride',
                        itemId: cel.id,
                        price: cenaZNotowania(n, s),
                      })
                    }
                  >
                    {uzywane === n.id ? 'Użyte w kosztorysie' : 'Użyj w kosztorysie'}
                  </Przycisk>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <form
        aria-label={`Nowe notowanie: ${nazwa}`}
        className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault();
          dodaj();
        }}
      >
        <div className="flex flex-col gap-1">
          <Etykieta id={`${id}-sklep`} tekst={`Sklep notowania: ${nazwa}`} />
          <select
            id={`${id}-sklep`}
            value={wybrany}
            className={POLE}
            onChange={(e) => ustawSklep(e.target.value)}
          >
            {sklepy.length === 0 && <option value="">(najpierw dodaj sklep)</option>}
            {sklepy.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-1">
          <Etykieta id={`${id}-kwota`} tekst={`Kwota notowania (zł): ${nazwa}`} />
          <input
            id={`${id}-kwota`}
            value={kwota}
            inputMode="decimal"
            className={POLE}
            onChange={(e) => ustawKwote(e.target.value)}
          />
        </div>
        <label className="flex items-center gap-2 text-sm max-sm:min-h-11">
          <input type="checkbox" checked={zVat} onChange={(e) => ustawZVat(e.target.checked)} />
          Kwota z VAT
        </label>
        <div className="flex flex-col gap-1">
          <Etykieta id={`${id}-jedn`} tekst={`Jednostka notowania: ${nazwa}`} />
          <select
            id={`${id}-jedn`}
            value={jedn}
            className={POLE}
            onChange={(e) => ustawJedn(e.target.value as JednostkaZakupu)}
          >
            {LISTA_JEDNOSTEK_ZAKUPU.map((j) => (
              <option key={j} value={j}>
                {NAZWA_JEDNOSTKI_ZAKUPU[j]}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-1">
          <Etykieta id={`${id}-data`} tekst={`Data notowania: ${nazwa}`} />
          <input
            id={`${id}-data`}
            type="date"
            value={data}
            className={POLE}
            onChange={(e) => ustawDate(e.target.value)}
          />
        </div>
        <div className="flex flex-col gap-1">
          <Etykieta id={`${id}-zrodlo`} tekst={`Źródło ceny: ${nazwa}`} />
          <select
            id={`${id}-zrodlo`}
            value={zrodlo}
            className={POLE}
            onChange={(e) => ustawZrodlo(e.target.value as Notowanie['source']['kind'])}
          >
            {LISTA_ZRODEL_CENY.map((r) => (
              <option key={r} value={r}>
                {NAZWA_ZRODLA_CENY[r]}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-1 sm:col-span-2">
          <Etykieta id={`${id}-produkt`} tekst={`Produkt (opcjonalnie): ${nazwa}`} />
          <input
            id={`${id}-produkt`}
            value={produkt}
            maxLength={120}
            className={POLE}
            onChange={(e) => ustawProdukt(e.target.value)}
          />
        </div>
        <div className="sm:col-span-2">
          <Przycisk type="submit" className={DOTYK} disabled={sklepy.length === 0}>
            Dodaj notowanie
          </Przycisk>
        </div>
      </form>
      <Blad tekst={blad} />

      {historia.length > 0 && (
        <Historia
          historia={historia}
          nazwa={nazwa}
          nazwaSklepu={(sid) => sklep(sid)?.name ?? sid}
          ile={ile}
          wiecej={() => ustawIle((i) => i + STRONA_HISTORII)}
          usun={(qid) => wykonaj({ type: 'removePriceQuote', quoteId: qid })}
        />
      )}
    </div>
  );
}

function Historia({
  historia,
  nazwa,
  nazwaSklepu,
  ile,
  wiecej,
  usun,
}: {
  historia: readonly Notowanie[];
  nazwa: string;
  nazwaSklepu: (id: string) => string;
  ile: number;
  wiecej: () => void;
  usun: (id: string) => void;
}) {
  const idTabeli = useId();
  const krok = historia.length > 100 ? 6 : 28;
  const { punkty, maksGr } = useMemo(() => punktyWykresu(historia, krok), [historia, krok]);
  const szerokosc = Math.max(240, 32 + punkty.length * krok);
  const wysokosc = WYSOKOSC_WYKRESU + MARGINES_WYKRESU + 8;
  const dolna = MARGINES_WYKRESU + WYSOKOSC_WYKRESU;
  const widoczne = historia.slice(0, ile);
  return (
    <div className="mt-3" data-testid="historia-cen">
      <h5 className="text-sm font-semibold">Historia notowań: {nazwa}</h5>
      <div
        className="overflow-x-auto"
        tabIndex={0}
        role="region"
        aria-label={`Wykres historii cen — przewijany: ${nazwa}`}
      >
        <svg
          role="img"
          aria-label={`Wykres historii cen: ${nazwa}; wartości w tabeli poniżej`}
          aria-describedby={idTabeli}
          width={szerokosc}
          height={wysokosc}
          data-testid="wykres-cen"
          data-max-gr={maksGr}
          data-wysokosc-px={WYSOKOSC_WYKRESU}
          data-dolna-px={dolna}
          className="block"
        >
          <line x1={0} x2={szerokosc} y1={dolna} y2={dolna} className="stroke-obramowanie" />
          {punkty.length > 1 && (
            <polyline
              fill="none"
              strokeWidth="1"
              className="stroke-obramowanie-mocne"
              points={punkty.map((p) => `${p.x},${p.y}`).join(' ')}
            />
          )}
          {punkty.map((p) => (
            <circle
              key={p.id}
              data-testid="punkt-wykresu"
              data-gr={p.gr}
              data-data={p.data}
              data-sklep={p.sklepId}
              cx={p.x}
              cy={p.y}
              r={4}
              className="fill-budzet-wydatki"
            />
          ))}
        </svg>
      </div>
      <table id={idTabeli} className="mt-1 w-full text-left text-xs" data-testid="tabela-historii">
        <caption className="sr-only">Historia notowań: {nazwa}</caption>
        <thead>
          <tr>
            <th scope="col">Data</th>
            <th scope="col">Sklep</th>
            <th scope="col">Kwota</th>
            <th scope="col">Źródło</th>
            <th scope="col">
              <span className="sr-only">Akcje</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {widoczne.map((n) => (
            <tr key={n.id} data-testid="wiersz-historii" data-gr={n.amount}>
              <td>{n.date}</td>
              <td>{nazwaSklepu(n.shopId)}</td>
              <td className="tabular-nums">
                {formatujKwote(n.amount)} {n.includesVat ? 'z VAT' : 'netto'} /{' '}
                {NAZWA_JEDNOSTKI_ZAKUPU[n.unit]}
              </td>
              <td>{NAZWA_ZRODLA_CENY[n.source.kind]}</td>
              <td>
                <Przycisk
                  rozmiar="xs"
                  className={DOTYK}
                  aria-label={`Usuń notowanie z ${n.date}, ${nazwaSklepu(n.shopId)}: ${nazwa}`}
                  onClick={() => usun(n.id)}
                >
                  Usuń
                </Przycisk>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {historia.length > ile && (
        <Przycisk rozmiar="xs" className={`mt-1 ${DOTYK}`} onClick={wiecej}>
          Pokaż więcej ({historia.length - ile})
        </Przycisk>
      )}
    </div>
  );
}
