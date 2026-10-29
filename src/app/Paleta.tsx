import { useEffect, useRef } from 'react';
import { obiektDomyslny, TYPY_OBIEKTOW } from '@/projekt/domyslne';
import {
  czyOkragly,
  dlugoscOgrodzenia,
  maPolozenie,
  NAZWA_TYPU,
  type TypObiektu,
} from '@/projekt/obiekty';
import { formatujM, formatujPojemnosc } from '@/wspolne/jednostki';
import { TYP_PRZECIAGANIA } from '@/widok2d/Rzut';

/** Typowe wymiary do opisu w palecie: „3,00 × 6,00 m”, „ø 1,00 m”, „10,00 m”. */
function opisWymiarow(typ: TypObiektu): string {
  const o = obiektDomyslny(typ, 'x');
  if (!maPolozenie(o)) return formatujM(dlugoscOgrodzenia(o));
  if (o.type === 'tree' || o.type === 'shrub')
    return `ø ${formatujM(o.size[0])}, wys. ${formatujM(o.height)}`;
  if (czyOkragly(o)) return `ø ${formatujM(o.size[0])}`;
  const opis = `${formatujM(o.size[0]).replace(' m', '')} × ${formatujM(o.size[1])}`;
  return o.type === 'septic' ? `${opis}, ${formatujPojemnosc(o.capacity)}` : opis;
}

/**
 * Paleta obiektów (E2-09): jedno kliknięcie dodaje obiekt z typowymi wymiarami na środku
 * działki, przeciągnięcie na rzut — w miejscu upuszczenia. Nowy obiekt jest zaznaczony.
 */
export function Paleta({ naDodaj }: { naDodaj: (typ: TypObiektu) => void }) {
  return (
    <section aria-label="Paleta obiektów" className="rounded border border-stone-200 bg-white p-4">
      <h2 className="mb-2 font-semibold">Dodaj obiekt</h2>
      <ul className="grid grid-cols-2 gap-1.5">
        {TYPY_OBIEKTOW.map((typ) => (
          <li key={typ}>
            <button
              type="button"
              draggable
              data-typ={typ}
              className="flex w-full flex-col items-start rounded border border-stone-300 px-2 py-1 text-left text-sm hover:bg-stone-100"
              onClick={() => naDodaj(typ)}
              onDragStart={(e) => {
                e.dataTransfer.setData(TYP_PRZECIAGANIA, typ);
                e.dataTransfer.effectAllowed = 'copy';
              }}
            >
              <span>
                <span className="sr-only">Dodaj: </span>
                {NAZWA_TYPU[typ]}
              </span>
              <span className="text-xs text-stone-500">{opisWymiarow(typ)}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Skróty klawiaturowe (E2-09: „skróty klawiaturowe opisane w pomocy”). */
export const SKROTY: readonly [string, string][] = [
  ['Ctrl/⌘ + Z', 'cofnij'],
  ['Ctrl/⌘ + Shift + Z, Ctrl/⌘ + Y', 'ponów'],
  ['Ctrl/⌘ + C', 'kopiuj zaznaczone obiekty'],
  ['Ctrl/⌘ + V', 'wklej (kopia przesunięta o 1 m w prawo i 1 m w dół)'],
  ['Ctrl/⌘ + D', 'powiel zaznaczone'],
  ['Ctrl/⌘ + A', 'zaznacz wszystkie obiekty'],
  ['Delete, Backspace', 'usuń zaznaczone'],
  ['Shift + kliknięcie', 'dodaj obiekt do zaznaczenia albo go z niego usuń'],
  [
    'Zaznacz wiele (przycisk)',
    'dotknięcie obiektu dokłada go do zaznaczenia albo go z niego zdejmuje',
  ],
  ['Esc', 'odznacz; zakończ tryb dodawania; przerwij przeciąganie'],
  ['Shift w trakcie przeciągania', 'siatka 1 cm zamiast 5 cm'],
  ['Liczba + Enter w trakcie przeciągania', 'przesuń dokładnie o tę długość'],
  ['Strzałki (rzut)', 'przesuń widok'],
  ['+ / − (rzut)', 'przybliż / oddal'],
  ['0 (rzut)', 'dopasuj widok'],
  ['W / S, ↑ / ↓ (spacer 3D)', 'idź naprzód / wstecz'],
  ['A / D (spacer 3D)', 'krok w lewo / w prawo'],
  ['← / → (spacer 3D)', 'obróć się w lewo / w prawo'],
  ['Shift (spacer 3D)', 'idź szybciej (bieg)'],
  ['Przeciąganie myszą, kliknięcie sceny (spacer 3D)', 'rozglądaj się'],
  ['Joystick, przeciąganie palcem (spacer 3D, telefon)', 'ruch lewym kciukiem, rozglądanie prawym'],
  ['Esc (spacer 3D)', 'zakończ spacer'],
];

export function PomocSkrotow({ id, naZamknij }: { id: string; naZamknij: () => void }) {
  const naglowek = useRef<HTMLHeadingElement>(null);
  // Po otwarciu fokus trafia na nagłówek pomocy (czytnik ekranu zaczyna czytać od niej).
  useEffect(() => naglowek.current?.focus(), []);
  return (
    <section
      id={id}
      aria-label="Skróty klawiaturowe"
      className="rounded border border-sky-200 bg-sky-50 p-4"
    >
      <div className="mb-2 flex items-center justify-between">
        <h2 ref={naglowek} tabIndex={-1} className="font-semibold outline-none">
          Skróty klawiaturowe
        </h2>
        <button
          type="button"
          className="rounded border border-sky-300 bg-white px-2 py-1 text-sm"
          onClick={naZamknij}
        >
          Zamknij
        </button>
      </div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
        {SKROTY.map(([klawisze, opis]) => (
          <div key={klawisze} className="contents">
            <dt>
              <kbd className="rounded border border-sky-300 bg-white px-1 font-mono text-xs">
                {klawisze}
              </kbd>
            </dt>
            <dd>{opis}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
