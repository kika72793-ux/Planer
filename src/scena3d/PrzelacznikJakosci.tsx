import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type RefObject,
} from 'react';
import { OPCJE_JAKOSCI, opcjaTrybu, type TrybJakosci } from './trybJakosci';

const PRZYCISK =
  'rounded border border-obramowanie-mocne bg-powierzchnia/90 px-2 py-1.5 text-sm whitespace-nowrap text-tekst hover:bg-powierzchnia-2 focus-visible:outline-2 focus-visible:outline-fokus sm:px-3 niski:px-1.5 niski:text-xs';

/** Odstęp (px) listy od krawędzi sceny (dołu i lewej strony). */
const MARGINES = 8;
/** Najmniejsza wysokość listy (px), nawet gdy scena jest niska — dalej przewijanie. */
const NAJMNIEJSZA_WYSOKOSC = 120;

/**
 * Nakładka sceny 3D (E9-03b): przycisk „Jakość: …” i lista wyboru trybu — Auto (adaptacja,
 * ADR-025) albo stały poziom. Wzorzec „przycisk + listbox”: przycisk ma `aria-haspopup="listbox"`
 * i `aria-expanded`; lista (`role="listbox"`) przejmuje fokus, a aktywną opcję wskazuje
 * `aria-activedescendant`. Klawiatura: ↑ ↓ Home End — wybór opcji, Enter / spacja — zatwierdzenie,
 * Esc — zamknięcie z powrotem na przycisk (nie dociera do skrótów edytora). Dotyk i mysz: klik w
 * opcję. Lista zamyka się po kliknięciu poza nią i po opuszczeniu fokusem. Niczego nie zapisuje —
 * wybór przekazuje `naWybor`. Lista jest pozycjonowana względem najbliższego rodzica z
 * `position` (rząd przycisków sceny): pod nim, równo z jego prawą krawędzią.
 */
export function PrzelacznikJakosci({
  tryb,
  naWybor,
  kontener,
}: {
  tryb: TrybJakosci;
  naWybor: (tryb: TrybJakosci) => void;
  /** Kontener sceny: lista nie wychodzi poza jego dolną krawędź (przewija się). */
  kontener: RefObject<HTMLElement | null>;
}) {
  const id = useId();
  const [otwarta, ustawOtwarta] = useState(false);
  const indeksWybranego = Math.max(
    0,
    OPCJE_JAKOSCI.findIndex((o) => o.tryb === tryb),
  );
  const [aktywna, ustawAktywna] = useState(indeksWybranego);
  const korzen = useRef<HTMLDivElement>(null);
  const przycisk = useRef<HTMLButtonElement>(null);
  const lista = useRef<HTMLDivElement>(null);
  const idListy = `${id}-lista`;
  const idOpcji = (i: number) => `${id}-opcja-${i}`;

  const otworz = () => {
    ustawAktywna(indeksWybranego);
    ustawOtwarta(true);
  };
  const zamknij = (zFokusem: boolean) => {
    ustawOtwarta(false);
    if (zFokusem) przycisk.current?.focus();
  };
  const wybierz = (i: number) => {
    const opcja = OPCJE_JAKOSCI[i];
    if (opcja) naWybor(opcja.tryb);
    zamknij(true);
  };

  // Po otwarciu fokus idzie na listę, a jej wymiary mieszczą się w scenie (bez stanu: wprost w DOM).
  useLayoutEffect(() => {
    const l = lista.current;
    if (!otwarta || !l) return;
    l.focus({ preventScroll: true });
    const scena = kontener.current?.getBoundingClientRect();
    if (!scena) return;
    const wolne = scena.bottom - l.getBoundingClientRect().top - MARGINES;
    l.style.maxHeight = `${Math.max(NAJMNIEJSZA_WYSOKOSC, Math.floor(wolne))}px`;
    l.style.maxWidth = `${Math.max(0, Math.floor(scena.width - 2 * MARGINES))}px`;
  }, [otwarta, kontener]);

  // Kliknięcie lub dotknięcie poza przełącznikiem zamyka listę (bez zabierania fokusu).
  useEffect(() => {
    if (!otwarta) return;
    const poza = (e: PointerEvent) => {
      if (!korzen.current?.contains(e.target as Node | null)) ustawOtwarta(false);
    };
    document.addEventListener('pointerdown', poza, true);
    return () => document.removeEventListener('pointerdown', poza, true);
  }, [otwarta]);

  // Aktywna opcja zawsze widoczna na przewijanej liście.
  useEffect(() => {
    if (!otwarta) return;
    document.getElementById(`${id}-opcja-${aktywna}`)?.scrollIntoView?.({ block: 'nearest' });
  }, [otwarta, aktywna, id]);

  const naKlawiszPrzycisku = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    e.stopPropagation();
    if (!otwarta) otworz();
  };

  const naKlawiszListy = (e: KeyboardEvent<HTMLDivElement>) => {
    const ostatnia = OPCJE_JAKOSCI.length - 1;
    switch (e.key) {
      case 'ArrowDown':
        ustawAktywna((i) => Math.min(ostatnia, i + 1));
        break;
      case 'ArrowUp':
        ustawAktywna((i) => Math.max(0, i - 1));
        break;
      case 'Home':
        ustawAktywna(0);
        break;
      case 'End':
        ustawAktywna(ostatnia);
        break;
      case 'Enter':
      case ' ':
        wybierz(aktywna);
        break;
      case 'Escape':
        zamknij(true);
        break;
      case 'Tab':
        // Fokus wraca na przycisk, a przeglądarka przesuwa go dalej (Shift+Tab — wstecz).
        zamknij(true);
        return;
      default:
        return;
    }
    e.preventDefault();
    e.stopPropagation();
  };

  return (
    <div
      ref={korzen}
      data-testid="jakosc-przelacznik"
      onBlur={(e) => {
        if (otwarta && !korzen.current?.contains(e.relatedTarget as Node | null)) {
          ustawOtwarta(false);
        }
      }}
    >
      <button
        ref={przycisk}
        type="button"
        data-testid="jakosc-przycisk"
        aria-haspopup="listbox"
        aria-expanded={otwarta}
        aria-controls={otwarta ? idListy : undefined}
        onClick={() => (otwarta ? zamknij(false) : otworz())}
        onKeyDown={naKlawiszPrzycisku}
        className={PRZYCISK}
      >
        Jakość: {opcjaTrybu(tryb).nazwa}
      </button>
      {otwarta && (
        <div
          ref={lista}
          id={idListy}
          role="listbox"
          aria-label="Jakość widoku 3D"
          aria-activedescendant={idOpcji(aktywna)}
          tabIndex={-1}
          data-testid="jakosc-lista"
          onKeyDown={naKlawiszListy}
          className="absolute top-full right-0 z-10 mt-1 w-84 overflow-y-auto rounded border border-obramowanie-mocne bg-powierzchnia py-1 text-sm text-tekst shadow-wyskakujace outline-none"
        >
          {OPCJE_JAKOSCI.map((opcja, i) => {
            const wybrana = opcja.tryb === tryb;
            return (
              <div
                key={String(opcja.tryb)}
                id={idOpcji(i)}
                role="option"
                aria-selected={wybrana}
                aria-labelledby={`${idOpcji(i)}-nazwa`}
                aria-describedby={`${idOpcji(i)}-opis`}
                data-testid={`jakosc-opcja-${String(opcja.tryb)}`}
                // Fokus zostaje na liście (klik w opcję nie może go zabrać ani zamknąć listy).
                onMouseDown={(e) => e.preventDefault()}
                onMouseMove={() => ustawAktywna(i)}
                onClick={() => wybierz(i)}
                className={`flex min-h-11 cursor-pointer touch-manipulation items-start gap-2 px-3 py-1.5 ${
                  i === aktywna ? 'bg-powierzchnia-2 outline-2 -outline-offset-2 outline-fokus' : ''
                }`}
              >
                <span aria-hidden="true" className="w-4 shrink-0 text-akcent">
                  {wybrana ? '✓' : ''}
                </span>
                <span className="min-w-0">
                  <span
                    id={`${idOpcji(i)}-nazwa`}
                    className={`block ${wybrana ? 'font-semibold' : 'font-medium'}`}
                  >
                    {opcja.nazwa}
                  </span>
                  <span id={`${idOpcji(i)}-opis`} className="block text-xs text-tekst-slaby">
                    {opcja.opis}
                  </span>
                </span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
