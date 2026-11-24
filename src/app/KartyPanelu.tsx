import { useEffect, useState } from 'react';
import type { Panel } from '@/asystent/pomoc';
import { spelniony } from '@/asystent/warunki';
import { Przycisk } from '@/ui/Przycisk';
import { fabryka, Leniwie } from './Leniwe';
import { pomocWlaczona } from './asystentFlaga';
import { funkcjaWlaczona } from './funkcje';
import { wczytajPreferencje } from './funkcjeZestawy';
import { tytulKarty } from './infoProjektu';
import { useProjekt } from './kontekst';
import { CELE_PANELI, przejdzDoPanelu } from './pomocPaneli';

/**
 * E23-01a: stała karta „Co dalej” i spis sekcji panelu — jeden leniwy kawałek (poza JS startowym),
 * doczytywany po pierwszym geście albo po czasie (`useGotowe`), z miejscem zarezerwowanym w układzie.
 */

const trescCoDalej = fabryka(
  'CoDalej',
  () => import('./CoDalej'),
  (m) => m.default,
);

const trescCoTeraz = fabryka(
  'KartaCoTeraz',
  () => import('./KartaCoTeraz'),
  (m) => m.default,
);

/**
 * Karta „Co teraz” (E21-05d, ADR-049 p. 6): w „Prostym” zawsze przy domu w projekcie, w „Pełnym” tylko
 * gdy projekt ma stan list (`checks`), w „Ekspercie” nigdy. Zestaw „Własny” liczy się wg poziomu szczegółów.
 * Podlega wyłącznikom `listy` i `podpowiedzi`. Dopiero ta decyzja montuje leniwą kartę (i dane list).
 */
function KartaCoTerazBramka() {
  const maDom = useProjekt((s) => s.historia.projekt.objects.some((o) => o.type === 'house'));
  const wlasna = useProjekt((s) => spelniony('ma-wlasna-granice', s.historia.projekt));
  const maStan = useProjekt((s) => s.historia.projekt.checks !== undefined);
  if (!pomocWlaczona() || !funkcjaWlaczona('listy')) return null;
  const pref = wczytajPreferencje();
  const poziom = pref.z === 'wlasny' ? pref.p : pref.z;
  const widoczna = poziom === 'prosty' ? maDom : poziom === 'pelny' ? maStan : false;
  if (!widoczna) return null;
  // Na projekcie przykładowym lista „co teraz” nic nie mówi — zachęta do wskazania własnej działki.
  if (!wlasna)
    return (
      <p className="karta p-3 text-sm text-tekst-slaby" data-testid="co-teraz-przyklad">
        To przykład. Wskaż swoją działkę, a pokażę, od czego zacząć.
      </p>
    );
  return (
    <Leniwie opis="co teraz" cicho zastepczy={null}>
      {(proba) => {
        const Karta = trescCoTeraz(proba);
        return <Karta />;
      }}
    </Leniwie>
  );
}

/**
 * Stała, zwijana karta „Co dalej” (≤ 3 wskazówki z `co-dalej.json` przez `CoDalej`). Treść
 * doczytuje się dopiero po rozwinięciu; z kartą startu nad sobą karta zaczyna zwinięta.
 */
function KartaCoDalej({ rozwinietaDomyslnie }: { rozwinietaDomyslnie: boolean }) {
  const [wybor, ustaw] = useState<boolean | null>(null);
  if (!pomocWlaczona()) return null;
  const otwarta = wybor ?? rozwinietaDomyslnie;
  return (
    <details
      open={otwarta}
      data-testid="karta-co-dalej"
      className="karta p-3 text-sm"
      onToggle={(e) => ustaw(e.currentTarget.open)}
    >
      <summary className="cursor-pointer font-semibold">Co dalej</summary>
      {otwarta && (
        <Leniwie opis="co dalej" cicho zastepczy={null}>
          {(proba) => {
            const Tresc = trescCoDalej(proba);
            return <Tresc karta />;
          }}
        </Leniwie>
      )}
    </details>
  );
}

const trescProjektu = fabryka(
  'KartaProjekt',
  () => import('./KartaProjekt'),
  (m) => m.default,
);

/**
 * Karta „Projekt” (E21-06c): nazwa, inwestor, adres, autor, rewizja. Zwinięta; formularz doczytuje się po
 * rozwinięciu. Tytuł karty przeglądarki ustawia się tu (leniwy kawałek — poza JS startowym).
 */
function KartaProjektu() {
  const [otwarta, ustawOtwarta] = useState(false);
  const nazwa = useProjekt((s) => s.historia.projekt.info?.name);
  useEffect(() => {
    document.title = tytulKarty(nazwa);
  }, [nazwa]);
  return (
    <details
      open={otwarta}
      data-testid="karta-projektu"
      className="karta p-3 text-sm"
      onToggle={(e) => ustawOtwarta(e.currentTarget.open)}
    >
      <summary className="cursor-pointer font-semibold">
        Projekt{nazwa ? <span className="font-normal text-tekst-slaby"> — {nazwa}</span> : null}
      </summary>
      {otwarta && (
        <Leniwie opis="projekt" cicho zastepczy={null}>
          {(proba) => {
            const Tresc = trescProjektu(proba);
            return <Tresc />;
          }}
        </Leniwie>
      )}
    </details>
  );
}

const SEKCJE: readonly (readonly [string, Panel])[] = [
  ['Działka', 'dzialka'],
  ['Dom', 'paleta'],
  ['Przepisy', 'zgodnosc'],
  ['Budowa i koszty', 'plan-budowy'],
];

const PROBY = 40;
const CO_MS = 100;

/**
 * Przewija do sekcji i daje fokus jej nagłówkowi. Sekcje doczytywane leniwie (zgodność, plan budowy)
 * mogą jeszcze nie istnieć — czekamy na nie do ~4 s. „Budowa i koszty” bez planu budowy prowadzi do kosztorysu.
 */
export function doSekcji(panel: Panel, proba = 0): void {
  const jest = (p: Panel) => CELE_PANELI[p].region.some((s) => document.querySelector(s) !== null);
  const cel = [panel, ...(panel === 'plan-budowy' ? (['kosztorys'] as const) : [])].find(jest);
  if (cel) przejdzDoPanelu(cel);
  else if (proba < PROBY) setTimeout(() => doSekcji(panel, proba + 1), CO_MS);
}

/** `bezCoDalej` — przy otwartym asystencie „Co dalej” pokazuje on sam na końcu (E23-25: raz na ekranie). */
export function KartyPanelu({
  rozwinietaDomyslnie,
  bezCoDalej = false,
}: {
  rozwinietaDomyslnie: boolean;
  bezCoDalej?: boolean;
}) {
  return (
    <>
      <KartaCoTerazBramka />
      {!bezCoDalej && <KartaCoDalej rozwinietaDomyslnie={rozwinietaDomyslnie} />}
      <KartaProjektu />
      <nav aria-label="Spis sekcji panelu">
        <ul className="flex flex-wrap gap-1.5">
          {SEKCJE.map(([nazwa, panel]) => (
            <li key={panel}>
              <Przycisk rozmiar="s" onClick={() => doSekcji(panel)}>
                {nazwa}
              </Przycisk>
            </li>
          ))}
        </ul>
      </nav>
    </>
  );
}
