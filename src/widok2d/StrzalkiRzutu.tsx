import { useEffect, useRef, useState } from 'react';
import type { Wielokat } from '@/geometria/wielokat';
import type { Obiekt, Operacja } from '@/projekt/schemat';
import { formatujMDokladnie } from '@/wspolne/jednostki';
import { obiektPrzesuniety, operacjaPrzesuniecia, punktyObiektu } from './przeciaganie';
import { wymiaryOdObiektu } from './wymiaryObiektu';

/** Pauza (ms), po której zebrane naciśnięcia strzałek stają się jedną operacją. */
const PAUZA_MS = 700;
type Dwa = [number, number];
const KIERUNKI: Record<string, Dwa> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, 1],
  ArrowDown: [0, -1],
};
/** Same modyfikatory: ich naciśnięcie nie kończy serii strzałek (Shift+strzałka, Alt+strzałka). */
const MODYFIKATORY = new Set(['Shift', 'Alt', 'Control', 'Meta', 'AltGraph', 'CapsLock', 'OS']);

/**
 * Czy naciśnięcie klawisza kończy zbieranie strzałek, czyli zaległe przesunięcie trzeba
 * zatwierdzić **przed** jego obsługą (Ctrl/Cmd+Z, Ctrl/Cmd+Y, Delete, Ctrl+D itd.). Strzałki
 * i same modyfikatory serii nie kończą.
 */
export function czyKlawiszKonczySerie(klawisz: string): boolean {
  return !Object.hasOwn(KIERUNKI, klawisz) && !MODYFIKATORY.has(klawisz);
}

/** Komunikat dla czytnika ekranu: o ile i w którą stronę oraz odległość od najbliższej granicy. */
function komunikat(o: Obiekt, obiekty: readonly Obiekt[], granica: Wielokat, [dx, dy]: Dwa) {
  const czesci = [
    dx && `${Math.abs(dx)} mm w ${dx > 0 ? 'prawo' : 'lewo'}`,
    dy && `${Math.abs(dy)} mm w ${dy > 0 ? 'górę' : 'dół'}`,
  ].filter(Boolean);
  const dl = wymiaryOdObiektu(obiektPrzesuniety(o, [dx, dy]), granica, obiekty).doGranic.map(
    (w) => w.dlugosc,
  );
  const blisko = dl.length ? formatujMDokladnie(Math.round(Math.min(...dl))) : null;
  return (
    (czesci.length ? `Przesunięto o ${czesci.join(', ')}` : 'Bez przesunięcia') +
    (blisko ? `; do granicy ${blisko}` : '')
  );
}

/**
 * Klawiatura na zaznaczonym obiekcie rzutu (E23-09b), doczytywana po zaznaczeniu (poza startem):
 * strzałki przesuwają obiekt o 10 mm (Shift 100 mm, Alt 1 mm); kilka naciśnięć pod rząd (także
 * przytrzymanie) to **jedna** operacja `move` po pauzie, po zmianie zaznaczenia, wyjściu
 * z rzutu albo naciśnięciu innego klawisza (np. Ctrl+Z — najpierw zatwierdzenie, potem cofnięcie);
 * podgląd na żywo, komunikat `aria-live` z odległością od granicy. Klawisz menu
 * i Shift+F10 otwierają menu obiektu. Gdy ktoś rysuje, przeciąga albo ma otwarte menu —
 * strzałki zostają widokowi (przesuwanie mapy).
 */
export default function StrzalkiRzutu(p: {
  obiekt: Obiekt;
  obiekty: readonly Obiekt[];
  granica: Wielokat;
  aktywna: boolean;
  naOperacje: (op: Operacja) => void;
  naPodglad: (o: Obiekt | null) => void;
  /** Menu obiektu w punkcie świata (mm). */
  naMenu: (swiat: Dwa) => void;
}) {
  const [suma, ustawSume] = useState<Dwa>([0, 0]);
  const status = useRef<HTMLDivElement>(null);
  const wlasc = useRef(p);
  useEffect(() => {
    wlasc.current = p;
  });

  useEffect(() => {
    const el = status.current?.parentElement;
    if (!el) return;
    let d: Dwa = [0, 0];
    let zegar = 0;
    const ustaw = (nowa: Dwa) => {
      d = nowa;
      ustawSume(nowa);
      const { obiekt, naPodglad } = wlasc.current;
      naPodglad(nowa[0] || nowa[1] ? obiektPrzesuniety(obiekt, nowa) : null);
    };
    const zatwierdz = () => {
      clearTimeout(zegar);
      if (!(d[0] || d[1])) return;
      const { obiekt, obiekty, naOperacje, naPodglad } = wlasc.current;
      const op = operacjaPrzesuniecia(obiekt, d);
      d = [0, 0];
      ustawSume(d);
      naPodglad(null);
      // Obiekt usunięty w międzyczasie — nic do przesunięcia.
      if (obiekty.some((o) => o.id === obiekt.id)) naOperacje(op);
    };
    const naKlawisz = (e: KeyboardEvent) => {
      const { aktywna, obiekt, naMenu } = wlasc.current;
      if (!aktywna || e.ctrlKey || e.metaKey) return;
      const k = KIERUNKI[e.key];
      if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) {
        const pk = punktyObiektu(obiekt);
        naMenu([
          pk.reduce((s, q) => s + q[0], 0) / pk.length,
          pk.reduce((s, q) => s + q[1], 0) / pk.length,
        ]);
      } else if (k) {
        const krok = e.altKey ? 1 : e.shiftKey ? 100 : 10;
        ustaw([d[0] + k[0] * krok, d[1] + k[1] * krok]);
        clearTimeout(zegar);
        zegar = window.setTimeout(zatwierdz, PAUZA_MS);
      } else return;
      // Zdarzenie obsłużone tu — widok (przesuwanie mapy) go nie dostaje.
      e.preventDefault();
      e.stopPropagation();
    };
    /**
     * Faza przechwytywania na oknie: przed każdym skrótem (cofnij/ponów, usuń, kopiuj…) zaległe
     * przesunięcie staje się operacją w historii, więc Ctrl+Z cofa właśnie je — a nie poprzednią
     * operację, a odłożone `move` nie wykonuje się już po cofnięciu.
     */
    const przedKlawiszem = (e: KeyboardEvent) => {
      if (czyKlawiszKonczySerie(e.key)) zatwierdz();
    };
    el.addEventListener('keydown', naKlawisz);
    el.addEventListener('focusout', zatwierdz);
    window.addEventListener('keydown', przedKlawiszem, true);
    return () => {
      el.removeEventListener('keydown', naKlawisz);
      el.removeEventListener('focusout', zatwierdz);
      window.removeEventListener('keydown', przedKlawiszem, true);
      zatwierdz();
    };
  }, []);

  return (
    <div
      ref={status}
      // Bez `role="status"`: strona ma jeden komunikat `status` w `main` (autozapis, otwarcie pliku).
      aria-live="polite"
      className="sr-only"
      data-testid="komunikat-strzalek"
    >
      {(suma[0] || suma[1]) && komunikat(p.obiekt, p.obiekty, p.granica, suma)}
    </div>
  );
}
