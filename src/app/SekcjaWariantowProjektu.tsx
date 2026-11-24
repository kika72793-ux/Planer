import { lazy, Suspense, useCallback, useEffect, useId, useState } from 'react';
import type { Projekt } from '@/projekt/schemat';
import { Przycisk } from '@/ui/Przycisk';
import {
  LIMIT_WARIANTOW,
  MAKS_NAZWA_WARIANTU,
  MAKS_NOTATKA_WARIANTU,
  listaWariantow,
  usunWariant,
  wczytajWariant,
  zapiszWariant,
  type OpisWariantu,
} from '@/zapis/warianty';
import { KOSZTORYS_WLACZONY, funkcjaWlaczona } from './funkcje';
import { useMagazyn, useProjekt } from './kontekst';
import { Potwierdzenie } from './Potwierdzenie';
import {
  podsumujProjekt,
  porownajWarianty,
  type PodsumowanieProjektu,
  type WierszPorownania,
} from './porownanieWariantow';
import type { Komunikat } from './plikProjektu';
import { PrzyciskPomocy } from './PrzyciskPomocy';

/**
 * Sekcja „Warianty” w karcie „Projekt” (E22-11b, ADR-051 p. 5; funkcja `warianty`): do 10 kopii projektu
 * bez historii w tej przeglądarce — zapis z nazwą i notatką rewizji, lista, porównanie z bieżącym, pobranie
 * jako plik, przywrócenie (migawka `przed-przywroceniem-wariantu`, potem podmiana projektu) i usunięcie.
 * Moduł leniwy — doczytuje się razem z kartą „Projekt”.
 */

const ZapisPliku = lazy(() => import('./OknoRodo').then((m) => ({ default: m.ZapisPliku })));

const POLE =
  'w-full rounded-pole border border-obramowanie-mocne bg-powierzchnia px-2 py-1 max-sm:min-h-11';

/** Koszt brutto z kosztorysu (grosze) albo `null` — kosztorys wyłączony, niedostępny albo bez żadnej ceny. */
async function kosztBrutto(projekt: Projekt): Promise<{ gr: number; niepelny: boolean } | null> {
  if (!KOSZTORYS_WLACZONY || !funkcjaWlaczona('kosztorys')) return null;
  try {
    const dzis = (await import('./dzien')).dzisiaj();
    const k = await (await import('./PanelKosztorysu')).kosztorysProjektu(projekt, dzis);
    if (k === null) return null;
    const gr = Number(k.kosztorys.razem.bruttoGr);
    // Kosztorys bez żadnej ceny nie ma kosztu do porównania (zamiast mylącego „0,00 zł”).
    return gr === 0 && k.kosztorys.niepelny ? null : { gr, niepelny: k.kosztorys.niepelny };
  } catch {
    return null;
  }
}

interface Porownanie {
  id: string;
  nazwa: string;
  wiersze: WierszPorownania[];
  niepelnyKoszt: boolean;
}

async function policzPorownanie(
  biezacy: Projekt,
  opis: OpisWariantu,
): Promise<Porownanie | string> {
  const w = await wczytajWariant(opis.id);
  if (!w.ok) return w.blad;
  const [kb, kw] = await Promise.all([kosztBrutto(biezacy), kosztBrutto(w.wartosc.projekt)]);
  const podsumuj = (p: Projekt, k: { gr: number } | null): PodsumowanieProjektu =>
    podsumujProjekt(p, k?.gr ?? null);
  return {
    id: opis.id,
    nazwa: opis.name,
    wiersze: porownajWarianty(podsumuj(biezacy, kb), podsumuj(w.wartosc.projekt, kw)),
    niepelnyKoszt: Boolean(kb?.niepelny || kw?.niepelny),
  };
}

function TabelaPorownania({ p }: { p: Porownanie }) {
  return (
    <section
      aria-label={`Porównanie wariantu „${p.nazwa}” z bieżącym projektem`}
      data-testid="porownanie-wariantu"
      className="mt-2 rounded-pole border border-obramowanie p-2"
    >
      <h4 className="font-semibold">Porównanie z bieżącym: {p.nazwa}</h4>
      <table className="mt-1 w-full table-fixed text-xs">
        <caption className="sr-only">
          Wartości bieżącego projektu i wariantu; różnica to wariant minus bieżący
        </caption>
        <thead>
          <tr className="text-left text-tekst-slaby">
            <th scope="col" className="w-2/5 font-normal">
              Wskaźnik
            </th>
            <th scope="col" className="font-normal">
              Bieżący
            </th>
            <th scope="col" className="font-normal">
              Wariant
            </th>
            <th scope="col" className="font-normal">
              Różnica
            </th>
          </tr>
        </thead>
        <tbody>
          {p.wiersze.map((w) => (
            <tr
              key={w.klucz}
              data-klucz={w.klucz}
              className="border-t border-obramowanie align-top"
            >
              <th scope="row" className="break-words py-1 pr-1 text-left font-normal">
                {w.etykieta}
              </th>
              <td className="break-words py-1">{w.biezacyTekst}</td>
              <td className="break-words py-1">{w.wariantTekst}</td>
              <td className="break-words py-1 font-semibold">{w.roznicaTekst}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {p.niepelnyKoszt && (
        <p className="mt-1 text-xs text-tekst-slaby">
          Kosztorys jest niepełny (brak cen lub stawek) — koszt jest orientacyjny.
        </p>
      )}
    </section>
  );
}

export default function SekcjaWariantowProjektu() {
  const magazyn = useMagazyn();
  const projekt = useProjekt((s) => s.historia.projekt);
  const idNazwy = useId();
  const idNotatki = useId();
  const idBledu = useId();
  const [lista, ustawListe] = useState<OpisWariantu[] | string | null>(null);
  const [nazwa, ustawNazwe] = useState('');
  const [notatka, ustawNotatke] = useState('');
  const [blad, ustawBlad] = useState<string | null>(null);
  const [komunikat, ustawKomunikat] = useState<Komunikat | null>(null);
  const [zajety, ustawZajety] = useState(false);
  const [doUsuniecia, ustawDoUsuniecia] = useState<OpisWariantu | null>(null);
  const [zPorownania, ustawZPorownania] = useState<OpisWariantu | null>(null);
  const [porownanie, ustawPorownanie] = useState<Porownanie | string | null>(null);
  const [doPobrania, ustawDoPobrania] = useState<{ projekt: Projekt; nazwa: string } | null>(null);

  const odswiez = useCallback(async () => {
    const w = await listaWariantow();
    ustawListe(w.ok ? w.wartosc : w.blad);
  }, []);
  useEffect(() => {
    let zywy = true;
    void listaWariantow().then((w) => zywy && ustawListe(w.ok ? w.wartosc : w.blad));
    return () => {
      zywy = false;
    };
  }, []);

  // Porównanie odświeża się razem z bieżącym projektem (np. po zmianie albo przywróceniu).
  useEffect(() => {
    if (!zPorownania) return;
    let zywy = true;
    void policzPorownanie(projekt, zPorownania).then((w) => zywy && ustawPorownanie(w));
    return () => {
      zywy = false;
    };
  }, [projekt, zPorownania]);

  const pelna = Array.isArray(lista) && lista.length >= LIMIT_WARIANTOW;
  const komunikatBledu =
    blad ?? (pelna ? `Masz już ${LIMIT_WARIANTOW} wariantów — usuń jeden, aby zapisać nowy` : null);

  const zapisz = async () => {
    ustawZajety(true);
    ustawBlad(null);
    const w = await zapiszWariant(magazyn.getState().historia.projekt, {
      name: nazwa,
      note: notatka,
    });
    ustawZajety(false);
    if (!w.ok) {
      ustawBlad(w.blad);
      return;
    }
    ustawNazwe('');
    ustawNotatke('');
    ustawKomunikat({ rodzaj: 'info', tresc: 'Zapisano wariant.' });
    await odswiez();
  };

  const przywroc = async (opis: OpisWariantu) => {
    ustawZajety(true);
    const m = await import('./plikProjektu');
    await m.przywrocWariant(opis.id, opis.name, { magazyn, ustawKomunikat });
    ustawZajety(false);
  };

  const pobierz = async (opis: OpisWariantu) => {
    const w = await wczytajWariant(opis.id);
    if (!w.ok) ustawKomunikat({ rodzaj: 'blad', tresc: w.blad });
    else ustawDoPobrania({ projekt: w.wartosc.projekt, nazwa: opis.name });
  };

  const usun = async (opis: OpisWariantu) => {
    const w = await usunWariant(opis.id);
    ustawDoUsuniecia(null);
    if (!w.ok) ustawKomunikat({ rodzaj: 'blad', tresc: w.blad });
    else {
      ustawKomunikat({ rodzaj: 'info', tresc: `Usunięto wariant „${opis.name}”.` });
      if (zPorownania?.id === opis.id) {
        ustawZPorownania(null);
        ustawPorownanie(null);
      }
    }
    await odswiez();
  };

  const porownaj = (opis: OpisWariantu) => {
    ustawPorownanie(null);
    ustawZPorownania(opis);
  };

  return (
    <section
      aria-label="Warianty projektu"
      data-testid="sekcja-wariantow-projektu"
      className="mt-3 w-full border-t border-obramowanie pt-2"
    >
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="mr-auto font-semibold">Warianty</h3>
        <PrzyciskPomocy panel="warianty" tytul="Warianty" />
      </div>
      <p className="text-xs text-tekst-slaby">
        Kopie projektu bez historii zmian, zapisane tylko w tej przeglądarce (do {LIMIT_WARIANTOW}).
        „Usuń wszystkie dane” je usuwa; kopię na zawsze daje „Pobierz jako plik”.
      </p>
      <form
        className="mt-2 flex flex-col gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void zapisz();
        }}
      >
        <div className="flex flex-col gap-1">
          <label htmlFor={idNazwy} className="text-sm text-tekst-slaby">
            Nazwa wariantu
          </label>
          <input
            id={idNazwy}
            value={nazwa}
            maxLength={MAKS_NAZWA_WARIANTU}
            autoComplete="off"
            onChange={(e) => ustawNazwe(e.target.value)}
            className={POLE}
          />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor={idNotatki} className="text-sm text-tekst-slaby">
            Co się zmieniło (notatka)
          </label>
          <textarea
            id={idNotatki}
            value={notatka}
            maxLength={MAKS_NOTATKA_WARIANTU}
            rows={2}
            onChange={(e) => ustawNotatke(e.target.value)}
            className={POLE}
          />
        </div>
        <div>
          <Przycisk
            type="submit"
            disabled={zajety || nazwa.trim() === ''}
            aria-describedby={komunikatBledu ? idBledu : undefined}
            className="max-sm:min-h-11"
          >
            Zapisz jako wariant
          </Przycisk>
        </div>
        {komunikatBledu && (
          <p id={idBledu} role="alert" className="text-xs text-blad" data-testid="warianty-blad">
            {komunikatBledu}
          </p>
        )}
      </form>
      {komunikat && (
        <p
          role={komunikat.rodzaj === 'blad' ? 'alert' : 'status'}
          data-testid="warianty-komunikat"
          className={`mt-2 text-sm ${komunikat.rodzaj === 'blad' ? 'text-blad' : ''}`}
        >
          {komunikat.tresc}
        </p>
      )}
      {lista === null && <p className="mt-2 text-sm text-tekst-slaby">Wczytywanie…</p>}
      {typeof lista === 'string' && (
        <p role="alert" className="mt-2 text-sm text-blad">
          {lista}
        </p>
      )}
      {Array.isArray(lista) && lista.length === 0 && (
        <p className="mt-2 text-sm text-tekst-slaby">Brak zapisanych wariantów.</p>
      )}
      {Array.isArray(lista) && lista.length > 0 && (
        <>
          <p className="mt-2 text-sm" data-testid="warianty-licznik">
            Warianty: {lista.length} z {LIMIT_WARIANTOW}
          </p>
          <ul className="divide-y divide-obramowanie" aria-label="Zapisane warianty">
            {lista.map((w) => (
              <li key={w.id} className="flex flex-col gap-1 py-2" data-testid="wariant">
                <p className="break-words font-semibold">{w.name}</p>
                <p className="text-xs text-tekst-slaby">
                  {new Date(w.zapisano).toLocaleString('pl-PL')}
                </p>
                {w.note !== '' && (
                  <p className="whitespace-pre-line break-words text-sm">{w.note}</p>
                )}
                <div className="flex flex-wrap gap-1">
                  <Przycisk
                    rozmiar="s"
                    disabled={zajety}
                    aria-label={`Przywróć wariant „${w.name}”`}
                    className="max-sm:min-h-11"
                    onClick={() => void przywroc(w)}
                  >
                    Przywróć
                  </Przycisk>
                  <Przycisk
                    rozmiar="s"
                    aria-label={`Porównaj z bieżącym wariant „${w.name}”`}
                    className="max-sm:min-h-11"
                    onClick={() => porownaj(w)}
                  >
                    Porównaj z bieżącym
                  </Przycisk>
                  <Przycisk
                    rozmiar="s"
                    aria-label={`Pobierz jako plik wariant „${w.name}”`}
                    className="max-sm:min-h-11"
                    onClick={() => void pobierz(w)}
                  >
                    Pobierz jako plik
                  </Przycisk>
                  <Przycisk
                    rozmiar="s"
                    aria-label={`Usuń wariant „${w.name}”`}
                    className="max-sm:min-h-11"
                    onClick={() => ustawDoUsuniecia(w)}
                  >
                    Usuń
                  </Przycisk>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
      {typeof porownanie === 'string' && (
        <p role="alert" className="mt-2 text-sm text-blad">
          {porownanie}
        </p>
      )}
      {porownanie !== null && typeof porownanie !== 'string' && <TabelaPorownania p={porownanie} />}
      {doUsuniecia && (
        <Potwierdzenie
          tytul="Usunąć wariant?"
          opis="Wariantu nie da się odzyskać (nie ma go w historii wersji). Wcześniej pobrany plik zostaje."
          pozycje={[`Wariant: ${doUsuniecia.name}`]}
          zatwierdz="Usuń wariant"
          naAnuluj={() => ustawDoUsuniecia(null)}
          naZgode={() => void usun(doUsuniecia)}
        />
      )}
      {doPobrania && (
        <Suspense fallback={null}>
          <ZapisPliku
            projekt={doPobrania.projekt}
            wariant={doPobrania.nazwa}
            naKoniec={() => ustawDoPobrania(null)}
          />
        </Suspense>
      )}
    </section>
  );
}
