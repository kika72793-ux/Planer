import {
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  type KeyboardEvent,
  type PointerEvent,
  type RefObject,
} from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import type { IndeksPrzeszkod } from '@/geometria/kolizje';
import type { Punkt } from '@/geometria/odcinki';
import type { Projekt } from '@/projekt/schemat';
import type { PomiarKlatek } from './pomiar';
import { JoystickWirtualny } from '@/ui/JoystickWirtualny';
import {
  akumulujCzas,
  CZULOSC_DOTYKU,
  CZULOSC_MYSZY,
  czyJestWejscie,
  KODY_KLAWISZY_SPACERU,
  kameraPieszego,
  KROK_SYMULACJI,
  krokPieszego,
  obrocWidok,
  wyprowadzZPrzeszkody,
  type StanPieszego,
  type SterowanieSpaceru,
} from './spacer';

/**
 * Spacer (ADR-024). Część w `Canvas` (`PetlaSpaceru`): stały krok symulacji z akumulatorem,
 * kamera pieszego, rysowanie na żądanie tylko przy wejściu. Część w DOM (`useZdarzeniaSpaceru`,
 * `NakladkaDotyku`): klawiatura po `e.code`, mysz, Pointer Lock, dotyk. Nigdy nie wysyła
 * operacji — pozycja i kierunek to stan sceny (ref), nie projektu.
 */

/** Przeciągnięcie krótsze niż tyle px to „kliknięcie” (prośba o Pointer Lock). */
const PROG_KLIKNIECIA = 4;

export const KOMUNIKAT_KLAWIATURA =
  'Spacer: W A S D lub strzałki — ruch, przeciągnij lub kliknij scenę — rozglądanie, Esc — koniec spaceru';
export const KOMUNIKAT_DOTYK =
  'Spacer: joystick — ruch, przeciągnij prawą połowę ekranu — rozglądanie, „Zakończ spacer” — koniec';
export const KOMUNIKAT_ODBLOKOWANY = 'Kliknij scenę, aby rozglądać się myszą';

/** Pętla spaceru wewnątrz `Canvas`. */
export function PetlaSpaceru({
  projekt,
  indeks,
  start,
  srodek,
  sterowanie,
  naKoniec,
  pomiary,
  wysokoscTerenu,
}: {
  projekt: Projekt;
  /** Indeks przeszkód tego projektu (jeden na całą scenę, budowany w `Scena3D`). */
  indeks: IndeksPrzeszkod;
  start: StanPieszego;
  srodek: Punkt;
  sterowanie: SterowanieSpaceru;
  /** Spacer nie może trwać dalej (np. po zmianie projektu nie ma wolnego miejsca). */
  naKoniec: (komunikat: string) => void;
  /** Pomiary klatek (ADR-025): próbka tylko z klatki ciągłego ruchu (poprzednia też miała wejście). */
  pomiary: readonly PomiarKlatek[];
  /** Teren (E11-03b): wysokość terenu w punkcie (mm względem `y = 0` sceny); brak — płasko. */
  wysokoscTerenu?: ((p: Punkt) => number) | null;
}) {
  const kamera = useThree((s) => s.camera);
  const invalidate = useThree((s) => s.invalidate);
  const akumulator = useRef(0);
  const bylaAktywnosc = useRef(false);

  const ustawKamere = useEffectEvent(() => {
    const stan = sterowanie.stan;
    if (!stan) return;
    const k = kameraPieszego(stan, srodek, wysokoscTerenu);
    kamera.position.set(...k.pozycja);
    kamera.lookAt(...k.cel);
  });

  // Zmiana terenu w trakcie spaceru (np. dane NMT doszły) — oczy od razu na nowej wysokości.
  useLayoutEffect(() => {
    ustawKamere();
    invalidate();
  }, [wysokoscTerenu, invalidate]);

  useLayoutEffect(() => {
    sterowanie.ustawStan(start);
    sterowanie.ustawObudzenie(invalidate);
    ustawKamere();
    invalidate();
    return () => {
      sterowanie.ustawStan(null);
      sterowanie.ustawObudzenie(null);
    };
  }, [start, sterowanie, invalidate]);

  const naKoniecZdarzenie = useEffectEvent(naKoniec);
  // Zmiana projektu w trakcie spaceru: pieszy w nowej przeszkodzie albo poza działką.
  useEffect(() => {
    const stan = sterowanie.stan;
    if (!stan) return;
    const wynik = wyprowadzZPrzeszkody(stan, projekt, indeks);
    if (!wynik.ok) {
      naKoniecZdarzenie(wynik.blad);
      return;
    }
    sterowanie.ustawStan(wynik.wartosc);
    ustawKamere();
    invalidate();
  }, [projekt, indeks, sterowanie, invalidate]);

  useFrame((_, delta) => {
    let stan = sterowanie.stan;
    if (!stan) return;
    let zmiana = false;
    const [dx, dy] = sterowanie.pobierzObrot();
    if (dx !== 0 || dy !== 0) {
      stan = obrocWidok(stan, dx, dy, 1);
      zmiana = true;
    }
    const ruch = sterowanie.wejscie();
    const jestWejscie = czyJestWejscie(ruch);
    if (jestWejscie) {
      // Odstęp od poprzedniej klatki jest kosztem klatki tylko w ciągłym ruchu; pierwsza klatka
      // po przerwie (rysowanie na żądanie) mierzy bezczynność, nie rysowanie.
      if (bylaAktywnosc.current) for (const p of pomiary) p.dodaj(delta * 1000);
      // Pierwsza klatka po przerwie (rysowanie na żądanie) to jeden krok, nie zaległy czas.
      const dt = bylaAktywnosc.current ? delta : KROK_SYMULACJI;
      const wynik = akumulujCzas(bylaAktywnosc.current ? akumulator.current : 0, dt);
      akumulator.current = wynik.akumulator;
      for (let i = 0; i < wynik.kroki; i++) stan = krokPieszego(stan, ruch, indeks);
      zmiana = true;
    } else akumulator.current = 0;
    bylaAktywnosc.current = jestWejscie;
    sterowanie.ustawStan(stan);
    const k = kameraPieszego(stan, srodek, wysokoscTerenu);
    kamera.position.set(...k.pozycja);
    kamera.lookAt(...k.cel);
    // Bez wejścia scena stoi (frameloop="demand"); z wejściem — kolejna klatka.
    if (zmiana) invalidate();
  });

  return null;
}

/** Prośba o Pointer Lock; brak wsparcia albo odmowa — zostaje przeciąganie. */
function poprosOBlokade(el: HTMLElement): void {
  if (document.pointerLockElement === el) return;
  try {
    const wynik: unknown = el.requestPointerLock?.();
    if (wynik instanceof Promise) wynik.catch(() => undefined);
  } catch {
    // Przeglądarka odmówiła — rozglądanie przeciąganiem działa dalej.
  }
}

/**
 * Zdarzenia kontenera sceny w trybie spaceru: klawisze po `e.code` (wszystkie keydown kończą
 * na kontenerze — skróty edytora z `App` ich nie dostają), przeciąganie myszą, Pointer Lock
 * po kliknięciu, Esc, utrata fokusu. Gdy `aktywny` jest fałszywe, nie robi nic.
 */
export function useZdarzeniaSpaceru({
  aktywny,
  kontener,
  sterowanie,
  zakoncz,
  komunikat,
}: {
  aktywny: boolean;
  kontener: RefObject<HTMLDivElement | null>;
  sterowanie: SterowanieSpaceru;
  zakoncz: () => void;
  komunikat: (tresc: string) => void;
}) {
  const przeciaganie = useRef<{ id: number; x: number; y: number; droga: number } | null>(null);

  const zwolnijKlawisze = useCallback(() => sterowanie.zwolnijKlawisze(), [sterowanie]);

  // Fokus na kontenerze przy wejściu, sprzątanie przy wyjściu, blokada kursora.
  useEffect(() => {
    if (!aktywny) return;
    const el = kontener.current;
    el?.focus();
    const przyZmianieBlokady = () => {
      // Przechwycenie kursora przywraca podpowiedź klawiatury, zwolnienie — „Kliknij scenę…”.
      komunikat(document.pointerLockElement === el ? KOMUNIKAT_KLAWIATURA : KOMUNIKAT_ODBLOKOWANY);
    };
    const przyUkryciu = () => {
      if (document.visibilityState === 'hidden') zwolnijKlawisze();
    };
    document.addEventListener('pointerlockchange', przyZmianieBlokady);
    document.addEventListener('visibilitychange', przyUkryciu);
    return () => {
      document.removeEventListener('pointerlockchange', przyZmianieBlokady);
      document.removeEventListener('visibilitychange', przyUkryciu);
      if (document.pointerLockElement) document.exitPointerLock();
      przeciaganie.current = null;
      sterowanie.zeruj();
    };
  }, [aktywny, kontener, sterowanie, komunikat, zwolnijKlawisze]);

  const naKlawiszDol = (e: KeyboardEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (e.code === 'Escape') {
      // Przy aktywnym Pointer Lock Esc zwalnia kursor (obsługuje to przeglądarka).
      if (document.pointerLockElement) return;
      e.preventDefault();
      zakoncz();
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey || !KODY_KLAWISZY_SPACERU.has(e.code)) return;
    e.preventDefault();
    sterowanie.nacisnij(e.code);
  };
  const naKlawiszGora = (e: KeyboardEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (!KODY_KLAWISZY_SPACERU.has(e.code)) return;
    e.preventDefault();
    sterowanie.pusc(e.code);
  };
  const naWskaznikDol = (e: PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'touch' || e.button !== 0) return;
    if ((e.target as Element).closest('button')) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    przeciaganie.current = { id: e.pointerId, x: e.clientX, y: e.clientY, droga: 0 };
  };
  const naWskaznikRuch = (e: PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'touch') return;
    if (document.pointerLockElement === e.currentTarget) {
      sterowanie.obroc(e.movementX * CZULOSC_MYSZY, e.movementY * CZULOSC_MYSZY);
      return;
    }
    const p = przeciaganie.current;
    if (p?.id !== e.pointerId) return;
    const [dx, dy] = [e.clientX - p.x, e.clientY - p.y];
    p.x = e.clientX;
    p.y = e.clientY;
    p.droga += Math.abs(dx) + Math.abs(dy);
    sterowanie.obroc(dx * CZULOSC_MYSZY, dy * CZULOSC_MYSZY);
  };
  const naWskaznikGora = (e: PointerEvent<HTMLDivElement>) => {
    const p = przeciaganie.current;
    if (p?.id !== e.pointerId) return;
    przeciaganie.current = null;
    if (p.droga < PROG_KLIKNIECIA) poprosOBlokade(e.currentTarget);
  };
  const naAnulowanie = (e: PointerEvent<HTMLDivElement>) => {
    if (przeciaganie.current?.id === e.pointerId) przeciaganie.current = null;
  };

  if (!aktywny) return {};
  return {
    onKeyDown: naKlawiszDol,
    onKeyUp: naKlawiszGora,
    onBlur: zwolnijKlawisze,
    onPointerDown: naWskaznikDol,
    onPointerMove: naWskaznikRuch,
    onPointerUp: naWskaznikGora,
    onPointerCancel: naAnulowanie,
  };
}

/** Telefon: joystick w lewym dolnym rogu i prawa połowa sceny do rozglądania (osobny `pointerId`). */
export function NakladkaDotyku({ sterowanie }: { sterowanie: SterowanieSpaceru }) {
  const palec = useRef<{ id: number; x: number; y: number } | null>(null);
  const koniec = (e: PointerEvent<HTMLDivElement>) => {
    if (palec.current?.id === e.pointerId) palec.current = null;
  };
  return (
    <>
      <div
        data-testid="spacer-rozgladanie"
        aria-hidden="true"
        className="absolute inset-y-0 right-0 z-10 w-1/2 touch-none select-none"
        style={{ touchAction: 'none' }}
        onPointerDown={(e) => {
          if (palec.current) return;
          palec.current = { id: e.pointerId, x: e.clientX, y: e.clientY };
          e.currentTarget.setPointerCapture?.(e.pointerId);
          e.preventDefault();
        }}
        onPointerMove={(e) => {
          const p = palec.current;
          if (p?.id !== e.pointerId) return;
          sterowanie.obroc((e.clientX - p.x) * CZULOSC_DOTYKU, (e.clientY - p.y) * CZULOSC_DOTYKU);
          p.x = e.clientX;
          p.y = e.clientY;
        }}
        onPointerUp={koniec}
        onPointerCancel={koniec}
        onLostPointerCapture={koniec}
      />
      <JoystickWirtualny naZmiane={(wbok, naprzod) => sterowanie.ustawJoystick(wbok, naprzod)} />
    </>
  );
}
