import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import type { Kamera, Rozmiar } from './kamera';

/**
 * Stan kamery rzutu z „żywą” kamerą na czas gestu. W trakcie przesuwu i szczypania kamera żyje
 * poza stanem Reacta, a warstwa SVG jest przesuwana i skalowana transformacją CSS (bez
 * przeliczania i przerysowania setek elementów na każde zdarzenie). Pełne przerysowanie
 * następuje raz, po zakończeniu gestu (`zatwierdzKamere`). Gesty nie zmieniają projektu.
 */
export function useKameraZywa(rozmiar: Rozmiar | null) {
  const [kamera, ustawKamereStan] = useState<Kamera | null>(null);
  const zywa = useRef<Kamera | null>(null);
  const svgRzutu = useRef<SVGSVGElement>(null);

  const czyscTransformacje = () => {
    if (svgRzutu.current) svgRzutu.current.style.transform = '';
  };

  /** Zwykła zmiana kamery (przyciski, klawisze, dopasowanie): najpierw domyka gest w toku. */
  const ustawKamere = useCallback((f: Kamera | null | ((k: Kamera | null) => Kamera | null)) => {
    const z = zywa.current;
    zywa.current = null;
    if (z) {
      // Wartość równa stanowi nie wywoła renderu, więc transformację zdejmujemy sami.
      czyscTransformacje();
      ustawKamereStan(z);
    }
    ustawKamereStan(f);
  }, []);

  const zatwierdzKamere = () => {
    const z = zywa.current;
    if (!z) return;
    zywa.current = null;
    czyscTransformacje();
    ustawKamereStan(z);
  };

  useLayoutEffect(czyscTransformacje, [kamera]);

  const ruchKamery = (zmien: (k: Kamera) => Kamera) => {
    const baza = kamera;
    const k = zywa.current ?? baza;
    if (!k || !baza || !rozmiar) return;
    const n = zmien(k);
    zywa.current = n;
    const r = n.skala / baza.skala;
    const tx = (rozmiar.szerokosc / 2) * (1 - r) + (baza.srodek[0] - n.srodek[0]) * n.skala;
    const ty = (rozmiar.wysokosc / 2) * (1 - r) + (n.srodek[1] - baza.srodek[1]) * n.skala;
    const el = svgRzutu.current;
    if (el) {
      el.style.transformOrigin = '0 0';
      el.style.transform = `matrix(${r},0,0,${r},${tx},${ty})`;
    }
  };

  return { kamera, ustawKamere, ruchKamery, zatwierdzKamere, svgRzutu };
}
