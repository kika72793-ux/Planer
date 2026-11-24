import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { PrzyciskUdostepnij, pobierzPlik } from '@/ui/Udostepnij';
import { flagi } from './kontekst';
import type { Projekt } from '@/projekt/schemat';
import { informacjaOZestawie } from '@/reguly/zestaw';
import {
  dobierzUklad,
  nazwaPlikuPdf,
  obwiedniaRzutu,
  opisRysunku,
  type Arkusz,
  type GeoportalPdf,
  type Skala,
} from '@/widok2d/eksportPdf';
import ekstUrl from '@fontsource/roboto/files/roboto-latin-ext-400-normal.woff?url';
import lacUrl from '@fontsource/roboto/files/roboto-latin-400-normal.woff?url';
import { wyslijZdarzenie } from '@/uslugi/analityka';
import { dzisiaj } from './dzien';
import { nazwaDoPliku } from './infoProjektu';
import { listaKontrolna, zestawAplikacji, zestawProcedur } from './zestawAplikacji';
import { Przycisk } from '@/ui/Przycisk';
import { useOknoModalne } from '@/ui/useOknoModalne';
import { PrzyciskPomocy } from './PrzyciskPomocy';
import { funkcjaWlaczona } from './funkcje';
import { DodatkoweEksporty } from './OknoEksportu';
import { WARSTWY_RZUTU, wczytajWarstwyRzutu, type WarstwaRzutu } from '@/widok2d/warstwyRzutu';

/**
 * Eksport rzutu do PDF w skali (E5-01, ADR-034). Cały moduł (z pdf-lib i czcionkami) ładuje
 * się dopiero po kliknięciu „Eksport PDF” — nie wchodzi do JS startowego (ADR-021).
 */
/** Błąd eksportu z komunikatem dla użytkownika. */
class BladEksportu extends Error {}

const pobierzBajty = async (url: string) => {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Nie udało się pobrać czcionki (${res.status}).`);
  return new Uint8Array(await res.arrayBuffer());
};

/** Strony raportu zgodności (E5-02) — silnik reguł doczytywany razem z PDF. */
async function stronyRaportuProjektu(projekt: Projekt) {
  const [{ ocenProjekt }, { porownajZPlanem }, { proceduryObiektow }, { postepListy }, raport] =
    await Promise.all([
      import('@/reguly/ocena'),
      import('@/reguly/wskazniki'),
      import('@/reguly/procedury'),
      import('@/reguly/listaKontrolna'),
      import('@/widok2d/raportZgodnosci'),
    ]);
  const dzien = dzisiaj();
  return raport.stronyRaportu({
    projekt,
    dataWydruku: dzien,
    ocena: ocenProjekt(projekt, zestawAplikacji(), dzien),
    wskazniki: porownajZPlanem(projekt),
    procedury: proceduryObiektow(projekt, zestawProcedur(), dzien),
    lista: postepListy(listaKontrolna(), projekt),
  });
}

/** Nazwa pliku rzutu: z nazwą z karty „Projekt” `dzialka-<nazwa>-1-<skala>.pdf`, bez niej jak dotąd. */
function nazwaPlikuRzutu(projekt: Projekt, domyslna: string, skala: Skala): string {
  const slug = nazwaDoPliku(projekt.info?.name);
  return slug === null
    ? domyslna
    : nazwaPlikuPdf({ ...projekt, site: { ...projekt.site, parcelId: slug } }, skala);
}

const NAZWY_WARSTW: Readonly<Record<WarstwaRzutu, string>> = {
  meble: 'Meble',
  wymiary: 'Wymiary',
  'wymiary-wewnetrzne': 'Wymiary wewnętrzne',
  siatka: 'Siatka',
  strefy: 'Pomieszczenia (strefy)',
  podklad: 'Podkład',
  opisy: 'Opisy',
};

type RzutyKondygnacji = 'brak' | 'aktywna' | 'wszystkie';

export function PanelEksportuPdf({
  projekt,
  kondygnacja = null,
  pelne = false,
  naWidok3D,
  naZamknij,
}: {
  projekt: Projekt;
  /** Aktywna kondygnacja rzutu 2D (E13-02d) — dla „aktywna kondygnacja”. */
  kondygnacja?: string | null;
  /** Okno „Eksport” (E22-09b): PDF rzutu, warstwy rzutu, DXF, wpisy dla kierownika i plik projektu. */
  pelne?: boolean;
  /** Przejście do widoku 3D (sekcja „Model 3D” okna „Eksport”). */
  naWidok3D?: () => void;
  naZamknij: () => void;
}) {
  const id = useId();
  const obw = useMemo(() => obwiedniaRzutu(projekt), [projekt]);
  const propozycja = useMemo(() => dobierzUklad(obw), [obw]);
  const [skala, ustawSkale] = useState<Skala>(propozycja.ok ? propozycja.wartosc.skala : 200);
  const [arkusz, ustawArkusz] = useState<Arkusz>(propozycja.ok ? propozycja.wartosc.arkusz : 'A3');
  const [stan, ustawStan] = useState<{ blad: boolean; tekst: string } | null>(null);
  const uklad = useMemo(() => dobierzUklad(obw, { skala, arkusz }), [obw, skala, arkusz]);
  const [zajety, ustawZajety] = useState(false);
  const [zRaportem, ustawZRaportem] = useState(true);
  // Rzuty kondygnacji (E13-02d) — tylko gdy jakiś dom ma więcej niż jedną kondygnację.
  const wielokondygnacyjny = projekt.objects.some((o) => o.type === 'house' && o.floors.length > 1);
  const [rzuty, ustawRzuty] = useState<RzutyKondygnacji>('wszystkie');
  // Meble na rzutach kondygnacji (E15-02e): opcja tylko, gdy jakiś dom ma meble.
  const maMeble = projekt.objects.some(
    (o) => o.type === 'house' && o.floors.some((f) => f.furniture.length > 0),
  );
  const [zMeblami, ustawZMeblami] = useState(true);
  // Zdjęcie i warstwice z pamięci geoportalu (E11-06b): domyślnie wyłączone, nieaktywne bez danych.
  // Moduł geoportalu doczytuje się osobno (wyłącznik też tam): bez geoportalu `undefined` = bez opcji.
  const [zGeoportalem, ustawZGeoportalem] = useState(false);
  const [dostepnoscGeo, ustawDostepnoscGeo] = useState<'sprawdzam' | 'tak' | string | undefined>();
  const siteGeo = projekt.site;
  useEffect(() => {
    let aktywny = true;
    void import('./PanelGeoportalu').then(async (m) => {
      if (!m.geoportalWlaczony()) return;
      if (aktywny) ustawDostepnoscGeo('sprawdzam');
      const w = await m.danePdfZPamieci(siteGeo, false);
      if (aktywny) ustawDostepnoscGeo(w.ok ? 'tak' : w.blad);
    });
    return () => {
      aktywny = false;
    };
  }, [siteGeo]);
  // Warstwy rzutu dla PDF i DXF (E22-10b): start z preferencji urządzenia, zmiana tylko dla tego eksportu.
  const warstwyPro = pelne && funkcjaWlaczona('rysunek-pro');
  const [warstwy, ustawWarstwy] = useState<ReadonlySet<WarstwaRzutu>>(() => wczytajWarstwyRzutu());
  const [kreskowanie, ustawKreskowanie] = useState(false);
  const panelRef = useRef<HTMLElement>(null);
  // Po zamknięciu fokus wraca do przycisku, który otworzył okno (E23-01b); Tab nie jest pułapką.
  useOknoModalne({ okno: useRef(null), naZamknij, zwrocFokus: true });
  useEffect(() => panelRef.current?.focus(), []);
  const opis = useMemo(
    () =>
      uklad.ok
        ? opisRysunku(
            {
              projekt,
              zestaw: informacjaOZestawie(zestawAplikacji()),
              dataWydruku: dzisiaj(),
              nazwaProjektu: projekt.info?.name ?? null,
            },
            uklad.wartosc,
          )
        : null,
    [projekt, uklad],
  );

  /** Buduje plik PDF (te same opcje dla „Pobierz” i „Udostępnij”); błąd z opisem → `BladEksportu`. */
  const zrobPlik = async (): Promise<{ plik: File; uwagi: string }> => {
    if (!opis) throw new BladEksportu('Nie udało się utworzyć PDF. Spróbuj ponownie.');
    // Katalog mebli (leniwy kawałek) ładuje się razem z PDF, tylko gdy meble są potrzebne.
    const meble =
      wielokondygnacyjny && rzuty !== 'brak' && maMeble && zMeblami
        ? await import('@/widok2d/mebleWidoku').then(async (m) => {
            const dane = await m.wczytajDaneMebli();
            return (dom: { id: string }, floorId: string) =>
              m.mebleWidoku(projekt, floorId, dane).filter((w) => w.klucz.domId === dom.id);
          })
        : undefined;
    const kondygnacje =
      wielokondygnacyjny && rzuty !== 'brak'
        ? (await import('@/widok2d/rzutKondygnacjiPdf')).stronyKondygnacji(
            projekt,
            rzuty,
            kondygnacja,
            meble,
            warstwyPro ? { warstwy, kreskowanie } : undefined,
          )
        : { strony: [], uwagi: [] };
    // Zdjęcie i warstwice: tylko z pamięci (bez sieci); brak danych przerywa eksport komunikatem.
    let geoportal: GeoportalPdf | null = null;
    if (dostepnoscGeo === 'tak' && zGeoportalem) {
      const m = await import('./PanelGeoportalu');
      const dane = await m.danePdfZPamieci(projekt.site, true);
      if (!dane.ok) {
        throw new BladEksportu(dane.blad);
      }
      geoportal = m.geoportalDlaPdf(dane.wartosc);
      if (geoportal === null) {
        // opcja zaznaczona, a nic z pamięci nie da się dołączyć: błąd zamiast cichego eksportu bez zdjęcia
        throw new BladEksportu(m.OPIS_NIE_ZLOZONO);
      }
    }
    const opisPdf =
      geoportal && uklad.ok
        ? opisRysunku(
            {
              projekt,
              zestaw: informacjaOZestawie(zestawAplikacji()),
              dataWydruku: dzisiaj(),
              nazwaProjektu: projekt.info?.name ?? null,
              geoportal,
            },
            uklad.wartosc,
          )
        : opis;
    const [{ zbudujPdf }, lacinska, rozszerzona, raport] = await Promise.all([
      import('@/widok2d/pdf'),
      pobierzBajty(lacUrl),
      pobierzBajty(ekstUrl),
      zRaportem ? stronyRaportuProjektu(projekt) : Promise.resolve([]),
    ]);
    const bajty = await zbudujPdf(opisPdf, { lacinska, rozszerzona }, [
      ...kondygnacje.strony,
      ...raport,
    ]);
    return {
      plik: new File([bajty as BlobPart], nazwaPlikuRzutu(projekt, opisPdf.nazwaPliku, skala), {
        type: 'application/pdf',
      }),
      uwagi: kondygnacje.uwagi.join(' '),
    };
  };

  const pobierz = async () => {
    if (!opis || zajety) return;
    ustawZajety(true);
    ustawStan({ blad: false, tekst: 'Generowanie PDF…' });
    try {
      const { plik, uwagi } = await zrobPlik();
      pobierzPlik(plik);
      wyslijZdarzenie('eksport-pdf');
      ustawStan({
        blad: false,
        tekst: `Zapisano ${plik.name}. Drukuj w 100%, bez dopasowania do strony. ${uwagi}`.trim(),
      });
    } catch (blad) {
      ustawStan({
        blad: true,
        tekst:
          blad instanceof BladEksportu
            ? blad.message
            : 'Nie udało się utworzyć PDF. Spróbuj ponownie.',
      });
    } finally {
      ustawZajety(false);
    }
  };

  const pole = 'rounded-pole border border-obramowanie-mocne bg-powierzchnia px-2 py-1 text-sm';
  return (
    <section
      ref={panelRef}
      tabIndex={-1}
      aria-label={pelne ? 'Eksport' : 'Eksport PDF'}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && !(e.target instanceof HTMLInputElement)) naZamknij();
      }}
      data-testid={pelne ? 'okno-eksportu' : 'panel-eksportu-pdf'}
      className="karta p-4 text-sm"
    >
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <h2 className="mr-auto font-semibold">{pelne ? 'Eksport' : 'Eksport PDF w skali'}</h2>
        {pelne ? (
          <PrzyciskPomocy panel="eksport" tytul="Eksport" />
        ) : (
          <PrzyciskPomocy panel="eksport-pdf" tytul="Eksport PDF" />
        )}
        <Przycisk onClick={naZamknij}>Zamknij</Przycisk>
      </div>
      {pelne && <h3 className="mb-2 font-semibold">PDF rzutu</h3>}
      <div className="flex flex-wrap items-end gap-3">
        <label htmlFor={`${id}-skala`} className="flex flex-col gap-1">
          Skala
          <select
            id={`${id}-skala`}
            className={pole}
            value={skala}
            onChange={(e) => ustawSkale(Number(e.target.value) as Skala)}
          >
            <option value={100}>1:100</option>
            <option value={200}>1:200</option>
          </select>
        </label>
        <label htmlFor={`${id}-arkusz`} className="flex flex-col gap-1">
          Arkusz
          <select
            id={`${id}-arkusz`}
            className={pole}
            value={arkusz}
            onChange={(e) => ustawArkusz(e.target.value as Arkusz)}
          >
            <option value="A4">A4</option>
            <option value="A3">A3</option>
          </select>
        </label>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={zRaportem}
            disabled={zajety}
            onChange={(e) => ustawZRaportem(e.target.checked)}
          />
          Dołącz raport zgodności
        </label>
        {wielokondygnacyjny && (
          <label htmlFor={`${id}-rzuty`} className="flex flex-col gap-1">
            Rzuty kondygnacji
            <select
              id={`${id}-rzuty`}
              className={pole}
              value={rzuty}
              disabled={zajety}
              onChange={(e) => ustawRzuty(e.target.value as RzutyKondygnacji)}
            >
              <option value="wszystkie">wszystkie kondygnacje</option>
              <option value="aktywna">aktywna kondygnacja</option>
              <option value="brak">bez rzutów kondygnacji</option>
            </select>
          </label>
        )}
        {wielokondygnacyjny && maMeble && (
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={zMeblami}
              disabled={zajety || rzuty === 'brak'}
              onChange={(e) => ustawZMeblami(e.target.checked)}
            />
            Meble na rzutach
          </label>
        )}
        {warstwyPro && (
          <fieldset className="flex flex-col gap-1" data-testid="warstwy-eksportu">
            <legend className="mb-1">Co pokazać na rysunku (PDF i DXF)</legend>
            {WARSTWY_RZUTU.filter((w) => w !== 'siatka' && w !== 'podklad').map((w) => (
              <label key={w} className="flex items-center gap-2 max-sm:min-h-11">
                <input
                  type="checkbox"
                  checked={warstwy.has(w)}
                  disabled={zajety}
                  onChange={(e) => {
                    const nowe = new Set(warstwy);
                    if (e.target.checked) nowe.add(w);
                    else nowe.delete(w);
                    ustawWarstwy(nowe);
                  }}
                />
                {NAZWY_WARSTW[w]}
              </label>
            ))}
            <label className="flex items-center gap-2 max-sm:min-h-11">
              <input
                type="checkbox"
                checked={kreskowanie}
                disabled={zajety}
                onChange={(e) => ustawKreskowanie(e.target.checked)}
              />
              Kreskowanie ścian z legendą
            </label>
          </fieldset>
        )}
        {dostepnoscGeo !== undefined && (
          <div className="flex flex-col gap-1">
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={zGeoportalem && dostepnoscGeo === 'tak'}
                disabled={zajety || dostepnoscGeo !== 'tak'}
                aria-describedby={`${id}-geo`}
                onChange={(e) => ustawZGeoportalem(e.target.checked)}
              />
              Dołącz zdjęcie i warstwice
            </label>
            <p
              id={`${id}-geo`}
              className="max-w-xs text-xs text-tekst-slaby"
              data-testid="pdf-geoportal-opis"
            >
              {dostepnoscGeo === 'sprawdzam'
                ? 'Sprawdzam zapisane dane geoportalu…'
                : dostepnoscGeo === 'tak'
                  ? 'Z pamięci tej przeglądarki, bez pobierania; z atrybucją i zastrzeżeniami.'
                  : dostepnoscGeo}
            </p>
          </div>
        )}
        <Przycisk
          wariant="podstawowy"
          disabled={!uklad.ok || zajety}
          aria-busy={zajety}
          onClick={() => void pobierz()}
        >
          Pobierz PDF
        </Przycisk>
        {flagi.mobilne && (
          <PrzyciskUdostepnij
            disabled={!uklad.ok || zajety}
            generuj={async () => (await zrobPlik()).plik}
            probka={{ nazwa: 'rzut.pdf', typ: 'application/pdf' }}
            tytul="Rzut działki (PDF)"
            etykieta="Udostępnij PDF"
          />
        )}
      </div>
      {uklad.ok ? (
        <p className="mt-2 text-tekst-slaby">
          Strona {uklad.wartosc.arkusz}, {uklad.wartosc.orientacja}. Skala 1:{skala} — drukuj w
          100%, bez dopasowania do strony.
        </p>
      ) : (
        <p role="alert" className="mt-2 text-blad">
          {uklad.blad}
        </p>
      )}
      {opis && opis.uwagi.length > 0 && (
        <ul className="mt-2 list-disc pl-5 text-tekst-slaby">
          {opis.uwagi.map((u) => (
            <li key={u}>{u}</li>
          ))}
        </ul>
      )}
      {stan && (
        <p role={stan.blad ? 'alert' : 'status'} className="mt-2">
          {stan.tekst}
        </p>
      )}
      {pelne && (
        <DodatkoweEksporty
          projekt={projekt}
          warstwy={warstwyPro ? warstwy : null}
          kreskowanie={warstwyPro && kreskowanie}
          {...(naWidok3D ? { naWidok3D } : {})}
        />
      )}
    </section>
  );
}
