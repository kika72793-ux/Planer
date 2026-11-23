import { useEffect, useState } from 'react';
import type { Panel } from '@/asystent/pomoc';
import {
  coDalej,
  odczytajWskazowki,
  type CelWskazowki,
  type PlikWskazowek,
  type Wskazowka,
} from '@/asystent/coDalej';
import type { Wynik } from '@/wspolne/wynik';
import { BEZ_KONTEKSTU } from '@/asystent/warunki';
import { Przycisk } from '@/ui/Przycisk';
import { asystentWlaczony } from './asystentFlaga';
import { useProjekt } from './kontekst';
import { przejdzDoPanelu } from './pomocPaneli';
import { fabryka, Leniwie } from './Leniwe';
import { poradnikiWlaczone } from './poradnikiFlaga';
import { zestawAplikacji } from './zestawAplikacji';
import { dzisiaj } from './dzien';
import { funkcjaWlaczona } from './funkcje';
import { wczytajPreferencje, zestawZapisany } from './funkcjeZestawy';

const okno = fabryka(
  'PoradnikiOkno',
  () => import('./PoradnikiOkno'),
  (m) => m.PoradnikiOkno,
);

const DOTYK = 'max-sm:min-h-11';

/** Plik „co dalej?” wczytywany dynamicznie i zapamiętany do końca sesji (błąd pobrania nie jest pamiętany). */
let wczytane: Promise<Wynik<PlikWskazowek, string[]>> | null = null;
const wskazowkiCoDalej = (): Promise<Wynik<PlikWskazowek, string[]>> =>
  (wczytane ??= import('@dane/scenariusze/co-dalej.json').then(
    (m) => odczytajWskazowki(m.default),
    (blad: unknown) => {
      wczytane = null;
      throw blad;
    },
  ));

/** Otwiera panel asystenta przyciskiem wejścia (jak kliknięcie użytkownika); fokus na nagłówku, gdy już otwarty. */
function otworzAsystenta(): void {
  const otwarty = document.querySelector<HTMLElement>('[data-testid="asystent-naglowek"]');
  if (otwarty) {
    otwarty.focus();
    return;
  }
  const wejscie = [
    ...document.querySelectorAll<HTMLButtonElement>('section[aria-label="Na start"] button'),
  ].find((b) => b.textContent?.trim() === 'Asystent — krok po kroku');
  wejscie?.click();
}

/**
 * Panel „Listy kontrolne” (zakładka) i okno „Ustawienia” pojawiają się z opóźnieniem (leniwe kawałki):
 * ponawiamy przejście do ~2 s, aż element istnieje.
 */
function doPanelu(panel: Panel, proba = 0): void {
  const opoznione = panel === 'listy' || panel === 'ustawienia';
  if (!przejdzDoPanelu(panel) && opoznione && proba < 20) {
    setTimeout(() => doPanelu(panel, proba + 1), 100);
  }
}

/**
 * „Co dalej?” (E12-03c, ADR-046): do 3 wskazówek z `co-dalej.json`, wybranych deterministycznie z projektu
 * (te same predykaty co pominięcia kroków asystenta). Cel: panel (rozwinięcie i fokus nagłówka),
 * poradnik (okno poradników) albo asystent. Nic nie zmienia w projekcie.
 */
export default function CoDalej({ karta = false }: { karta?: boolean }) {
  const projekt = useProjekt((s) => s.historia.projekt);
  const [wskazowki, ustaw] = useState<readonly Wskazowka[] | null>(null);
  const [poradnik, ustawPoradnik] = useState<string | null>(null);

  useEffect(() => {
    let zywy = true;
    void (async () => {
      const dane = await wskazowkiCoDalej().catch(() => null);
      if (!zywy || dane === null || !dane.ok) return;
      // Liczba uwag z oceny reguł tylko dla projektu z domem (predykat `ma-ostrzezenia-regul`).
      let ostrzezenia = 0;
      if (projekt.objects.some((o) => o.type === 'house')) {
        const { ocenProjekt } = await import('@/reguly/ocena');
        const ocena = ocenProjekt(projekt, zestawAplikacji(), dzisiaj());
        ostrzezenia = ocena.wyniki.filter(
          (w) => w.status === 'nie-spelnia' || w.status === 'wymaga-sprawdzenia',
        ).length;
      }
      const wybrane = coDalej(
        projekt,
        dane.wartosc.wskazowki,
        {
          ...BEZ_KONTEKSTU,
          ostrzezeniaRegul: ostrzezenia,
          zestaw: wczytajPreferencje().z,
          zestawZapisany: zestawZapisany(),
        },
        20,
      )
        .filter((w) => (w.cel.rodzaj === 'asystent' ? asystentWlaczony() : true))
        .filter((w) => (w.cel.rodzaj === 'poradnik' ? poradnikiWlaczone() : true))
        .filter((w) =>
          w.cel.rodzaj === 'panel' && w.cel.panel === 'listy' ? funkcjaWlaczona('listy') : true,
        )
        .slice(0, 3);
      if (zywy) ustaw(wybrane);
    })();
    return () => {
      zywy = false;
    };
  }, [projekt]);

  if (wskazowki === null || (wskazowki.length === 0 && !karta)) return null;

  const idz = (cel: CelWskazowki) => {
    if (cel.rodzaj === 'panel') doPanelu(cel.panel);
    else if (cel.rodzaj === 'poradnik') ustawPoradnik(cel.slug);
    else otworzAsystenta();
  };
  const lista = (
    <>
      <ul className="flex flex-col gap-1">
        {wskazowki.map((w) => (
          <li key={w.id}>
            <Przycisk
              className={`text-left ${DOTYK}`}
              data-wskazowka={w.id}
              data-cel={w.cel.rodzaj}
              onClick={() => idz(w.cel)}
            >
              {w.tekst}
            </Przycisk>
          </li>
        ))}
      </ul>
      {poradnik !== null && (
        <Leniwie opis="poradnik">
          {(proba) => {
            const Okno = okno(proba);
            return <Okno poczatkowy={poradnik} naZamknij={() => ustawPoradnik(null)} />;
          }}
        </Leniwie>
      )}
    </>
  );
  // Stała karta panelu (E23-01a): tytuł daje `<summary>` karty; bez wskazówek — krótka informacja.
  if (karta) {
    return (
      <div data-testid="co-dalej-karta" className="mt-2 flex flex-col gap-1">
        {wskazowki.length === 0 ? (
          <p className="text-tekst-slaby">Na razie brak wskazówek.</p>
        ) : (
          lista
        )}
      </div>
    );
  }
  return (
    <section aria-label="Co dalej?" data-testid="co-dalej" className="mt-2 flex flex-col gap-1">
      <h4 className="font-semibold">Co dalej?</h4>
      {lista}
    </section>
  );
}
