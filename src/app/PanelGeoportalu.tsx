import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
} from 'react';
import { KOMUNIKAT_NIEDOSTEPNA, type BladKlienta } from '@/gis/klient';
import { dataPobrania } from '@/gis/pamiec';
import { wczytajUslugi, zrodloPoId } from '@/gis/uslugi';
import { budynkiDoWyboru } from '@/ui/podklad';
import { Przycisk } from '@/ui/Przycisk';
import { formatujM } from '@/wspolne/jednostki';
import { rzutObiektu } from '@/projekt/obiekty';
import { zMinusem } from '@/ui/minus';
import uslugiDane from '@dane/gis/uslugi.json';
import { zajetoscMagazynu } from './magazynGis';
import { ZRODLA_GEOPORTALU } from './geoportalDoPdf';
import { uslugiGis } from './uslugiGis';

/** Dane do eksportu PDF (E11-06b) — w tym samym kawałku, żeby eksport nie tworzył nowych wspólnych kawałków. */
export {
  OPIS_NIE_ZLOZONO,
  danePdfZPamieci,
  geoportalDlaPdf,
  geoportalWlaczony,
} from './geoportalDoPdf';
import { zlozObrazMozaiki } from './geoportalMozaika';
import {
  OSTRZEZENIE_SPADEK_POD_DOMEM,
  formatujProcent,
  nazwaKierunku,
  opisStanu,
  pobierzGeoportal,
  type DaneGeoportalu,
} from './geoportalPobieranie';
import type { StanGeoportalu } from './geoportalStan';
import { useProjekt } from './kontekst';
import { Potwierdzenie } from './Potwierdzenie';
import { PomiarNaZdjeciu } from './PomiarNaZdjeciu';
import { PUNKTY, zLiczba } from '@/wspolne/liczebniki';

const OdczytPlanuMapa = lazy(() => import('./OdczytPlanuMapa'));

/**
 * Sekcja „Zdjęcie i teren z geoportalu” (E11-02c, ADR-045) w leniwym panelu podkładów: pobranie
 * zdjęcia lotniczego i terenu (NMT) dla działki z ULDK, przełączniki warstw, przezroczystość,
 * liczby terenu i pamięć map. Dane są poza projektem — żadna z akcji nie zmienia projektu
 * (nic do cofnięcia, nic do migawki).
 */

/** Zastrzeżenie o terenie z `dane/gis/zrodla.json` (jedno źródło prawdy z PDF). */
const NOTATKA_TERENU = ZRODLA_GEOPORTALU.ok
  ? ZRODLA_GEOPORTALU.wartosc.zastrzezeniaPdf.terenOrientacyjny
  : '';
const PRZEZROCZYSTOSC_DOMYSLNA = 0.7;
/** Zdarzenie okna z `SzukanieDzialki`: rozpocznij pobieranie dla bieżącej działki. */
const ZDARZENIE_POBIERZ = 'planer:pobierz-geoportal';

/** Tekst atrybucji zdjęcia („orto”) albo terenu („nmt”) z `dane/gis/zrodla.json` z datą pobrania (nakładka sceny, glTF). */
function atrybucjaZrodla(id: 'orto' | 'nmt', data: string): string {
  const t = ZRODLA_GEOPORTALU.ok ? zrodloPoId(ZRODLA_GEOPORTALU.wartosc, id)?.atrybucja : undefined;
  return (t ?? '').replaceAll('{dataPobrania}', data);
}

function zStanem(
  dane: DaneGeoportalu,
  klucz: string,
  pokazZdjecie: boolean,
  pokazWarstwice: boolean,
  przezroczystosc: number,
): StanGeoportalu {
  return {
    klucz,
    dane,
    nmt: dane.siatka,
    atrybucjaNmt: dane.siatka ? atrybucjaZrodla('nmt', dataPobrania(dane.pobrano)) : null,
    ortofoto:
      pokazZdjecie && dane.plan && dane.obraz
        ? {
            plan: dane.plan,
            adres: dane.obraz,
            atrybucja: atrybucjaZrodla('orto', dataPobrania(dane.pobrano)),
          }
        : null,
    pokazZdjecie,
    pokazWarstwice,
    przezroczystosc,
    dataPobrania: dataPobrania(dane.pobrano),
    mozaika:
      pokazZdjecie && dane.plan ? { plan: dane.plan, obraz: dane.obraz, przezroczystosc } : null,
    warstwice: pokazWarstwice && dane.linie ? { linie: dane.linie } : null,
  };
}

const megabajty = (b: number): string =>
  b < 100 * 1024
    ? `${Math.max(1, Math.round(b / 1024))} kB`
    : `${(b / 1048576).toFixed(1).replace('.', ',')} MB`;

function komunikatBledu(b: BladKlienta): string {
  return b.kod === 'usluga-niedostepna' ? KOMUNIKAT_NIEDOSTEPNA : b.komunikat;
}

export default function PanelGeoportalu({
  geoportal,
  ustaw,
}: {
  geoportal: StanGeoportalu | null;
  ustaw: Dispatch<SetStateAction<StanGeoportalu | null>>;
}) {
  const site = useProjekt((s) => s.historia.projekt.site);
  const obiekty = useProjekt((s) => s.historia.projekt.objects);
  const idPrzezr = useId();
  const klucz = useMemo(() => JSON.stringify([site.boundary, site.origin2180]), [site]);
  const maPolozenie = site.origin2180 !== undefined;
  const [pobieranie, ustawPobieranie] = useState(false);
  const [postep, ustawPostep] = useState<{ zrobione: number; razem: number } | null>(null);
  const [blad, ustawBlad] = useState<BladKlienta | null>(null);
  const [info, ustawInfo] = useState<string | null>(null);
  const [zajetosc, ustawZajetosc] = useState<{ bajty: number; wpisy: number } | null>(null);
  const [potwierdzenie, ustawPotwierdzenie] = useState(false);
  const kontroler = useRef<AbortController | null>(null);
  const najnowszy = useRef(geoportal);
  useEffect(() => {
    najnowszy.current = geoportal;
  });

  const odswiezZajetosc = useCallback(() => {
    void zajetoscMagazynu(uslugiGis().magazyn).then(ustawZajetosc);
  }, []);
  useEffect(() => {
    odswiezZajetosc();
  }, [odswiezZajetosc]);

  /** Podmienia stan i zwalnia poprzedni obraz mozaiki. */
  const zastap = useCallback(
    (nowy: StanGeoportalu | null) => {
      const stary = najnowszy.current?.dane.obraz;
      if (stary && stary !== nowy?.dane.obraz) URL.revokeObjectURL(stary);
      najnowszy.current = nowy;
      ustaw(nowy);
    },
    [ustaw],
  );

  // Zmiana działki (inna granica albo położenie): przerwij pobieranie i usuń dane starej działki.
  useEffect(() => {
    if (najnowszy.current && najnowszy.current.klucz !== klucz) {
      kontroler.current?.abort();
      zastap(null);
      ustawInfo(null);
      ustawBlad(null);
    }
  }, [klucz, zastap]);
  useEffect(() => () => kontroler.current?.abort(), []);

  const pobierz = async () => {
    if (!maPolozenie || pobieranie) return;
    const macierz = wczytajUslugi(uslugiDane);
    if (!macierz.ok) {
      ustawBlad({ kod: 'niepoprawne-dane', komunikat: 'Błędne dane usługi zdjęć.' });
      return;
    }
    const ten = new AbortController();
    kontroler.current = ten;
    ustawPobieranie(true);
    ustawBlad(null);
    ustawInfo(null);
    ustawPostep(null);
    const budynek = budynkiDoWyboru(obiekty)[0];
    const obrys = budynek
      ? rzutObiektu(budynek as Parameters<typeof rzutObiektu>[0]).map(
          ([x, y]) => [Math.round(x), Math.round(y)] as const,
        )
      : null;
    const wynik = await pobierzGeoportal({
      site,
      obrys,
      klient: uslugiGis().klient,
      macierz: macierz.wartosc,
      zlozObraz: zlozObrazMozaiki,
      sygnal: ten.signal,
      postep: (zrobione, razem) => ustawPostep({ zrobione, razem }),
    });
    if (kontroler.current !== ten) {
      // zastąpione innym pobraniem albo działką: nie zostawiaj obrazu bez właściciela
      if (wynik.ok && wynik.wartosc.obraz) URL.revokeObjectURL(wynik.wartosc.obraz);
      return;
    }
    kontroler.current = null;
    ustawPobieranie(false);
    ustawPostep(null);
    odswiezZajetosc();
    if (!wynik.ok) {
      if (wynik.blad.kod === 'przerwano') ustawInfo('Pobieranie przerwane.');
      else ustawBlad(wynik.blad);
      return;
    }
    const poprzedni = najnowszy.current;
    zastap(
      zStanem(
        wynik.wartosc,
        klucz,
        poprzedni?.pokazZdjecie ?? true,
        poprzedni?.pokazWarstwice ?? true,
        poprzedni?.przezroczystosc ?? PRZEZROCZYSTOSC_DOMYSLNA,
      ),
    );
  };

  // „Pobierz zdjęcie i teren” z wyniku importu ULDK (SzukanieDzialki): zdarzenie okna, bez wspólnego modułu.
  const pobierzRef = useRef(pobierz);
  useEffect(() => {
    pobierzRef.current = pobierz;
  });
  useEffect(() => {
    const naZdarzenie = () => void pobierzRef.current();
    window.addEventListener(ZDARZENIE_POBIERZ, naZdarzenie);
    return () => window.removeEventListener(ZDARZENIE_POBIERZ, naZdarzenie);
  }, []);

  const przelacz = (
    zmiana: Partial<Pick<StanGeoportalu, 'pokazZdjecie' | 'pokazWarstwice' | 'przezroczystosc'>>,
  ) => {
    if (!geoportal) return;
    const n = { ...geoportal, ...zmiana };
    ustaw({
      ...zStanem(
        geoportal.dane,
        geoportal.klucz,
        n.pokazZdjecie,
        n.pokazWarstwice,
        n.przezroczystosc,
      ),
      // pomiar działa na widocznym zdjęciu: jego wyłączenie kończy pomiar
      pomiar: n.pokazZdjecie ? geoportal.pomiar : null,
    });
  };

  const wyczysc = async () => {
    ustawPotwierdzenie(false);
    kontroler.current?.abort();
    kontroler.current = null;
    ustawPobieranie(false);
    ustawPostep(null);
    await uslugiGis().pamiec.wyczysc();
    uslugiGis().pamiec.wlaczZapis();
    zastap(null);
    ustawBlad(null);
    ustawInfo('Pamięć map wyczyszczona.');
    odswiezZajetosc();
  };

  const przejdzDoWyszukiwania = () => {
    const etykieta = [...document.querySelectorAll('label')].find((l) =>
      l.textContent?.startsWith('Identyfikator działki'),
    );
    etykieta?.control?.scrollIntoView({ block: 'center' });
    (etykieta?.control as HTMLElement | null)?.focus();
  };

  const dane = geoportal?.dane;
  const teren = dane?.teren;
  const czyOnline = typeof navigator === 'undefined' ? true : navigator.onLine;

  return (
    <section
      aria-label="Zdjęcie i teren z geoportalu"
      className="karta p-4"
      data-testid="panel-geoportalu"
    >
      <h2 className="mb-2 font-semibold">Zdjęcie i teren z geoportalu</h2>
      <p className="mb-2 text-xs text-tekst-slaby">
        Zdjęcie lotnicze i ukształtowanie terenu pod granicą działki. Dane są tylko w tej
        przeglądarce — nie trafiają do pliku projektu.
      </p>

      {!maPolozenie ? (
        <div className="flex flex-col gap-2 text-sm" data-testid="geoportal-brak-polozenia">
          <p>Zaimportuj granicę z ULDK, żeby pobrać zdjęcie i teren.</p>
          <Przycisk className="min-h-11" onClick={przejdzDoWyszukiwania}>
            Przejdź do wyszukiwania działki
          </Przycisk>
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap gap-2">
            <Przycisk
              wariant="podstawowy"
              className="min-h-11"
              disabled={pobieranie}
              onClick={() => void pobierz()}
            >
              {dane ? 'Odśwież zdjęcie i teren' : 'Pobierz zdjęcie i teren'}
            </Przycisk>
            {pobieranie && (
              <Przycisk className="min-h-11" onClick={() => kontroler.current?.abort()}>
                Przerwij pobieranie
              </Przycisk>
            )}
          </div>

          <div
            aria-live="polite"
            className="flex flex-col gap-1 text-sm"
            data-testid="geoportal-stan"
          >
            {pobieranie && (
              <p data-testid="geoportal-postep">
                {postep
                  ? `Pobieranie: ${postep.zrobione} z ${postep.razem}…`
                  : 'Pobieranie zdjęcia i terenu…'}
              </p>
            )}
            {!pobieranie && info && <p>{info}</p>}
            {!pobieranie && dane && (
              <p data-testid="geoportal-opis-stanu">{opisStanu(dane, czyOnline)}</p>
            )}
            {!pobieranie && dane?.bezZapisu && (
              <p>Pamięć map jest pełna — dane pokazane, ale nie zapisane do pracy bez sieci.</p>
            )}
            {!pobieranie &&
              dane?.komunikaty.map((k) => (
                <p key={k} data-testid="geoportal-komunikat">
                  {k}
                </p>
              ))}
          </div>

          {blad && !pobieranie && (
            <div
              role="alert"
              className="flex flex-col gap-2 text-sm text-blad"
              data-testid="geoportal-blad"
            >
              <p>{komunikatBledu(blad)}</p>
              <Przycisk className="min-h-11 self-start" onClick={() => void pobierz()}>
                Spróbuj ponownie
              </Przycisk>
            </div>
          )}
        </div>
      )}

      {maPolozenie && geoportal && dane && (
        <div className="mt-3 flex flex-col gap-2">
          <label className="flex min-h-11 items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={geoportal.pokazZdjecie}
              disabled={!dane.plan}
              onChange={(e) => przelacz({ pokazZdjecie: e.target.checked })}
            />
            Ortofotomapa
          </label>
          <label className="flex min-h-11 items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={geoportal.pokazWarstwice}
              disabled={!dane.linie}
              onChange={(e) => przelacz({ pokazWarstwice: e.target.checked })}
            />
            Warstwice
          </label>
          <label htmlFor={idPrzezr} className="flex min-h-11 items-center gap-2 text-sm">
            Przezroczystość zdjęcia
            <input
              id={idPrzezr}
              type="range"
              min={0}
              max={100}
              disabled={!dane.plan}
              value={Math.round(geoportal.przezroczystosc * 100)}
              onChange={(e) => przelacz({ przezroczystosc: Number(e.target.value) / 100 })}
            />
          </label>

          {geoportal.pokazZdjecie && dane.plan && (
            <PomiarNaZdjeciu geoportal={geoportal} ustaw={ustaw} />
          )}

          {teren && (
            <div className="flex flex-col gap-1 text-sm" data-testid="geoportal-teren">
              <p data-testid="geoportal-roznica">
                Różnica wysokości w działce: {formatujM(teren.roznicaMm, 2)} (od{' '}
                {zMinusem(formatujM(teren.minMm, 2))} do {zMinusem(formatujM(teren.maxMm, 2))}{' '}
                n.p.m.)
              </p>
              {teren.sredniSetne !== null && teren.najwiekszySetne !== null && (
                <p data-testid="geoportal-spadek">
                  Spadek średni {formatujProcent(teren.sredniSetne)}, największy{' '}
                  {formatujProcent(teren.najwiekszySetne)}
                  {teren.kierunekSetne !== null
                    ? `; teren opada w kierunku: ${nazwaKierunku(teren.kierunekSetne)}`
                    : '; teren płaski'}
                </p>
              )}
              {teren.posadowienieMm !== null && (
                <p data-testid="geoportal-posadowienie">
                  Rzędna posadowienia domu: ≈ {zMinusem(formatujM(teren.posadowienieMm, 2))} n.p.m.
                  (PL-EVRF2007-NH), orientacyjnie
                </p>
              )}
              {teren.posadowienieNiepewne && (
                <p data-testid="geoportal-posadowienie-niepewne">
                  Posadowienie niepewne — brak danych NMT pod domem.
                </p>
              )}
              {teren.ostrzezeniePodDomem && (
                <p role="note" className="rounded-pole bg-ostrzezenie-tlo p-2">
                  {OSTRZEZENIE_SPADEK_POD_DOMEM}
                </p>
              )}
              {teren.brakujacychProbek > 0 && (
                <p>Liczby terenu pominęły {zLiczba(teren.brakujacychProbek, PUNKTY)} bez danych.</p>
              )}
              <p className="text-xs text-tekst-slaby">{NOTATKA_TERENU}</p>
            </div>
          )}
        </div>
      )}

      <div className="mt-3 border-t border-obramowanie pt-3">
        <h3 className="mb-2 font-semibold">Plan miejscowy z mapy</h3>
        <p className="mb-2 text-xs text-tekst-slaby">
          Odczyt ustaleń z Krajowej Integracji MPZP; wstawienie trafia do formularza „Plan miejscowy
          / WZ”.
        </p>
        <Suspense fallback={null}>
          <OdczytPlanuMapa />
        </Suspense>
      </div>

      <div className="mt-3 flex flex-col gap-2 border-t border-obramowanie pt-3 text-sm">
        <p data-testid="geoportal-zajetosc">
          Pamięć map w tej przeglądarce:{' '}
          {zajetosc ? `${megabajty(zajetosc.bajty)} (wpisów: ${zajetosc.wpisy})` : 'sprawdzam…'}
        </p>
        <Przycisk
          className="min-h-11 self-start"
          aria-haspopup="dialog"
          onClick={() => ustawPotwierdzenie(true)}
        >
          Wyczyść pamięć map
        </Przycisk>
      </div>

      {potwierdzenie && (
        <Potwierdzenie
          tytul="Wyczyścić pamięć map?"
          opis="Usunę zapisane w tej przeglądarce zdjęcia i dane terenu. Projekt się nie zmieni."
          pozycje={[
            'zdjęcie i warstwice znikną z rzutu',
            'bez sieci zdjęcie i teren będą niedostępne, dopóki nie pobierzesz ich ponownie',
          ]}
          zatwierdz="Wyczyść pamięć map"
          naZgode={() => void wyczysc()}
          naAnuluj={() => ustawPotwierdzenie(false)}
        />
      )}
    </section>
  );
}
