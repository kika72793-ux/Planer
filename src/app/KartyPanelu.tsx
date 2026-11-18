import { useState } from 'react';
import type { Panel } from '@/asystent/pomoc';
import { Przycisk } from '@/ui/Przycisk';
import { fabryka, Leniwie } from './Leniwe';
import { pomocWlaczona } from './asystentFlaga';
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

export function KartyPanelu({ rozwinietaDomyslnie }: { rozwinietaDomyslnie: boolean }) {
  return (
    <>
      <KartaCoDalej rozwinietaDomyslnie={rozwinietaDomyslnie} />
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
