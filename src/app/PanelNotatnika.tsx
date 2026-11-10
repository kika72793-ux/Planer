import { useEffect, useId, useMemo, useRef, useState, type ChangeEvent } from 'react';
import type { Proces } from '@/budowa/proces';
import { MAKS_ZDJEC_WPISU } from '@/projekt/schemat';
import { Przycisk } from '@/ui/Przycisk';
import { opisBledu } from './bledy';
import { useMagazyn, useProjekt } from './kontekst';
import { Potwierdzenie } from './Potwierdzenie';
import {
  biezacyEtap,
  filtrujWpisy,
  NAZWA_RODZAJU,
  noweIdWpisu,
  PUSTY_FILTR,
  RODZAJE_WPISU,
  ZASTRZEZENIE_NOTATNIKA,
  type FiltrNotatnika,
  type RodzajWpisu,
  type WpisNotatnika,
} from './notatnikUi';
import type * as Zdjecia from './zdjeciaBudowy';

/** Magazyn zdjęć — osobny leniwy kawałek (IndexedDB, canvas), doczytywany przy pierwszym użyciu. */
let modulZdjec: Promise<typeof Zdjecia> | null = null;
const zdjecia = () => (modulZdjec ??= import('./zdjeciaBudowy'));

const POLE =
  'min-h-11 min-w-0 rounded-pole border border-obramowanie-mocne bg-powierzchnia px-2 py-1';
const PRZYCISK = 'min-h-11 min-w-11';
/** Ile wpisów pokazujemy naraz — „Pokaż starsze” dokłada kolejne. */
const STRONA = 20;

const mb = (b: number) => `${(b / 1_048_576).toFixed(1).replace('.', ',')} MB`;

/** Zajętość magazynu przeglądarki jako tekst albo null, gdy przeglądarka jej nie podaje. */
async function odczytajZajetosc(): Promise<string | null> {
  const m = await zdjecia();
  const z = await m.zajetosc();
  return z.ok && z.wartosc
    ? `Zajęte w tej przeglądarce: ${mb(z.wartosc.uzyteBajty)} z ${mb(z.wartosc.limitBajtow)}.`
    : null;
}

/** Miniatura zdjęcia z magazynu; brak na tym urządzeniu → zastępczy podpis. */
function Miniatura({ id, naPodglad }: { id: string; naPodglad: (id: string) => void }) {
  const [stan, ustaw] = useState<{ url: string | null; szer: number; wys: number } | 'laduje'>(
    'laduje',
  );
  useEffect(() => {
    let zywy = true;
    let adres: string | null = null;
    void zdjecia().then(async (m) => {
      const w = await m.wczytajZdjecie(id);
      if (!zywy) return;
      if (!w.ok || !w.wartosc) {
        ustaw({ url: null, szer: 0, wys: 0 });
        return;
      }
      adres = URL.createObjectURL(w.wartosc.miniatura);
      ustaw({
        url: adres,
        szer: w.wartosc.meta.miniaturaSzerokoscPx,
        wys: w.wartosc.meta.miniaturaWysokoscPx,
      });
    });
    return () => {
      zywy = false;
      if (adres) URL.revokeObjectURL(adres);
    };
  }, [id]);
  if (stan === 'laduje') {
    return <span className="text-xs text-tekst-slaby">Wczytywanie zdjęcia…</span>;
  }
  if (stan.url === null) {
    return (
      <span
        data-testid="zdjecie-brak"
        className="rounded-pole border border-dashed border-obramowanie-mocne px-2 py-1 text-xs text-tekst-slaby"
      >
        Zdjęcie jest na innym urządzeniu
      </span>
    );
  }
  return (
    <button
      type="button"
      className={`${PRZYCISK} rounded-pole border border-obramowanie p-0.5`}
      aria-label="Powiększ zdjęcie"
      onClick={() => naPodglad(id)}
    >
      <img
        data-testid="miniatura"
        src={stan.url}
        alt="Zdjęcie z budowy (miniatura)"
        width={stan.szer}
        height={stan.wys}
        className="h-16 w-auto rounded-sm"
      />
    </button>
  );
}

/**
 * Podgląd zdjęcia w pełnym rozmiarze (okno modalne): Esc, „Zamknij” i kliknięcie tła zamykają, Tab
 * zostaje w oknie, a po zamknięciu fokus wraca na element, który je otworzył (miniaturę). Zdjęcia,
 * którego nie ma w magazynie tego urządzenia, nie pokazuje — zamiast tego zastępczy podpis.
 */
function Podglad({ id, naZamknij }: { id: string; naZamknij: () => void }) {
  const [stan, ustawStan] = useState<{ url: string | null; brak: boolean }>({
    url: null,
    brak: false,
  });
  const okno = useRef<HTMLDivElement>(null);
  const zamknij = useRef<HTMLButtonElement>(null);
  // Element, który otworzył okno — po zamknięciu wraca na niego fokus.
  const [otwierajacy] = useState(() => document.activeElement);
  useEffect(() => {
    zamknij.current?.focus();
    return () => {
      if (otwierajacy instanceof HTMLElement && otwierajacy.isConnected) otwierajacy.focus();
    };
  }, [otwierajacy]);
  useEffect(() => {
    let zywy = true;
    let adres: string | null = null;
    void zdjecia().then(async (m) => {
      const w = await m.wczytajZdjecie(id);
      if (!zywy) return;
      if (!w.ok || !w.wartosc) {
        ustawStan({ url: null, brak: true });
        return;
      }
      adres = URL.createObjectURL(w.wartosc.obraz);
      ustawStan({ url: adres, brak: false });
    });
    return () => {
      zywy = false;
      if (adres) URL.revokeObjectURL(adres);
    };
  }, [id]);
  return (
    <div
      ref={okno}
      role="dialog"
      aria-modal="true"
      aria-label="Podgląd zdjęcia"
      className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-3 bg-black/70 p-3"
      onClick={(e) => {
        if (e.target === e.currentTarget) naZamknij();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') naZamknij();
        else if (e.key === 'Tab') {
          // Jedyny element do fokusu to „Zamknij” — Tab i Shift+Tab zostają na nim.
          e.preventDefault();
          zamknij.current?.focus();
        }
      }}
    >
      {stan.url && (
        <img
          src={stan.url}
          alt="Zdjęcie z budowy"
          className="max-h-[80vh] max-w-full rounded-karta"
        />
      )}
      {stan.brak && (
        <p data-testid="podglad-brak" className="rounded-karta bg-powierzchnia p-4 text-tekst">
          Zdjęcie jest na innym urządzeniu
        </p>
      )}
      {!stan.url && !stan.brak && <p className="text-white">Wczytywanie zdjęcia…</p>}
      <Przycisk ref={zamknij} className={PRZYCISK} onClick={naZamknij}>
        Zamknij
      </Przycisk>
    </div>
  );
}

interface Formularz {
  data: string;
  etap: string;
  krok: string;
  rodzaj: RodzajWpisu;
  tekst: string;
  zdjecia: string[];
}

/**
 * Notatnik budowy (E16-04b, ADR-041): prywatne wpisy z datą, etapem, rodzajem, tekstem i zdjęciami.
 * Zdjęcia leżą w IndexedDB przeglądarki, w pliku projektu jest tylko ich id. Dodanie, zmiana i usunięcie
 * wpisu to po jednej operacji (`setJournalEntry` / `removeJournalEntry`) — działa offline.
 */
export function PanelNotatnika({ proces, dzis }: { proces: Proces; dzis: string }) {
  const magazyn = useMagazyn();
  const projekt = useProjekt((s) => s.historia.projekt);
  const budowa = projekt.construction;
  const idForm = useId();
  const [blad, ustawBlad] = useState<string | null>(null);
  const [filtr, ustawFiltr] = useState<FiltrNotatnika>(PUSTY_FILTR);
  const [edytowany, ustawEdytowany] = useState<string | null>(null);
  const [podglad, ustawPodglad] = useState<string | null>(null);
  const [wysyla, ustawWysyla] = useState(false);
  const [strona, ustawStrone] = useState({ ile: STRONA, klucz: '' });
  const [zajetosc, ustawZajetosc] = useState<string | null>(null);
  const [sprzatanie, ustawSprzatanie] = useState<'zapytanie' | null>(null);
  const [wynikSprzatania, ustawWynikSprzatania] = useState<string | null>(null);
  const aparat = useRef<HTMLInputElement>(null);
  const plik = useRef<HTMLInputElement>(null);
  const etapDomyslny = useMemo(() => biezacyEtap(proces, projekt, dzis), [proces, projekt, dzis]);
  useEffect(() => {
    let zywy = true;
    void odczytajZajetosc().then((t) => {
      if (zywy) ustawZajetosc(t);
    });
    return () => {
      zywy = false;
    };
  }, []);
  const [form, ustawForm] = useState<Formularz>(() => ({
    data: dzis,
    etap: etapDomyslny,
    krok: '',
    rodzaj: 'note',
    tekst: '',
    zdjecia: [],
  }));
  const etapy = proces.etapy.filter((e) => e.wycofany !== true);
  const nazwaEtapu = (id: string) => etapy.find((e) => e.id === id)?.nazwa ?? id;
  const kroki = proces.etapy.find((e) => e.id === form.etap)?.kroki ?? [];

  if (!budowa) {
    return (
      <p className="text-sm text-tekst-slaby" data-testid="notatnik-bez-planu">
        Notatnik budowy działa razem z planem — najpierw utwórz plan budowy powyżej.
      </p>
    );
  }
  const wszystkieWpisy = filtrujWpisy(budowa.journal, filtr);
  // Lista pokazuje po `STRONA` wpisów; zmiana filtra wraca do pierwszej strony.
  const kluczFiltra = JSON.stringify(filtr);
  const ile = strona.klucz === kluczFiltra ? strona.ile : STRONA;
  const wpisy = wszystkieWpisy.slice(0, ile);

  const wyslij = (op: Parameters<ReturnType<typeof magazyn.getState>['sprobuj']>[0]): boolean => {
    const w = magazyn.getState().sprobuj(op);
    ustawBlad(w.ok ? null : opisBledu(w.blad));
    return w.ok;
  };
  const wyczysc = () => {
    ustawEdytowany(null);
    ustawForm((f) => ({ ...f, krok: '', tekst: '', zdjecia: [], rodzaj: 'note' }));
  };
  const zapisz = () => {
    const tekst = form.tekst.trim();
    if (tekst === '') {
      ustawBlad('Wpisz treść wpisu.');
      return;
    }
    const id = edytowany ?? noweIdWpisu(budowa.journal);
    const ok = wyslij({
      type: 'setJournalEntry',
      entry: {
        id,
        date: form.data,
        stageId: form.etap,
        ...(form.krok === '' ? {} : { stepId: form.krok }),
        kind: form.rodzaj,
        text: tekst,
        photos: form.zdjecia,
      },
    });
    if (ok) wyczysc();
  };
  const edytuj = (w: WpisNotatnika) => {
    ustawEdytowany(w.id);
    ustawForm({
      data: w.date,
      etap: w.stageId,
      krok: w.stepId ?? '',
      rodzaj: w.kind,
      tekst: w.text,
      zdjecia: [...w.photos],
    });
    ustawBlad(null);
  };
  const dodajPliki = async (e: ChangeEvent<HTMLInputElement>) => {
    const wybrane = [...(e.target.files ?? [])];
    e.target.value = '';
    if (wybrane.length === 0) return;
    // Wpis ma najwyżej `MAKS_ZDJEC_WPISU` zdjęć: nadmiar nie jest zapisywany w magazynie.
    const miejsce = Math.max(0, MAKS_ZDJEC_WPISU - form.zdjecia.length);
    const pliki = wybrane.slice(0, miejsce);
    const pominiete = wybrane.length - pliki.length;
    const komunikatLimitu =
      pominiete > 0
        ? `Wpis może mieć najwyżej ${MAKS_ZDJEC_WPISU} zdjęć — pominięto ${pominiete}.`
        : null;
    if (pliki.length === 0) {
      ustawBlad(komunikatLimitu);
      return;
    }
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
    ustawBlad(bladZdjecia ?? komunikatLimitu);
    if (nowe.length > 0) ustawForm((f) => ({ ...f, zdjecia: [...f.zdjecia, ...nowe] }));
  };
  const sprzatnij = async () => {
    ustawSprzatanie(null);
    const m = await zdjecia();
    const w = await m.sprzatnijZdjecia({
      projekt: magazyn.getState().historia.projekt,
      historia: magazyn.getState().historia,
    });
    ustawWynikSprzatania(
      w.ok
        ? `Usunięto ${w.wartosc.usuniete} zdjęć, zachowano ${w.wartosc.zachowane} (używane przez projekt, migawki albo cofnij).`
        : w.blad,
    );
    ustawZajetosc(await odczytajZajetosc());
  };

  return (
    <>
      <p className="mb-2 text-xs text-tekst-slaby" data-testid="zastrzezenie-notatnika">
        {ZASTRZEZENIE_NOTATNIKA}
      </p>

      <form
        aria-label={edytowany ? 'Edycja wpisu notatnika' : 'Nowy wpis notatnika'}
        className="mb-3 flex flex-col gap-2 rounded-pole border border-obramowanie p-2"
        data-testid="formularz-wpisu"
        onSubmit={(e) => {
          e.preventDefault();
          zapisz();
        }}
      >
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <div className="flex flex-col gap-1">
            <label htmlFor={`${idForm}-data`} className="text-xs text-tekst-slaby">
              Data wpisu
            </label>
            <input
              id={`${idForm}-data`}
              type="date"
              value={form.data}
              className={POLE}
              onChange={(e) => ustawForm({ ...form, data: e.target.value })}
            />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor={`${idForm}-rodzaj`} className="text-xs text-tekst-slaby">
              Rodzaj wpisu
            </label>
            <select
              id={`${idForm}-rodzaj`}
              value={form.rodzaj}
              className={POLE}
              onChange={(e) => ustawForm({ ...form, rodzaj: e.target.value as RodzajWpisu })}
            >
              {RODZAJE_WPISU.map((r) => (
                <option key={r} value={r}>
                  {NAZWA_RODZAJU[r]}
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor={`${idForm}-etap`} className="text-xs text-tekst-slaby">
              Etap wpisu
            </label>
            <select
              id={`${idForm}-etap`}
              value={form.etap}
              className={POLE}
              onChange={(e) => ustawForm({ ...form, etap: e.target.value, krok: '' })}
            >
              {etapy.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.nazwa}
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor={`${idForm}-krok`} className="text-xs text-tekst-slaby">
              Krok (opcjonalnie)
            </label>
            <select
              id={`${idForm}-krok`}
              value={form.krok}
              className={POLE}
              onChange={(e) => ustawForm({ ...form, krok: e.target.value })}
            >
              <option value="">— cały etap —</option>
              {kroki.map((k) => (
                <option key={k.id} value={k.id}>
                  {k.nazwa}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor={`${idForm}-tekst`} className="text-xs text-tekst-slaby">
            Treść wpisu
          </label>
          <textarea
            id={`${idForm}-tekst`}
            rows={3}
            maxLength={2000}
            value={form.tekst}
            className={POLE}
            onChange={(e) => ustawForm({ ...form, tekst: e.target.value })}
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Przycisk className={PRZYCISK} disabled={wysyla} onClick={() => aparat.current?.click()}>
            Zrób zdjęcie
          </Przycisk>
          <Przycisk className={PRZYCISK} disabled={wysyla} onClick={() => plik.current?.click()}>
            Dodaj zdjęcie z pliku
          </Przycisk>
          <input
            ref={aparat}
            type="file"
            accept="image/*"
            capture="environment"
            hidden
            aria-label="Zdjęcie z aparatu"
            data-testid="zdjecie-aparat"
            onChange={(e) => void dodajPliki(e)}
          />
          <input
            ref={plik}
            type="file"
            accept="image/*"
            multiple
            hidden
            aria-label="Zdjęcie z pliku"
            data-testid="zdjecie-plik"
            onChange={(e) => void dodajPliki(e)}
          />
          {wysyla && (
            <span aria-live="polite" className="text-xs text-tekst-slaby">
              Zapisuję zdjęcie…
            </span>
          )}
        </div>
        {form.zdjecia.length > 0 && (
          <ul aria-label="Zdjęcia we wpisie" className="flex flex-wrap gap-2">
            {form.zdjecia.map((z) => (
              <li key={z} className="flex items-center gap-1">
                <Miniatura id={z} naPodglad={ustawPodglad} />
                <Przycisk
                  className={PRZYCISK}
                  aria-label="Usuń zdjęcie z wpisu"
                  onClick={() =>
                    ustawForm({ ...form, zdjecia: form.zdjecia.filter((x) => x !== z) })
                  }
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
          <Przycisk type="submit" wariant="podstawowy" className={PRZYCISK}>
            {edytowany ? 'Zapisz zmiany' : 'Dodaj wpis'}
          </Przycisk>
          {edytowany && (
            <Przycisk className={PRZYCISK} onClick={wyczysc}>
              Anuluj edycję
            </Przycisk>
          )}
        </div>
      </form>

      <fieldset className="mb-2 grid grid-cols-1 gap-2 sm:grid-cols-2" data-testid="filtr-wpisow">
        <legend className="text-sm font-semibold">Filtr wpisów</legend>
        <div className="flex flex-col gap-1">
          <label htmlFor={`${idForm}-f-etap`} className="text-xs text-tekst-slaby">
            Filtr: etap
          </label>
          <select
            id={`${idForm}-f-etap`}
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
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor={`${idForm}-f-rodzaj`} className="text-xs text-tekst-slaby">
            Filtr: rodzaj
          </label>
          <select
            id={`${idForm}-f-rodzaj`}
            value={filtr.rodzaj}
            className={POLE}
            onChange={(e) => ustawFiltr({ ...filtr, rodzaj: e.target.value })}
          >
            <option value="">wszystkie rodzaje</option>
            {RODZAJE_WPISU.map((r) => (
              <option key={r} value={r}>
                {NAZWA_RODZAJU[r]}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor={`${idForm}-f-od`} className="text-xs text-tekst-slaby">
            Filtr: od dnia
          </label>
          <input
            id={`${idForm}-f-od`}
            type="date"
            value={filtr.od}
            className={POLE}
            onChange={(e) => ustawFiltr({ ...filtr, od: e.target.value })}
          />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor={`${idForm}-f-do`} className="text-xs text-tekst-slaby">
            Filtr: do dnia
          </label>
          <input
            id={`${idForm}-f-do`}
            type="date"
            value={filtr.doDnia}
            className={POLE}
            onChange={(e) => ustawFiltr({ ...filtr, doDnia: e.target.value })}
          />
        </div>
      </fieldset>

      <ul aria-label="Wpisy notatnika" className="flex flex-col gap-2">
        {wpisy.length === 0 && (
          <li className="text-sm text-tekst-slaby" data-testid="brak-wpisow">
            {budowa.journal.length === 0 ? 'Brak wpisów.' : 'Brak wpisów dla tego filtra.'}
          </li>
        )}
        {wpisy.map((w) => (
          <li
            key={w.id}
            data-testid="wpis"
            data-id={w.id}
            className="rounded-pole border border-obramowanie p-2 text-sm"
          >
            <p className="text-xs text-tekst-slaby">
              <time dateTime={w.date}>{w.date}</time> · {NAZWA_RODZAJU[w.kind]} ·{' '}
              {nazwaEtapu(w.stageId)}
            </p>
            <p className="whitespace-pre-wrap">{w.text}</p>
            {w.photos.length > 0 && (
              <ul aria-label="Zdjęcia wpisu" className="mt-1 flex flex-wrap gap-2">
                {w.photos.map((z) => (
                  <li key={z}>
                    <Miniatura id={z} naPodglad={ustawPodglad} />
                  </li>
                ))}
              </ul>
            )}
            <div className="mt-1 flex gap-2">
              <Przycisk
                className={PRZYCISK}
                aria-label={`Edytuj wpis z dnia ${w.date}`}
                onClick={() => edytuj(w)}
              >
                Edytuj
              </Przycisk>
              <Przycisk
                className={PRZYCISK}
                aria-label={`Usuń wpis z dnia ${w.date}`}
                onClick={() => {
                  if (wyslij({ type: 'removeJournalEntry', entryId: w.id }) && edytowany === w.id) {
                    wyczysc();
                  }
                }}
              >
                Usuń
              </Przycisk>
            </div>
          </li>
        ))}
      </ul>
      {wszystkieWpisy.length > wpisy.length && (
        <Przycisk
          className={`mt-2 ${PRZYCISK}`}
          onClick={() => ustawStrone({ ile: ile + STRONA, klucz: kluczFiltra })}
        >
          Pokaż starsze ({wszystkieWpisy.length - wpisy.length})
        </Przycisk>
      )}

      <section
        aria-label="Zdjęcia w tej przeglądarce"
        className="mt-4 border-t border-obramowanie pt-3 text-sm"
        data-testid="sprzatanie-zdjec"
      >
        <h4 className="font-semibold">Zdjęcia w tej przeglądarce</h4>
        <p className="text-xs text-tekst-slaby" data-testid="zajetosc-zdjec">
          {zajetosc ?? 'Zajętość magazynu nie jest dostępna.'}
        </p>
        <Przycisk className={`mt-1 ${PRZYCISK}`} onClick={() => ustawSprzatanie('zapytanie')}>
          Sprzątanie zdjęć
        </Przycisk>
        {wynikSprzatania && (
          <p role="status" className="mt-1 text-xs" data-testid="wynik-sprzatania">
            {wynikSprzatania}
          </p>
        )}
      </section>
      {sprzatanie && (
        <Potwierdzenie
          tytul="Sprzątanie zdjęć"
          opis="Usunie z tej przeglądarki zdjęcia, których nie używa bieżący projekt, żadna migawka ani krok cofnij/ponów. Zdjęć z ostatniej godziny nie rusza. Tego nie da się cofnąć."
          pozycje={[]}
          zatwierdz="Usuń nieużywane zdjęcia"
          naAnuluj={() => ustawSprzatanie(null)}
          naZgode={() => void sprzatnij()}
        />
      )}
      {podglad && <Podglad id={podglad} naZamknij={() => ustawPodglad(null)} />}
    </>
  );
}
