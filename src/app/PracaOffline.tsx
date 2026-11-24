import { useEffect, useId, useRef, useState } from 'react';
import { Przycisk } from '@/ui/Przycisk';

/** Klucz jak w `pracaOffline.ts` (bez wspólnego modułu: nie powiększa listy zależności JS startowego). */
const KLUCZ_WYBORU = 'planer-docache-wybor';
function zapamietajWybor(): void {
  try {
    localStorage.setItem(KLUCZ_WYBORU, 'tak');
  } catch {
    // Brak dostępu do localStorage — wybór obowiązuje tylko w tej sesji.
  }
}

/** Wynik prośby o trwałość zapamiętany w `trwalosc.ts` (klucz powielony — bez wspólnego modułu, jak wyżej). */
function odczytajWynikTrwalosci(): boolean | null {
  try {
    const w = localStorage.getItem('planer-dzialki:trwalosc');
    return w === 'tak' ? true : w === 'nie' ? false : null;
  } catch {
    return null;
  }
}

interface Rozmiar {
  suma: number;
  /** Bajty jeszcze niepobrane (starszy service worker nie przysyła — wtedy `suma`). */
  brakuje: number;
  razem: number;
  gotowe: boolean;
}
interface Postep {
  zrobione: number;
  razem: number;
  bajty: number;
  suma: number;
}

/** Najdłuższe oczekiwanie na service worker (ms), zanim pokażemy błąd. */
const LIMIT_MS = 10_000;
const mb = (b: number) => `${(b / 1_048_576).toFixed(1).replace('.', ',')} MB`;

/**
 * „Przygotuj do pracy bez sieci” (E20-03c, ADR-048) — w pomocy. Rozmiar i postęp pochodzą z listy
 * docache service workera; trwałość magazynu (`storage.persist`) i zajętość (`storage.estimate`)
 * z przeglądarki. Wybór zapamiętany w localStorage, projekt i historia bez zmian.
 */
export default function PracaOffline() {
  const idPaska = useId();
  const [rozmiar, ustawRozmiar] = useState<Rozmiar | null>(null);
  const [postep, ustawPostep] = useState<Postep | null>(null);
  const [trwa, ustawTrwa] = useState(false);
  const [blad, ustawBlad] = useState(false);
  const [sw, ustawSw] = useState(() => !!navigator.serviceWorker?.controller);
  const [chroniony, ustawChroniony] = useState<boolean | null>(null);
  const [zajetosc, ustawZajetosc] = useState<string | null>(null);
  const limit = useRef<ReturnType<typeof setTimeout>>(undefined);

  /** (Od nowa) odlicza limit czasu na odpowiedź service workera. */
  const czekaj = () => {
    clearTimeout(limit.current);
    limit.current = setTimeout(() => {
      limit.current = undefined;
      ustawTrwa(false);
      ustawBlad(true);
    }, LIMIT_MS);
  };

  const odswiezMagazyn = () => {
    const s = navigator.storage;
    void s?.persisted?.().then(
      (v) => ustawChroniony(v),
      // Bez `persisted()`: wynik zapamiętany przy pierwszej zmianie projektu (E23-05).
      () => ustawChroniony(odczytajWynikTrwalosci()),
    );
    void s?.estimate?.().then(
      (e) =>
        ustawZajetosc(
          typeof e.usage === 'number' && typeof e.quota === 'number'
            ? `Zajęte w tej przeglądarce: ${mb(e.usage)} z ${mb(e.quota)}.`
            : null,
        ),
      () => undefined,
    );
  };

  useEffect(() => {
    const kontener = navigator.serviceWorker;
    odswiezMagazyn();
    if (!kontener) return;
    const zapytaj = () => {
      ustawSw(!!kontener.controller);
      kontener.controller?.postMessage({ typ: 'DOCACHE_ROZMIAR' });
    };
    const naWiadomosc = (e: MessageEvent) => {
      const d = e.data;
      if (d?.typ === 'DOCACHE_ROZMIAR') {
        ustawRozmiar({
          suma: d.suma,
          brakuje: d.brakuje ?? d.suma,
          razem: d.razem,
          gotowe: d.gotowe,
        });
      } else if (d?.typ === 'DOCACHE_POSTEP') {
        // Postęp to dowód życia — limit liczy się od ostatniej wiadomości.
        if (limit.current) czekaj();
        ustawPostep({ zrobione: d.zrobione, razem: d.razem, bajty: d.bajty, suma: d.suma });
      } else if (d?.typ === 'DOCACHE_KONIEC') {
        clearTimeout(limit.current);
        limit.current = undefined;
        ustawTrwa(false);
        ustawBlad(d.blad === true);
        ustawRozmiar({ suma: d.suma, brakuje: 0, razem: d.razem, gotowe: d.blad !== true });
        odswiezMagazyn();
      }
    };
    kontener.addEventListener('message', naWiadomosc);
    kontener.addEventListener('controllerchange', zapytaj);
    zapytaj();
    return () => {
      clearTimeout(limit.current);
      kontener.removeEventListener('message', naWiadomosc);
      kontener.removeEventListener('controllerchange', zapytaj);
    };
  }, []);

  const przygotuj = async () => {
    ustawBlad(false);
    const sw = navigator.serviceWorker?.controller;
    if (!sw) {
      ustawSw(false);
      return;
    }
    ustawTrwa(true);
    ustawPostep(null);
    zapamietajWybor();
    try {
      ustawChroniony(((await navigator.storage?.persist?.()) ?? false) === true);
    } catch {
      ustawChroniony(false);
    }
    sw.postMessage({ typ: 'DOCACHE' });
    // Service worker nie odpowiedział (ubity, brak wiadomości): koniec oczekiwania z komunikatem.
    czekaj();
  };

  const procent =
    postep && postep.razem > 0 ? Math.round((postep.zrobione / postep.razem) * 100) : 0;
  const gotowe = rozmiar?.gotowe === true && !trwa;
  const pusta = rozmiar !== null && rozmiar.razem === 0;

  return (
    <section aria-label="Praca bez sieci" data-testid="praca-offline" className="mt-3 text-sm">
      <h3 className="font-semibold">Praca bez sieci</h3>
      {!sw ? (
        <p className="text-tekst-slaby">
          Praca bez sieci jest dostępna po zainstalowaniu pamięci podręcznej przez przeglądarkę —
          odśwież stronę, gdy masz połączenie.
        </p>
      ) : gotowe || pusta ? (
        <p role="status">
          {pusta
            ? 'Nie ma nic do pobrania.'
            : 'Gotowe — widok 3D, PDF i poradniki działają bez sieci.'}
        </p>
      ) : (
        <>
          <Przycisk onClick={() => void przygotuj()} disabled={trwa || rozmiar === null}>
            Przygotuj do pracy bez sieci{rozmiar ? ` (ok. ${mb(rozmiar.brakuje)})` : ''}
          </Przycisk>
          {trwa && (
            <div className="mt-2">
              <label htmlFor={idPaska}>
                Pobieranie danych{postep ? ` — ${mb(postep.bajty)} z ${mb(postep.suma)}` : ''}
              </label>
              <progress id={idPaska} className="block w-full" max={100} value={procent}>
                {procent}%
              </progress>
            </div>
          )}
          {blad && (
            <p role="alert" className="mt-1">
              Nie wszystko udało się pobrać albo przeglądarka nie odpowiedziała w ciągu 10 s.
              Spróbuj ponownie przy połączeniu z siecią.
            </p>
          )}
        </>
      )}
      {chroniony !== null && (
        <p data-testid="trwalosc" className="mt-1 text-tekst-slaby">
          {chroniony
            ? 'Dane chronione przed usunięciem.'
            : 'Przeglądarka może usunąć dane przy braku miejsca.'}
        </p>
      )}
      {zajetosc && <p className="text-tekst-slaby">{zajetosc}</p>}
    </section>
  );
}
