import { useEffect, useRef, useState, type RefObject } from 'react';
import {
  BRAK_FOTOREALIZMU,
  czyMoznaZapisac,
  opisPostepu,
  parametryTestowe,
  PROBKI_DOMYSLNE,
  ROZDZIELCZOSCI_FOTO,
  rozmiarFoto,
  stanPoZwolnieniu,
  ulamekPostepu,
  type IdRozdzielczosciFoto,
  type InfoFotorealizmu,
} from './fotorealizm';
import { pobierzPlik } from '@/ui/Udostepnij';
import { nazwaPlikuZdjecia } from './prezentacja';
import type { UchwytZdjecia } from './Prezentacja';
import type { SesjaFotorealizmu } from './grafika/pathtracing';

const PRZYCISK =
  'rounded border border-obramowanie-mocne bg-powierzchnia px-3 py-1.5 text-sm text-tekst hover:bg-powierzchnia-2 focus-visible:outline-2 focus-visible:outline-fokus aria-disabled:opacity-60';

/**
 * Panel zdjęcia fotorealistycznego (E9-07), nakładka sceny po wybraniu „Fotorealistyczne (wolne)” z menu
 * „Zdjęcie”. Fazy: wybór rozdzielczości (Ekran / Full HD) → „Rozpocznij” → przygotowanie (kopia sceny, BVH,
 * kompilacja shadera) → próbkowanie z paskiem postępu i podglądem → „Zatrzymaj i zapisz” w dowolnym momencie
 * (albo samo po osiągnięciu celu) → PNG jak w E9-05 (`planer-dzialka-….png`). „Anuluj” / Esc zwalnia wszystko
 * bez zapisu. Śledzenie ścieżek (`grafika/pathtracing`) ładuje się dopiero po „Rozpocznij”; odmontowanie panelu
 * (zmiana widoku, utrata kontekstu) anuluje sesję.
 */
export function PanelFotorealizmu({
  uchwyt,
  naStan,
  naKoniec,
}: {
  uchwyt: RefObject<UchwytZdjecia | null>;
  /** Stan do haka e2e i do sceny (zaznaczenia, komunikaty). */
  naStan: (info: InfoFotorealizmu) => void;
  /** Koniec (zapis, anulowanie, błąd): komunikat do strefy statusu sceny (pusty — bez komunikatu). */
  naKoniec: (komunikat: string) => void;
}) {
  const [info, ustawInfo] = useState<InfoFotorealizmu>({
    ...BRAK_FOTOREALIZMU,
    faza: 'konfiguracja',
  });
  const [rozdzielczosc, ustawRozdzielczosc] = useState<IdRozdzielczosciFoto>('ekran');
  const [blad, ustawBlad] = useState('');
  const sesja = useRef<SesjaFotorealizmu | null>(null);
  const podglad = useRef<HTMLCanvasElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const zyje = useRef(true);
  const naStanRef = useRef(naStan);
  const naKoniecRef = useRef(naKoniec);
  useEffect(() => {
    naStanRef.current = naStan;
    naKoniecRef.current = naKoniec;
  });

  const aktualizuj = (nowe: InfoFotorealizmu) => {
    if (!zyje.current) return;
    ustawInfo(nowe);
    naStanRef.current(nowe);
  };

  useEffect(() => {
    zyje.current = true;
    naStanRef.current({ ...BRAK_FOTOREALIZMU, faza: 'konfiguracja' });
    panel.current?.focus();
    return () => {
      zyje.current = false;
      sesja.current?.anuluj();
      sesja.current = null;
      naStanRef.current(BRAK_FOTOREALIZMU);
    };
  }, []);

  const zakoncz = (komunikat: string) => {
    sesja.current?.anuluj();
    sesja.current = null;
    naKoniecRef.current(komunikat);
  };

  const zapisz = async () => {
    const s = sesja.current;
    if (!s) return;
    try {
      const blob = await s.zatrzymajIZapisz();
      sesja.current = null;
      pobierzPlik(new File([blob], nazwaPlikuZdjecia(new Date()), { type: blob.type }));
      naKoniecRef.current(
        `Zapisano zdjęcie fotorealistyczne (${Math.max(1, Math.round(blob.size / 1024))} kB).`,
      );
    } catch (e) {
      sesja.current = null;
      naKoniecRef.current(
        `Nie udało się zapisać zdjęcia: ${e instanceof Error ? e.message : String(e)}`,
      );
    }
  };

  const rozpocznij = async () => {
    const zrodlo = uchwyt.current?.zrodloFotorealizmu();
    if (!zrodlo) {
      ustawBlad('Scena nie jest gotowa.');
      return;
    }
    ustawBlad('');
    const test = parametryTestowe(window.location.search);
    const rozmiar = rozmiarFoto(rozdzielczosc, zrodlo.ekran, test);
    const cel = test?.probki ?? PROBKI_DOMYSLNE;
    aktualizuj({
      ...BRAK_FOTOREALIZMU,
      faza: 'przygotowanie',
      cel,
      szerokosc: rozmiar.szerokosc,
      wysokosc: rozmiar.wysokosc,
    });
    try {
      const { rozpocznijFotorealizm } = await import('./grafika/pathtracing');
      if (!zyje.current) {
        // Anulowano przed powstaniem sesji: nic nie powstało, ale scena dostaje wynik zwolnienia.
        naStanRef.current(stanPoZwolnieniu(BRAK_FOTOREALIZMU));
        return;
      }
      // Sesja jest używalna od razu: „Anuluj” w dowolnej fazie (kopia sceny, BVH, shader) zwalnia wszystko.
      const nowa = rozpocznijFotorealizm({
        scena: zrodlo.scena,
        kamera: zrodlo.kamera,
        szerokosc: rozmiar.szerokosc,
        wysokosc: rozmiar.wysokosc,
        cel,
        toneMapping: zrodlo.toneMapping,
        ekspozycja: zrodlo.ekspozycja,
        podglad: podglad.current,
        // Stan (także wynik zwolnienia `po`) dociera do sceny nawet po zamknięciu panelu.
        naPostep: (nowy) => {
          if (zyje.current) ustawInfo(nowy);
          naStanRef.current(nowy);
        },
      });
      sesja.current = nowa;
      void nowa.osiagnietoCel.then(() => {
        if (sesja.current === nowa && zyje.current) void zapisz();
      });
      await nowa.gotowa;
    } catch (e) {
      const anulowano = sesja.current === null;
      sesja.current = null;
      if (!zyje.current || anulowano) return;
      aktualizuj({ ...BRAK_FOTOREALIZMU, faza: 'konfiguracja' });
      ustawBlad(
        `Nie udało się rozpocząć zdjęcia fotorealistycznego: ${e instanceof Error ? e.message : String(e)}`,
      );
    }
  };

  const konfiguracja = info.faza === 'konfiguracja';
  const przygotowanie = info.faza === 'przygotowanie';
  const probkowanie = info.faza === 'probkowanie';
  const zapis = info.faza === 'zapis';
  const mozeZapisac = czyMoznaZapisac(info.faza, info.probki);

  return (
    <div
      ref={panel}
      role="dialog"
      aria-label="Zdjęcie fotorealistyczne"
      tabIndex={-1}
      data-testid="fotorealizm-panel"
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return;
        e.stopPropagation();
        zakoncz('');
      }}
      className="absolute top-14 left-2 z-40 flex max-h-[calc(100%-4rem)] w-80 max-w-[calc(100%-1rem)] flex-col gap-2 overflow-y-auto rounded border border-obramowanie-mocne bg-powierzchnia/95 p-3 text-sm text-tekst shadow-wyskakujace outline-none"
    >
      <h2 className="text-base font-semibold">Zdjęcie fotorealistyczne (wolne)</h2>
      {konfiguracja && (
        <>
          <p className="text-xs text-tekst-slaby">
            Obraz powstaje stopniowo na karcie graficznej (śledzenie ścieżek promieni): im dłużej,
            tym mniej szumu. Możesz zatrzymać i zapisać w dowolnej chwili. Bez tekstur — kolory i
            szorstkość materiałów.
          </p>
          <fieldset className="flex flex-col gap-1">
            <legend className="mb-1 font-medium">Rozdzielczość</legend>
            {ROZDZIELCZOSCI_FOTO.map((r) => (
              <label key={r.id} className="flex min-h-9 items-center gap-2">
                <input
                  type="radio"
                  name="fotorealizm-rozdzielczosc"
                  data-testid={`fotorealizm-rozdzielczosc-${r.id}`}
                  checked={rozdzielczosc === r.id}
                  onChange={() => ustawRozdzielczosc(r.id)}
                />
                {r.nazwa}
              </label>
            ))}
          </fieldset>
          {blad && (
            <p role="alert" className="text-xs text-blad">
              {blad}
            </p>
          )}
        </>
      )}
      {!konfiguracja && (
        <div className="flex flex-col gap-1">
          <canvas
            ref={podglad}
            data-testid="fotorealizm-podglad"
            aria-label="Podgląd zdjęcia"
            role="img"
            // Stała proporcja od początku: układ panelu (położenie przycisków) nie skacze przy pierwszym podglądzie.
            style={{
              aspectRatio: `${Math.max(1, info.szerokosc)} / ${Math.max(1, info.wysokosc)}`,
            }}
            className="h-auto w-full rounded border border-obramowanie bg-tlo"
          />
          <progress
            data-testid="fotorealizm-postep"
            aria-label="Postęp próbek"
            max={info.cel}
            value={przygotowanie ? undefined : info.probki}
            className="w-full"
          />
          <p aria-live="polite" data-testid="fotorealizm-opis" className="text-xs">
            {przygotowanie && 'Przygotowuję scenę i kompiluję shader…'}
            {probkowanie && info.probki < 1 && 'Kompiluję shader…'}
            {probkowanie && info.probki >= 1 && opisPostepu(info.probki, info.cel)}
            {zapis && 'Zapisuję obraz…'}
          </p>
          {probkowanie && info.probki >= 1 && (
            <p className="sr-only">{Math.round(ulamekPostepu(info.probki, info.cel) * 100)} %</p>
          )}
        </div>
      )}
      <div className="flex flex-wrap justify-end gap-2">
        {konfiguracja && (
          <button
            type="button"
            data-testid="fotorealizm-start"
            onClick={() => void rozpocznij()}
            className={PRZYCISK}
          >
            Rozpocznij
          </button>
        )}
        {!konfiguracja && (
          <button
            type="button"
            data-testid="fotorealizm-zapisz"
            aria-disabled={!mozeZapisac || undefined}
            onClick={() => {
              if (mozeZapisac) void zapisz();
            }}
            className={PRZYCISK}
          >
            Zatrzymaj i zapisz
          </button>
        )}
        <button
          type="button"
          data-testid="fotorealizm-anuluj"
          onClick={() => zakoncz('')}
          className={PRZYCISK}
        >
          {konfiguracja ? 'Zamknij' : 'Anuluj'}
        </button>
      </div>
    </div>
  );
}
