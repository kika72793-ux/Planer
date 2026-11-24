import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Przycisk } from '@/ui/Przycisk';
import {
  WARSTWY_RZUTU,
  wczytajWarstwyRzutu,
  zapiszWarstwyRzutu,
  type WarstwaRzutu,
} from '@/widok2d/warstwyRzutu';
import { odmien } from '@/wspolne/liczebniki';
import { funkcjaWlaczona } from './funkcje';

/**
 * „Warstwy” przy rzucie (E22-10b, ADR-051 p. 14): przełączniki widoczności warstw rzutu.
 * Wybór jest preferencją urządzenia (`localStorage`, jak motyw) — nie trafia do projektu, historii
 * ani migawek. Warstwy bez znaczenia na ekranie (wymiary wewnętrzne, opisy) dotyczą PDF i DXF.
 * Moduł jest leniwy (`warstwyRzutu.ts` jest poza JS startowym); wywołujący dostaje zbiór ukrytych
 * warstw ekranowych (`naZmiane`). Przy wyłączonej funkcji „Rysunek dla profesjonalisty” komponent
 * nic nie pokazuje, a rzut jest taki jak dotąd (żadna warstwa nie jest ukryta).
 */

const NAZWY: Readonly<Record<WarstwaRzutu, string>> = {
  meble: 'Meble',
  wymiary: 'Wymiary',
  'wymiary-wewnetrzne': 'Wymiary wewnętrzne (PDF i DXF)',
  siatka: 'Siatka',
  strefy: 'Pomieszczenia (strefy)',
  podklad: 'Podkład',
  opisy: 'Opisy (PDF i DXF)',
};

/** Warstwy, które zmieniają rysunek na ekranie. */
const EKRANOWE: readonly WarstwaRzutu[] = ['meble', 'wymiary', 'siatka', 'strefy', 'podklad'];

function pamiecUrzadzenia(): Storage | undefined {
  try {
    return localStorage;
  } catch {
    return undefined;
  }
}

export default function WarstwyRzutu({
  naZmiane,
}: {
  naZmiane: (ukryte: ReadonlySet<string>) => void;
}) {
  const wlaczone = funkcjaWlaczona('rysunek-pro');
  const id = useId();
  const [widoczne, ustawWidoczne] = useState<ReadonlySet<WarstwaRzutu>>(() =>
    wczytajWarstwyRzutu(),
  );
  const [otwarte, ustawOtwarte] = useState(false);
  const przycisk = useRef<HTMLButtonElement>(null);
  const ukryte = useMemo(
    () => new Set(wlaczone ? EKRANOWE.filter((w) => !widoczne.has(w)) : []),
    [wlaczone, widoczne],
  );
  useEffect(() => naZmiane(ukryte), [ukryte, naZmiane]);
  // Po odmontowaniu (np. wyłączenie funkcji) rzut wraca do pełnych warstw.
  useEffect(() => () => naZmiane(new Set()), [naZmiane]);
  if (!wlaczone) return null;

  const przelacz = (w: WarstwaRzutu) => {
    const nowe = new Set(widoczne);
    if (!nowe.delete(w)) nowe.add(w);
    ustawWidoczne(nowe);
    zapiszWarstwyRzutu(pamiecUrzadzenia(), nowe);
  };
  // Licznik: warstwy ekranowe schowane na rzucie (domyślnie wyłączone wymiary wewnętrzne się nie liczą).
  const liczbaUkrytych = ukryte.size;
  const zamknij = () => {
    ustawOtwarte(false);
    przycisk.current?.focus();
  };

  return (
    <div
      className="absolute right-14 top-2 z-10 flex flex-col items-end gap-1 max-sm:left-1/2 max-sm:right-auto max-sm:-translate-x-1/2 max-sm:items-center"
      data-testid="warstwy-rzutu"
      onKeyDown={(e) => {
        if (e.key === 'Escape' && otwarte) {
          e.stopPropagation();
          zamknij();
        }
      }}
    >
      <Przycisk
        ref={przycisk}
        rozmiar="xs"
        className="max-sm:min-h-11"
        aria-expanded={otwarte}
        aria-controls={otwarte ? id : undefined}
        onClick={() => ustawOtwarte((o) => !o)}
      >
        Warstwy
        {liczbaUkrytych > 0 &&
          ` (${liczbaUkrytych} ${odmien(liczbaUkrytych, ['ukryta', 'ukryte', 'ukrytych'])})`}
      </Przycisk>
      {otwarte && (
        <div
          id={id}
          role="group"
          aria-label="Warstwy rzutu"
          className="karta flex max-w-[calc(100vw-4rem)] flex-col gap-1 p-2 text-sm"
        >
          {WARSTWY_RZUTU.map((w) => (
            <button
              key={w}
              type="button"
              role="switch"
              aria-checked={widoczne.has(w)}
              onClick={() => przelacz(w)}
              className="flex min-h-9 items-center gap-2 rounded-przycisk px-1 text-left max-sm:min-h-11"
            >
              <span
                aria-hidden="true"
                className="inline-block w-4 shrink-0 text-center font-semibold"
              >
                {widoczne.has(w) ? '✓' : ''}
              </span>
              {NAZWY[w]}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
