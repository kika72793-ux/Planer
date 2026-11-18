import { lazy, Suspense, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { Projekt } from '@/projekt/schemat';
import { Przycisk } from '@/ui/Przycisk';
import { ZDARZENIE_PLIKU } from '@/ui/udostepnianie';
import { ROZSZERZENIE } from '@/zapis/plikLekki';

const Zapis = lazy(() => import('./OknoRodo').then((m) => ({ default: m.ZapisPliku })));

interface Opcje {
  dni: number;
  /** Safari bez instalacji i bez trwałego magazynu: dodatkowe zdanie o usuwaniu danych. */
  ostrzezenieSafari: boolean;
  projekt: () => Projekt;
  naPozniej: () => void;
  /** Zapis pliku zakończony i okno zapisu zamknięte — można zdjąć przypomnienie. */
  naKoniec: () => void;
}

const dniTekst = (n: number) => `${n} ${n === 1 ? 'dzień' : 'dni'}`;

function Przypomnienie({ dni, ostrzezenieSafari, projekt, naPozniej, naKoniec }: Opcje) {
  const [zapis, ustawZapis] = useState<Projekt | null>(null);
  const [zapisano, ustawZapisano] = useState(false);
  // Pasek znika od razu po zapisie pliku; okno „Udostępnij” (telefon) zostaje do zamknięcia.
  useEffect(() => {
    const naPlik = (e: Event) => {
      if (String((e as CustomEvent).detail).endsWith(ROZSZERZENIE)) ustawZapisano(true);
    };
    window.addEventListener(ZDARZENIE_PLIKU, naPlik);
    return () => window.removeEventListener(ZDARZENIE_PLIKU, naPlik);
  }, []);
  useEffect(() => {
    if (zapisano && !zapis) naKoniec();
  }, [zapisano, zapis, naKoniec]);
  return (
    <>
      {!zapisano && (
        <div
          role="status"
          data-testid="przypomnienie-zapisu"
          className="fixed inset-x-2 bottom-2 z-40 flex max-w-md flex-col gap-2 rounded-karta border border-info-obw bg-info-tlo p-3 text-sm text-info shadow-wyskakujace sm:left-auto"
        >
          <p>
            Projekt nie był zapisany do pliku od {dniTekst(dni)}. Zapisz plik — to kopia, którą masz
            zawsze pod ręką.
            {ostrzezenieSafari &&
              ' Ta przeglądarka może usunąć dane strony nieodwiedzanej przez 7 dni.'}
          </p>
          <div className="flex flex-wrap justify-end gap-2">
            <Przycisk className="min-h-11" onClick={() => ustawZapis(projekt())}>
              Zapisz plik
            </Przycisk>
            <Przycisk className="min-h-11" onClick={naPozniej}>
              Przypomnij później
            </Przycisk>
          </div>
        </div>
      )}
      {zapis && (
        <Suspense fallback={null}>
          <Zapis projekt={zapis} naKoniec={() => ustawZapis(null)} />
        </Suspense>
      )}
    </>
  );
}

/** Pokazuje przypomnienie poza drzewem aplikacji (nienachalny pasek); zwraca funkcję zamykającą. */
export function pokazPrzypomnienie(opcje: Opcje): () => void {
  const wezel = document.createElement('div');
  document.body.append(wezel);
  const korzen = createRoot(wezel);
  korzen.render(<Przypomnienie {...opcje} />);
  return () => {
    korzen.unmount();
    wezel.remove();
  };
}
