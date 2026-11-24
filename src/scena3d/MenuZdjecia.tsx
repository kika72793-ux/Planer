import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type RefObject,
} from 'react';
import { EKSPORT_GLTF_WLACZONY, PODPOWIEDZ_EKSPORTU } from './eksportGltf';
import { dostepnoscFotorealizmu, FOTOREALIZM_WLACZONA } from './fotorealizm';
import {
  dostepnoscRozdzielczosci,
  GLEBIA_WLACZONA,
  ROZDZIELCZOSCI,
  rozmiarZdjecia,
  type IdRozdzielczosci,
  type RozdzielczoscZdjecia,
  type RozmiarPx,
} from './prezentacja';

const PRZYCISK =
  'rounded border border-obramowanie-mocne bg-powierzchnia/90 px-2 py-1.5 text-sm whitespace-nowrap text-tekst hover:bg-powierzchnia-2 focus-visible:outline-2 focus-visible:outline-fokus aria-disabled:opacity-60 sm:px-3 niski:px-1.5 niski:text-xs';

/** Odstęp (px) menu od krawędzi sceny (dołu i lewej strony). */
const MARGINES = 8;
/** Najmniejsza wysokość menu (px), nawet gdy scena jest niska — dalej przewijanie. */
const NAJMNIEJSZA_WYSOKOSC = 120;

/** Co scena mówi menu o możliwościach zdjęcia (czytane przy otwarciu menu). */
export interface InformacjeZdjecia {
  /** Największy bok tekstury karty graficznej (px). */
  maksTekstury: number;
  /** Rozmiar bufora płótna sceny (px) — rozdzielczość „Ekran”. */
  ekran: RozmiarPx;
  /** Zdjęcie może mieć głębię ostrości (poziom Ultra / Wysoka). */
  glebia: boolean;
  /** Telefon / tablet: bez rozdzielczości, które nie mieszczą się w pamięci. */
  dotyk: boolean;
}

type Pozycja =
  | { rodzaj: 'zdjecie'; r: RozdzielczoscZdjecia }
  | { rodzaj: 'rozmycie' }
  | { rodzaj: 'foto' }
  | { rodzaj: 'eksport' };

const POZYCJE: readonly Pozycja[] = [
  ...ROZDZIELCZOSCI.map((r): Pozycja => ({ rodzaj: 'zdjecie', r })),
  ...(GLEBIA_WLACZONA ? [{ rodzaj: 'rozmycie' } as const] : []),
  ...(FOTOREALIZM_WLACZONA ? [{ rodzaj: 'foto' } as const] : []),
  ...(EKSPORT_GLTF_WLACZONY ? [{ rodzaj: 'eksport' } as const] : []),
];

/**
 * Menu „Zdjęcie” sceny 3D (E9-05): rozdzielczość PNG (Ekran, Full HD, 4K) i opcja „Rozmycie tła”
 * (głębia ostrości, domyślnie wyłączona). Wzorzec „przycisk + menu”: `aria-haspopup="menu"`,
 * `aria-expanded`, pozycje `menuitem` i `menuitemcheckbox`; aktywną wskazuje `aria-activedescendant`.
 * Pozycje niedostępne (4K na telefonie, rozmycie poniżej poziomu Wysoka) są `aria-disabled` z opisem
 * powodu — nadal osiągalne klawiaturą, ale bez działania. Klawiatura: ↑ ↓ Home End, Enter / spacja,
 * Esc (z powrotem na przycisk, bez dalszego przekazywania — nie odznacza obiektu), Tab zamyka.
 * Niczego nie zapisuje: wybór rozdzielczości wywołuje `naZdjecie`, a zdjęcie robi scena.
 */
export function MenuZdjecia({
  zajety,
  informacje,
  naZdjecie,
  naFotorealizm,
  naEksport,
  kontener,
}: {
  /** Trwa zdjęcie: przycisk jest wyszarzony (`aria-disabled`), menu się nie otwiera. */
  zajety: boolean;
  /** Odczyt możliwości sceny (limit tekstury, rozmiar ekranu); `null` — scena jeszcze nie gotowa. */
  informacje: () => InformacjeZdjecia | null;
  naZdjecie: (rozdzielczosc: IdRozdzielczosci, rozmycie: boolean) => void;
  /** „Fotorealistyczne (wolne)” (E9-07): otwiera panel śledzenia ścieżek. */
  naFotorealizm?: () => void;
  /** „Eksport 3D (.glb)” (E9-06): pobranie modelu dla Unreal Engine, Twinmotion, Blendera. */
  naEksport?: () => void;
  kontener: RefObject<HTMLElement | null>;
}) {
  const id = useId();
  const [otwarte, ustawOtwarte] = useState(false);
  const [aktywna, ustawAktywna] = useState(0);
  const [rozmycie, ustawRozmycie] = useState(false);
  const [info, ustawInfo] = useState<InformacjeZdjecia | null>(null);
  const korzen = useRef<HTMLDivElement>(null);
  const przycisk = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const idMenu = `${id}-menu`;
  const idPozycji = (i: number) => `${id}-pozycja-${i}`;

  const otworz = () => {
    if (zajety) return;
    ustawInfo(informacje());
    ustawAktywna(0);
    ustawOtwarte(true);
  };
  const zamknij = (zFokusem: boolean) => {
    ustawOtwarte(false);
    if (zFokusem) przycisk.current?.focus();
  };

  /** Dostępność pozycji i jej opisy (z bieżących informacji sceny). */
  const opisPozycji = (p: Pozycja): { dostepna: boolean; opis: string } => {
    if (p.rodzaj === 'eksport') return { dostepna: true, opis: PODPOWIEDZ_EKSPORTU };
    if (p.rodzaj === 'foto') {
      const dost = info
        ? dostepnoscFotorealizmu({ dotyk: info.dotyk, maksTekstury: info.maksTekstury })
        : { dostepna: true as const };
      return {
        dostepna: dost.dostepna,
        opis: dost.dostepna
          ? 'Śledzenie promieni na karcie graficznej: minuty, mało szumu, bez tekstur'
          : `Niedostępne: ${dost.powod}`,
      };
    }
    if (p.rodzaj === 'rozmycie') {
      const dostepna = info?.glebia ?? false;
      return {
        dostepna,
        opis: dostepna
          ? 'Ostrość na celu kamery, tło i pierwszy plan rozmyte'
          : 'Dostępne tylko na poziomie jakości Ultra lub Wysoka',
      };
    }
    if (!info) return { dostepna: true, opis: '' };
    const dost = dostepnoscRozdzielczosci(p.r, info);
    if (!dost.dostepna) return { dostepna: false, opis: `Niedostępne: ${dost.powod}` };
    const { szerokosc, wysokosc } = rozmiarZdjecia(p.r, info.ekran);
    return {
      dostepna: true,
      opis: p.r.id === 'ekran' ? `${szerokosc}×${wysokosc} px, jak na ekranie` : '',
    };
  };

  const zatwierdz = (i: number) => {
    const p = POZYCJE[i];
    if (!p || !opisPozycji(p).dostepna) return;
    if (p.rodzaj === 'foto') {
      zamknij(true);
      naFotorealizm?.();
      return;
    }
    if (p.rodzaj === 'eksport') {
      zamknij(true);
      naEksport?.();
      return;
    }
    if (p.rodzaj === 'rozmycie') {
      ustawRozmycie((w) => !w);
      return;
    }
    zamknij(true);
    naZdjecie(p.r.id, rozmycie && (info?.glebia ?? false));
  };

  // Po otwarciu fokus idzie na menu, a jego wymiary mieszczą się w scenie.
  useLayoutEffect(() => {
    const m = menu.current;
    if (!otwarte || !m) return;
    m.focus({ preventScroll: true });
    const scena = kontener.current?.getBoundingClientRect();
    if (!scena) return;
    const wolne = scena.bottom - m.getBoundingClientRect().top - MARGINES;
    m.style.maxHeight = `${Math.max(NAJMNIEJSZA_WYSOKOSC, Math.floor(wolne))}px`;
    m.style.maxWidth = `${Math.max(0, Math.floor(scena.width - 2 * MARGINES))}px`;
  }, [otwarte, kontener]);

  // Kliknięcie lub dotknięcie poza menu zamyka je (bez zabierania fokusu).
  useEffect(() => {
    if (!otwarte) return;
    const poza = (e: PointerEvent) => {
      if (!korzen.current?.contains(e.target as Node | null)) ustawOtwarte(false);
    };
    document.addEventListener('pointerdown', poza, true);
    return () => document.removeEventListener('pointerdown', poza, true);
  }, [otwarte]);

  useEffect(() => {
    if (!otwarte) return;
    document.getElementById(`${id}-pozycja-${aktywna}`)?.scrollIntoView?.({ block: 'nearest' });
  }, [otwarte, aktywna, id]);

  const naKlawiszPrzycisku = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    e.stopPropagation();
    if (!otwarte) otworz();
  };

  const naKlawiszMenu = (e: KeyboardEvent<HTMLDivElement>) => {
    const ostatnia = POZYCJE.length - 1;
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
        zatwierdz(aktywna);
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
      data-testid="zdjecie-menu"
      onBlur={(e) => {
        if (otwarte && !korzen.current?.contains(e.relatedTarget as Node | null)) {
          ustawOtwarte(false);
        }
      }}
    >
      <button
        ref={przycisk}
        type="button"
        data-testid="zdjecie-przycisk"
        aria-haspopup="menu"
        aria-expanded={otwarte}
        aria-controls={otwarte ? idMenu : undefined}
        aria-disabled={zajety || undefined}
        onClick={() => (otwarte ? zamknij(false) : otworz())}
        onKeyDown={naKlawiszPrzycisku}
        className={PRZYCISK}
      >
        Zdjęcie
      </button>
      {otwarte && (
        <div
          ref={menu}
          id={idMenu}
          role="menu"
          aria-label="Zdjęcie widoku 3D"
          aria-activedescendant={idPozycji(aktywna)}
          tabIndex={-1}
          data-testid="zdjecie-lista"
          onKeyDown={naKlawiszMenu}
          className="absolute top-full right-0 z-10 mt-1 w-72 overflow-y-auto rounded border border-obramowanie-mocne bg-powierzchnia py-1 text-sm text-tekst shadow-wyskakujace outline-none"
        >
          {POZYCJE.map((p, i) => {
            const { dostepna, opis } = opisPozycji(p);
            const pole = p.rodzaj === 'rozmycie';
            const foto = p.rodzaj === 'foto';
            const eksport = p.rodzaj === 'eksport';
            const zaznaczona = pole && rozmycie && dostepna;
            const nazwa = pole
              ? 'Rozmycie tła'
              : foto
                ? 'Fotorealistyczne (wolne)'
                : eksport
                  ? 'Eksport 3D (.glb) — Unreal, Twinmotion, Blender'
                  : p.r.nazwa;
            const klucz = pole ? 'rozmycie' : foto ? 'foto' : eksport ? 'eksport' : p.r.id;
            return (
              <div key={klucz}>
                {(pole || foto || eksport) && (
                  <div role="separator" className="my-1 border-t border-obramowanie" />
                )}
                <div
                  id={idPozycji(i)}
                  role={pole ? 'menuitemcheckbox' : 'menuitem'}
                  aria-checked={pole ? zaznaczona : undefined}
                  aria-disabled={dostepna ? undefined : true}
                  aria-labelledby={`${idPozycji(i)}-nazwa`}
                  aria-describedby={opis ? `${idPozycji(i)}-opis` : undefined}
                  data-testid={`zdjecie-opcja-${klucz}`}
                  // Fokus zostaje na menu (klik w pozycję nie może go zabrać ani zamknąć menu).
                  onMouseDown={(e) => e.preventDefault()}
                  onMouseMove={() => ustawAktywna(i)}
                  onClick={() => zatwierdz(i)}
                  className={`flex min-h-11 cursor-pointer touch-manipulation items-start gap-2 px-3 py-1.5 ${
                    dostepna ? '' : 'cursor-not-allowed opacity-60'
                  } ${i === aktywna ? 'bg-powierzchnia-2 outline-2 -outline-offset-2 outline-fokus' : ''}`}
                >
                  <span aria-hidden="true" className="w-4 shrink-0 text-akcent">
                    {zaznaczona ? '✓' : ''}
                  </span>
                  <span className="min-w-0">
                    <span id={`${idPozycji(i)}-nazwa`} className="block font-medium">
                      {nazwa}
                    </span>
                    {opis && (
                      <span id={`${idPozycji(i)}-opis`} className="block text-xs text-tekst-slaby">
                        {opis}
                      </span>
                    )}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
