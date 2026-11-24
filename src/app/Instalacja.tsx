import { lazy, Suspense, useEffect, useId, useRef, useState, type MouseEvent } from 'react';
import { Przycisk } from '@/ui/Przycisk';
import { useOknoModalne } from '@/ui/useOknoModalne';

/** Zdarzenie `beforeinstallprompt` (Chromium) — jeszcze poza typami DOM. */
interface ZdarzenieInstalacji extends Event {
  prompt: () => Promise<void>;
}
type OknoZZdarzeniem = Window & { __bip?: ZdarzenieInstalacji };

// E20-03c: „Przygotuj do pracy bez sieci” — osobny leniwy kawałek (nie w JS startowym).
const PracaOffline = lazy(() => import('./PracaOffline'));

const TELEFON = '(max-width: 639px), (max-height: 499px) and (orientation: landscape)';
const czyStandalone = () => window.matchMedia('(display-mode: standalone)').matches;
/**
 * Safari na iOS/iPadOS: brak zdarzenia instalacji, ale `navigator.standalone` jest zdefiniowane.
 * Safari na macOS też je ma — instrukcja „iPhone/iPad” tylko na urządzeniu dotykowym.
 */
const czyIos = () =>
  (navigator as Navigator & { standalone?: boolean }).standalone !== undefined &&
  navigator.maxTouchPoints > 1;
const czyIosStandalone = () =>
  (navigator as Navigator & { standalone?: boolean }).standalone === true;

function InstrukcjaIos({ naZamknij }: { naZamknij: () => void }) {
  const idTytulu = useId();
  const okno = useRef<HTMLDivElement>(null);
  const { naKlawisz, naKlikTla } = useOknoModalne({
    okno,
    naZamknij,
    fokusStartowy: 'okno',
    zwrocFokus: true,
    zatrzymajKlawisze: true,
    escGdyFokusWBody: true,
  });
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/40 p-3"
      onClick={naKlikTla}
    >
      <div
        ref={okno}
        role="dialog"
        aria-modal="true"
        aria-labelledby={idTytulu}
        tabIndex={-1}
        data-testid="instrukcja-ios"
        className="max-h-full w-full max-w-md overflow-y-auto rounded-karta bg-powierzchnia p-4 shadow-wyskakujace"
        onKeyDown={naKlawisz}
      >
        <h2 id={idTytulu} className="font-semibold">
          Zainstaluj aplikację na iPhonie lub iPadzie
        </h2>
        <ol className="mt-2 list-decimal pl-5 text-sm">
          <li>Otwórz tę stronę w Safari.</li>
          <li>Stuknij „Udostępnij”.</li>
          <li>Wybierz „Do ekranu początkowego”.</li>
          <li>Potwierdź przyciskiem „Dodaj”.</li>
        </ol>
        <div className="mt-4 flex justify-end">
          <Przycisk onClick={naZamknij}>Zamknij</Przycisk>
        </div>
      </div>
    </div>
  );
}

/**
 * „Zainstaluj aplikację” (E20-03a) — w pomocy. Chromium: `prompt()` na odłożonym zdarzeniu; Safari
 * na iOS: okno z instrukcją. W trybie samodzielnym (zainstalowana) nic.
 */
function PrzyciskInstalacji({ wMenu }: { wMenu: boolean }) {
  const [zdarzenie, ustawZdarzenie] = useState<ZdarzenieInstalacji | null>(
    () => (window as OknoZZdarzeniem).__bip ?? null,
  );
  const [zainstalowana, ustawZainstalowana] = useState(false);
  const [instrukcja, ustawInstrukcje] = useState(false);

  useEffect(() => {
    const nowe = (e: Event) => ustawZdarzenie(e as ZdarzenieInstalacji);
    const po = () => {
      (window as OknoZZdarzeniem).__bip = undefined;
      ustawZdarzenie(null);
      ustawZainstalowana(true);
    };
    window.addEventListener('beforeinstallprompt', nowe);
    window.addEventListener('appinstalled', po);
    return () => {
      window.removeEventListener('beforeinstallprompt', nowe);
      window.removeEventListener('appinstalled', po);
    };
  }, []);

  // E23-17: na telefonie przycisk jest w „Menu” (pomoc go nie dubluje).
  if (!wMenu && window.matchMedia(TELEFON).matches) return null;
  if (zainstalowana || czyStandalone() || czyIosStandalone()) return null;
  if (!zdarzenie && !czyIos()) return null;

  const kliknij = (e: MouseEvent) => {
    // W „Menu” arkusz zostaje otwarty — okno instrukcji iOS żyje w tym przycisku.
    e.stopPropagation();
    if (zdarzenie) {
      // Zdarzenie można wykorzystać raz — po `prompt()` przycisk znika do następnego zdarzenia.
      (window as OknoZZdarzeniem).__bip = undefined;
      ustawZdarzenie(null);
      void zdarzenie.prompt().catch(() => undefined);
    } else ustawInstrukcje(true);
  };

  return (
    <div className={wMenu ? undefined : 'mt-3'}>
      <Przycisk className={wMenu ? 'w-full justify-start' : undefined} onClick={kliknij}>
        Zainstaluj aplikację
      </Przycisk>
      {instrukcja && <InstrukcjaIos naZamknij={() => ustawInstrukcje(false)} />}
    </div>
  );
}

/**
 * E23-17: w „Menu” telefonu — „Zainstaluj aplikację” i (na dotyku, gdzie „Skróty” są ukryte)
 * „Pomoc i dane”; w pomocy (poza telefonem) — instalacja i przygotowanie do pracy bez sieci (E20-03c).
 */
export default function Instalacja({
  wMenu = false,
  naPomoc,
}: {
  wMenu?: boolean;
  naPomoc?: () => void;
}) {
  if (wMenu) {
    return (
      <>
        <PrzyciskInstalacji wMenu />
        <Przycisk className="justify-start pointer-fine:hidden" onClick={naPomoc}>
          Pomoc i dane
        </Przycisk>
      </>
    );
  }
  return (
    <>
      <PrzyciskInstalacji wMenu={false} />
      <Suspense fallback={null}>
        <PracaOffline />
      </Suspense>
    </>
  );
}
