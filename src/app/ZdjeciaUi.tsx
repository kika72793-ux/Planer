import { useEffect, useRef, useState } from 'react';
import { PrzyciskUdostepnij, czyMoznaUdostepnic, pobierzPlik } from '@/ui/Udostepnij';
import { flagi } from './kontekst';
import { Przycisk } from '@/ui/Przycisk';
import { useOknoModalne } from '@/ui/useOknoModalne';
import type * as Zdjecia from './zdjeciaBudowy';

/**
 * Wspólne elementy zdjęć notatnika budowy i skanów wydatków (E16-04b, E17-03b): ładowanie magazynu
 * zdjęć, miniatura (albo zastępczy podpis, gdy zdjęcia nie ma na tym urządzeniu) i podgląd w oknie.
 */

/** Magazyn zdjęć — osobny leniwy kawałek (IndexedDB, canvas), doczytywany przy pierwszym użyciu. */
let modulZdjec: Promise<typeof Zdjecia> | null = null;
export const zdjecia = () => (modulZdjec ??= import('./zdjeciaBudowy'));

const PRZYCISK = 'min-h-11 min-w-11';

/** Miniatura zdjęcia z magazynu; brak na tym urządzeniu → zastępczy podpis. */
export function Miniatura({ id, naPodglad }: { id: string; naPodglad: (id: string) => void }) {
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
export function Podglad({ id, naZamknij }: { id: string; naZamknij: () => void }) {
  const [stan, ustawStan] = useState<{ url: string | null; brak: boolean }>({
    url: null,
    brak: false,
  });
  const [plik, ustawPlik] = useState<File | null>(null);
  // „Pobierz” i „Udostępnij” tylko, gdy przeglądarka umie udostępnić (bez tego okno ma samo „Zamknij”).
  const udostepnianie = flagi.mobilne && plik !== null && czyMoznaUdostepnic(plik);
  const okno = useRef<HTMLDivElement>(null);
  const zamknij = useRef<HTMLButtonElement>(null);
  const { naKlawisz, naKlikTla } = useOknoModalne({
    okno,
    naZamknij,
    fokusStartowy: zamknij,
    zwrocFokus: true,
  });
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
      const typ = w.wartosc.obraz.type || 'image/jpeg';
      ustawPlik(
        new File(
          [w.wartosc.obraz],
          `zdjecie-budowy.${typ === 'image/jpeg' ? 'jpg' : typ.split('/')[1]}`,
          {
            type: typ,
          },
        ),
      );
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
      onClick={naKlikTla}
      onKeyDown={naKlawisz}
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
      <div className="flex flex-wrap justify-center gap-2">
        {udostepnianie && plik && (
          <Przycisk className={PRZYCISK} onClick={() => pobierzPlik(plik)}>
            Pobierz zdjęcie
          </Przycisk>
        )}
        {udostepnianie && plik && (
          <PrzyciskUdostepnij
            className={PRZYCISK}
            generuj={async () => plik}
            probka={{ nazwa: plik.name, typ: plik.type }}
            tytul="Zdjęcie z budowy"
            etykieta="Udostępnij zdjęcie"
          />
        )}
        <Przycisk ref={zamknij} className={PRZYCISK} onClick={naZamknij}>
          Zamknij
        </Przycisk>
      </div>
    </div>
  );
}
