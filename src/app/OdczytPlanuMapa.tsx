import { useEffect, useId, useRef, useState } from 'react';
import { KOMUNIKAT_NIEDOSTEPNA, type PlanMiejscowy as PlanZMapy } from '@/gis/klient';
import { dataPobrania } from '@/gis/pamiec';
import { na2180 } from '@/gis/uklad';
import { wczytajZrodla, zrodloPoId } from '@/gis/uslugi';
import { Przycisk } from '@/ui/Przycisk';
import { utworzMigawke } from '@/zapis/autozapis';
import zrodlaDane from '@dane/gis/zrodla.json';
import { opisBledu } from './bledy';
import { geoportalWlaczony } from './geoportalFlaga';
import { useMagazyn, useProjekt } from './kontekst';
import { Potwierdzenie } from './Potwierdzenie';
import {
  KOMUNIKAT_BRAK_PLANU,
  UWAGA_KILKA_PLANOW,
  opisPlanu,
  planDoFormularza,
  punktOdczytu,
} from './planZMapy';
import { uslugiGis } from './uslugiGis';

/**
 * „Odczytaj z mapy planów” (E11-04b, ADR-045) w panelu planu miejscowego: plan w punkcie wewnątrz
 * działki z Krajowej Integracji MPZP (przez `api/gis`), wynik tylko jako tekst (nigdy HTML),
 * „Wstaw do formularza” po potwierdzeniu i migawce jedną operacją `setLocalPlan`.
 */

const ZRODLA = (() => {
  const w = wczytajZrodla(zrodlaDane);
  return w.ok ? w.wartosc : null;
})();

/** Zastrzeżenie z `dane/gis/zrodla.json` (bez daty pobrania — tę pokazujemy osobno). */
const ZASTRZEZENIE = (ZRODLA ? zrodloPoId(ZRODLA, 'kimpzp')?.atrybucja : undefined)
  ?.replace(/, pobrano \{dataPobrania\}$/, '')
  .trim();

interface Wynik {
  readonly plany: readonly PlanZMapy[];
  readonly pobrano: number;
  readonly komunikat?: string | undefined;
}

/** Inna działka (granica albo położenie) = nowy komponent: stary odczyt nie dotyczy nowego miejsca. */
export default function OdczytPlanuMapa() {
  const site = useProjekt((s) => s.historia.projekt.site);
  return <Odczyt key={JSON.stringify([site.boundary, site.origin2180])} />;
}

function Odczyt() {
  const magazyn = useMagazyn();
  const site = useProjekt((s) => s.historia.projekt.site);
  const idWyboru = useId();
  const [czyta, ustawCzyta] = useState(false);
  const [wynik, ustawWynik] = useState<Wynik | null>(null);
  const [blad, ustawBlad] = useState<string | null>(null);
  const [wybor, ustawWybor] = useState(0);
  const [potwierdzenie, ustawPotwierdzenie] = useState(false);
  const [info, ustawInfo] = useState<string | null>(null);
  const kontroler = useRef<AbortController | null>(null);
  useEffect(() => () => kontroler.current?.abort(), []);

  if (!geoportalWlaczony()) return null;
  if (site.origin2180 === undefined) {
    return (
      <p className="mb-3 text-sm" data-testid="plan-mapa-brak-polozenia">
        Zaimportuj granicę z ULDK, żeby odczytać plan miejscowy z mapy.
      </p>
    );
  }

  const odczytaj = async () => {
    const punkt = punktOdczytu(site.boundary);
    const p2180 = punkt ? na2180(punkt, site) : null;
    if (!p2180?.ok) {
      ustawBlad('Nie można ustalić punktu odczytu w granicy działki.');
      return;
    }
    kontroler.current?.abort();
    const ten = new AbortController();
    kontroler.current = ten;
    ustawCzyta(true);
    ustawBlad(null);
    ustawInfo(null);
    const r = await uslugiGis().klient.pobierzPlan(p2180.wartosc[0], p2180.wartosc[1], {
      sygnal: ten.signal,
    });
    if (kontroler.current !== ten) return;
    kontroler.current = null;
    ustawCzyta(false);
    if (!r.ok) {
      if (r.blad.kod === 'przerwano') return;
      ustawWynik(null);
      ustawBlad(r.blad.kod === 'usluga-niedostepna' ? KOMUNIKAT_NIEDOSTEPNA : r.blad.komunikat);
      return;
    }
    ustawWybor(0);
    ustawWynik({
      plany: r.wartosc.dane,
      pobrano: r.wartosc.pobrano,
      komunikat: r.wartosc.komunikat,
    });
  };

  const wybrany = wynik?.plany[wybor];

  const wstaw = async () => {
    if (!wybrany) return;
    ustawPotwierdzenie(false);
    const stan = magazyn.getState().historia.projekt;
    const kopia = await utworzMigawke(stan, 'przed-planem-z-mapy');
    if (
      !kopia.ok &&
      !window.confirm(
        `Nie udało się zachować kopii obecnego projektu (${kopia.blad}).\n\n` +
          'Wstawienie planu można cofnąć (Cofnij), ale kopii w historii wersji nie będzie. Kontynuować?',
      )
    ) {
      return;
    }
    // stan po migawce: edycja w czasie jej tworzenia (await) nie może zostać nadpisana starym planem
    const aktualny = magazyn.getState().historia.projekt;
    const w = magazyn.getState().sprobuj({
      type: 'setLocalPlan',
      plan: planDoFormularza(wybrany, aktualny.site.rules.local),
    });
    if (!w.ok) {
      ustawBlad(opisBledu(w.blad));
      return;
    }
    ustawInfo(
      'Wstawiono do formularza. Wskaźniki wpisz z wypisu z planu. Cofnij przywróci poprzedni stan.',
    );
  };

  return (
    <div className="mb-3 flex flex-col gap-2 text-sm" data-testid="odczyt-planu-mapa">
      <Przycisk className="min-h-11 self-start" disabled={czyta} onClick={() => void odczytaj()}>
        Odczytaj z mapy planów
      </Przycisk>
      <div aria-live="polite" className="flex flex-col gap-2">
        {czyta && <p>Odczytuję plan z mapy…</p>}
        {info && <p data-testid="plan-mapa-info">{info}</p>}
      </div>
      {blad && (
        <div role="alert" className="flex flex-col gap-2 text-blad" data-testid="plan-mapa-blad">
          <p>{blad}</p>
          <Przycisk className="min-h-11 self-start" onClick={() => void odczytaj()}>
            Spróbuj ponownie
          </Przycisk>
          <p className="text-tekst-slaby">Formularz poniżej działa ręcznie.</p>
        </div>
      )}
      {wynik && !czyta && wynik.plany.length === 0 && (
        <p data-testid="plan-mapa-brak">{KOMUNIKAT_BRAK_PLANU}</p>
      )}
      {wynik && !czyta && wybrany && (
        <div className="flex flex-col gap-2" data-testid="plan-mapa-wynik">
          {wynik.plany.length > 1 && (
            <div className="flex flex-col gap-1">
              <p data-testid="plan-mapa-uwaga">{wybrany.uwaga ?? UWAGA_KILKA_PLANOW}</p>
              <label htmlFor={idWyboru}>Plan do wstawienia</label>
              <select
                id={idWyboru}
                className="min-h-11 rounded-pole border border-obramowanie-mocne bg-powierzchnia px-2 py-1"
                value={wybor}
                onChange={(e) => ustawWybor(Number(e.target.value))}
              >
                {wynik.plany.map((p, i) => (
                  <option key={i} value={i}>
                    {[p.symbol, p.przeznaczenie].filter(Boolean).join(' — ') || `Plan ${i + 1}`}
                  </option>
                ))}
              </select>
            </div>
          )}
          <dl className="grid grid-cols-[auto_1fr] gap-x-2 gap-y-1">
            <dt className="text-tekst-slaby">Symbol terenu</dt>
            <dd data-testid="plan-mapa-symbol">{wybrany.symbol ?? '—'}</dd>
            <dt className="text-tekst-slaby">Przeznaczenie</dt>
            <dd data-testid="plan-mapa-przeznaczenie">{wybrany.przeznaczenie ?? '—'}</dd>
            <dt className="text-tekst-slaby">Gmina</dt>
            <dd>{wybrany.gmina ?? '—'}</dd>
            <dt className="text-tekst-slaby">Uchwała</dt>
            <dd data-testid="plan-mapa-uchwala">
              {[wybrany.uchwala?.numer, wybrany.uchwala?.data].filter(Boolean).join(', ') || '—'}
              {wybrany.uchwala?.url && (
                <>
                  {' '}
                  <a
                    href={wybrany.uchwala.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-11 items-center underline"
                  >
                    Otwórz uchwałę (odnośnik z danych gminy)
                  </a>
                </>
              )}
            </dd>
          </dl>
          <p data-testid="plan-mapa-zastrzezenie" className="text-xs text-tekst-slaby">
            {ZASTRZEZENIE}, pobrano {dataPobrania(wynik.pobrano)}
          </p>
          {wynik.komunikat && <p>{wynik.komunikat}</p>}
          <Przycisk
            wariant="podstawowy"
            className="min-h-11 self-start"
            aria-haspopup="dialog"
            onClick={() => ustawPotwierdzenie(true)}
          >
            Wstaw do formularza
          </Przycisk>
        </div>
      )}
      {potwierdzenie && wybrany && (
        <Potwierdzenie
          tytul="Wstawić plan do formularza?"
          opis={`Wpiszę do formularza: „${opisPlanu(wybrany)}”. Zachowam kopię projektu w historii wersji; Cofnij przywróci poprzedni stan.`}
          pozycje={[
            'zmienię rodzaj ustaleń, numer uchwały i datę',
            'wskaźników i linii zabudowy nie ruszam — wpisz je z wypisu z planu',
          ]}
          zatwierdz="Wstaw do formularza"
          naZgode={() => void wstaw()}
          naAnuluj={() => ustawPotwierdzenie(false)}
        />
      )}
    </div>
  );
}
