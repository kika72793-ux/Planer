import {
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  type ComponentRef,
} from 'react';
import { OrbitControls } from '@react-three/drei';
import { useFrame, useThree } from '@react-three/fiber';
import { TOUCH, Vector3, type PerspectiveCamera } from 'three';
import {
  czyOgonTlumienia,
  kameraPoczatkowa,
  MAKS_KAT_BIEGUNOWY,
  MIN_ODLEGLOSC,
  wspolczynnikTlumienia,
} from './kamera';
import {
  CZAS_PRZELOTU_KADRU_S,
  czyPrzelotKadru,
  pozycjaPrzelotu,
  stanPrzelotuKadru,
} from './przelotKadru';
import type { ObwiedniaM } from './uklad';
import type { Punkt } from '@/geometria/odcinki';
import { mmNaScene } from './uklad';
import { ponadTerenM, type TerenNmt } from './terenNmt';
import { zastosujAkcje, type AkcjaOrbity } from './sterowanieOrbity';

/** Zapamiętana poza orbity na czas spaceru (ADR-024): kamera, cel i granice odległości. */
export interface PozaOrbity {
  pozycja: [number, number, number];
  cel: [number, number, number];
  minOdleglosc: number;
  maxOdleglosc: number;
}

/**
 * Kadr zamówiony z zewnątrz (E23-02b, np. „Obejrzyj w 3D” z asystenta): ustawiany raz na `klucz`.
 * `ustawienie` dostaje pionowy kąt widzenia (stopnie) i proporcję ekranu (E23-21: dom ma się zmieścić
 * także na wąskim telefonie) i zwraca pozę albo `null` (brak kadru — zostaje dopasowanie).
 */
export interface KadrNaZadanie {
  klucz: number;
  ustawienie: (fovStopnie: number, proporcja: number) => PozaOrbity | null;
}

/** Uchwyt dla `Scena3D`: zapamiętanie pozy orbity tuż przed wejściem w spacer. */
export interface UchwytKamery {
  zapamietaj: () => void;
  /** Akcja z klawiatury albo przycisku (E23-04b); `false` w spacerze (brak orbity). `dopasuj` obsługuje `Scena3D`. */
  ruch: (akcja: AkcjaOrbity) => boolean;
}

/**
 * Kamera orbitalna (ADR-021). Dopasowanie do działki przy montowaniu, po zmianie
 * `kluczDopasowania` (np. wczytanie pliku) i na żądanie (`dopasowania` rośnie po „Dopasuj
 * widok”). Gdy zmienia się środek sceny (edycja granicy), kamera przesuwa się razem z nim,
 * więc widok się nie przesuwa względem działki.
 *
 * W trybie `spacer` OrbitControls jest odmontowany (nie `enabled=false` — drei wywołuje
 * `update()` w pętli), a kamerą steruje `PetlaSpaceru`. Po powrocie do `orbita` odtwarzana
 * jest poza zapamiętana przez `rejestruj`ed `zapamietaj()` (nie dopasowanie).
 */
export function Kamera({
  obwiednia,
  srodek,
  dopasowania,
  kluczDopasowania,
  tryb,
  rejestruj,
  teren = null,
  kadr = null,
  poziom = 0,
}: {
  obwiednia: ObwiedniaM;
  srodek: Punkt;
  dopasowania: number;
  kluczDopasowania: number;
  tryb: 'orbita' | 'spacer';
  /** Rejestruje uchwyt kamery w `Scena3D` (`null` przy odmontowaniu). */
  rejestruj: (uchwyt: UchwytKamery | null) => void;
  /** Teren z NMT (E11-03b): kamera orbity nie schodzi pod teren (zapas `ZAPAS_KAMERY_M`); null — bez ograniczenia. */
  teren?: TerenNmt | null;
  /** Kadr na żądanie: zmiana `klucz` ustawia kamerę (poza spacerem, po dopasowaniu); ten sam klucz — nic. */
  kadr?: KadrNaZadanie | null;
  /** Poziom jakości (0 = Ultra … 3 = Niska): przelot do kadru tylko od „Średnia” wzwyż (E23-16). */
  poziom?: number;
}) {
  const sterowanie = useRef<ComponentRef<typeof OrbitControls>>(null);
  // Kamerę bierzemy ze sklepu R3F dopiero w efektach — to obiekt Three.js, który wolno zmieniać.
  const pobierz = useThree((s) => s.get);
  const rozmiar = useThree((s) => s.size);
  const invalidate = useThree((s) => s.invalidate);
  const proporcja = rozmiar.width > 0 && rozmiar.height > 0 ? rozmiar.width / rozmiar.height : 1;

  // Przelot do kadru (E23-16): czas startu (ms), kadr końcowy; `null` — brak przelotu.
  const przelot = useRef<{
    start: number;
    pozycja: [number, number, number];
    cel: [number, number, number];
  } | null>(null);
  const zakonczPrzelot = useCallback(() => {
    if (!przelot.current) return;
    przelot.current = null;
    stanPrzelotuKadru.zakonczone += 1;
  }, []);
  const poprzedni = useRef(srodek);
  const poza = useRef<PozaOrbity | null>(null);
  const ustaw = useEffectEvent(() => {
    poprzedni.current = srodek;
    const kamera = pobierz().camera as PerspectiveCamera;
    const u = kameraPoczatkowa(obwiednia, kamera.fov, proporcja);
    zakonczPrzelot();
    if (poza.current) {
      // W spacerze kamerą steruje pieszy: nowe dopasowanie czeka na powrót do orbity.
      poza.current = {
        pozycja: u.pozycja,
        cel: u.cel,
        minOdleglosc: u.minOdleglosc,
        maxOdleglosc: u.maxOdleglosc,
      };
      return;
    }
    kamera.position.set(...u.pozycja);
    kamera.far = Math.max(1000, 2 * u.maxOdleglosc + 500);
    kamera.updateProjectionMatrix();
    const s = sterowanie.current;
    if (s) {
      s.target.set(...u.cel);
      s.minDistance = u.minOdleglosc;
      s.maxDistance = u.maxOdleglosc;
      s.update();
    } else kamera.lookAt(...u.cel);
    invalidate();
  });

  const ostatniKlucz = useRef(kluczDopasowania);
  const czyLeci = useEffectEvent(() =>
    czyPrzelotKadru(
      poziom,
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false,
    ),
  );

  useLayoutEffect(() => {
    rejestruj({
      ruch: (akcja) => {
        const s = sterowanie.current;
        if (!s) return false;
        const k = pobierz().camera;
        const nowa = zastosujAkcje(
          {
            pozycja: [k.position.x, k.position.y, k.position.z],
            cel: [s.target.x, s.target.y, s.target.z],
          },
          akcja,
          { min: s.minDistance, max: s.maxDistance },
        );
        k.position.set(...nowa.pozycja);
        s.target.set(...nowa.cel);
        s.update();
        invalidate();
        return true;
      },
      zapamietaj: () => {
        const s = sterowanie.current;
        if (!s) return;
        const k = pobierz().camera;
        poza.current = {
          pozycja: [k.position.x, k.position.y, k.position.z],
          cel: [s.target.x, s.target.y, s.target.z],
          minOdleglosc: s.minDistance,
          maxOdleglosc: s.maxDistance,
        };
      },
    });
    return () => rejestruj(null);
  }, [rejestruj, pobierz, invalidate]);

  // Powrót ze spaceru: poza sprzed wejścia (OrbitControls właśnie się zamontował).
  useLayoutEffect(() => {
    const zapamietana = poza.current;
    const s = sterowanie.current;
    if (tryb !== 'orbita' || !zapamietana || !s) return;
    poza.current = null;
    pobierz().camera.position.set(...zapamietana.pozycja);
    s.target.set(...zapamietana.cel);
    s.minDistance = zapamietana.minOdleglosc;
    s.maxDistance = zapamietana.maxOdleglosc;
    s.update();
    invalidate();
  }, [tryb, pobierz, invalidate]);

  // Pierwsze dopasowanie, „Dopasuj widok”, nowy plik.
  useLayoutEffect(() => {
    ustaw();
  }, [dopasowania, kluczDopasowania]);

  // Kadr na żądanie (po pierwszym dopasowaniu, więc także przy świeżo zamontowanej scenie).
  const ostatniKadr = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (!kadr || ostatniKadr.current === kadr.klucz) return;
    const s = sterowanie.current;
    if (tryb !== 'orbita' || !s) return;
    ostatniKadr.current = kadr.klucz;
    const k = pobierz().camera as PerspectiveCamera;
    const u = kadr.ustawienie(k.fov, proporcja);
    if (!u) return;
    zakonczPrzelot();
    if (czyLeci()) {
      przelot.current = { start: performance.now(), pozycja: u.pozycja, cel: u.cel };
      stanPrzelotuKadru.rozpoczete += 1;
      k.position.set(...pozycjaPrzelotu(u.pozycja, u.cel, 0));
    } else k.position.set(...u.pozycja);
    s.target.set(...u.cel);
    s.minDistance = u.minOdleglosc;
    s.maxDistance = u.maxOdleglosc;
    s.update();
    invalidate();
  }, [kadr, tryb, proporcja, pobierz, invalidate, zakonczPrzelot]);

  // Przelot: pozycja z czasu zegara (nie z liczby klatek — na wolnym telefonie trwa tyle samo); każdy krok
  // żąda kolejnej klatki, bo scena rysuje na żądanie. Dotyk/mysz użytkownika przerywa przelot w miejscu.
  useFrame(() => {
    const p = przelot.current;
    const s = sterowanie.current;
    if (!p) return;
    if (!s || tryb !== 'orbita') {
      zakonczPrzelot();
      return;
    }
    const postep = (performance.now() - p.start) / (CZAS_PRZELOTU_KADRU_S * 1000);
    pobierz().camera.position.set(...pozycjaPrzelotu(p.pozycja, p.cel, postep));
    if (postep >= 1) zakonczPrzelot();
    else invalidate();
  }, -3);
  useEffect(() => {
    const s = sterowanie.current;
    if (!s) return;
    s.addEventListener('start', zakonczPrzelot);
    return () => {
      s.removeEventListener('start', zakonczPrzelot);
    };
  }, [tryb, zakonczPrzelot]);

  // Przesunięcie środka sceny: kamera i cel jadą razem z działką (przed malowaniem, bez
  // przeskoku). Pomijane, gdy to samo odświeżenie dopasowuje kamerę do nowej działki.
  useLayoutEffect(() => {
    const kluczZmieniony = ostatniKlucz.current !== kluczDopasowania;
    ostatniKlucz.current = kluczDopasowania;
    const kamera = pobierz().camera;
    const dx = mmNaScene(poprzedni.current[0] - srodek[0]);
    const dz = -mmNaScene(poprzedni.current[1] - srodek[1]);
    poprzedni.current = srodek;
    if (kluczZmieniony || (dx === 0 && dz === 0)) return;
    const zapamietana = poza.current;
    if (zapamietana) {
      // Spacer: przesuwamy zapamiętaną pozę, kamerę prowadzi pieszy.
      zapamietana.pozycja[0] += dx;
      zapamietana.pozycja[2] += dz;
      zapamietana.cel[0] += dx;
      zapamietana.cel[2] += dz;
      return;
    }
    kamera.position.x += dx;
    kamera.position.z += dz;
    const s = sterowanie.current;
    if (s) {
      s.target.x += dx;
      s.target.z += dz;
      s.update();
    }
    invalidate();
  }, [srodek, kluczDopasowania, pobierz, invalidate]);

  // Ogon tłumienia (E23-04c): po puszczeniu palca/myszy orbita gasi ruch w stałym ułamku klatki; przy wolnym
  // rysowaniu trwałoby to dziesiątki sekund (ciągłe klatki blokują główny wątek). Gdy ruch w klatce jest
  // już tylko ogonem, domykamy go jednym `update()` bez tłumienia (reszta ≈ 0,2 % odległości od celu).
  const trzymany = useRef(false);
  const poprzedniaPozycja = useRef<Vector3 | null>(null);
  useEffect(() => {
    const s = sterowanie.current;
    if (tryb !== 'orbita' || !s) return;
    const start = () => {
      trzymany.current = true;
    };
    const koniec = () => {
      trzymany.current = false;
    };
    s.addEventListener('start', start);
    s.addEventListener('end', koniec);
    return () => {
      s.removeEventListener('start', start);
      s.removeEventListener('end', koniec);
      trzymany.current = false;
      poprzedniaPozycja.current = null;
    };
  }, [tryb]);
  // Tłumienie w czasie, nie w klatkach (priorytet −2: przed `update()` orbity, który ma −1).
  useFrame((_, dt) => {
    const s = sterowanie.current;
    if (s && tryb === 'orbita') s.dampingFactor = wspolczynnikTlumienia(dt);
  }, -2);
  useFrame(() => {
    const s = sterowanie.current;
    if (!s || tryb !== 'orbita') return;
    const k = pobierz().camera;
    const przed = poprzedniaPozycja.current;
    if (przed && !trzymany.current && s.enableDamping) {
      if (czyOgonTlumienia(k.position.distanceTo(przed), k.position.distanceTo(s.target))) {
        s.enableDamping = false;
        s.update();
        s.enableDamping = true;
      }
    }
    poprzedniaPozycja.current = (poprzedniaPozycja.current ?? new Vector3()).copy(k.position);
  });

  // Przed rysowaniem klatki: kamera orbity nad terenem (rysowanie na żądanie — liczymy w klatce, która i tak powstaje).
  useFrame(() => {
    if (!teren || tryb !== 'orbita') return;
    const k = pobierz().camera;
    const y = ponadTerenM(teren, srodek, k.position.x, k.position.y, k.position.z);
    if (y > k.position.y) k.position.y = y;
  });

  if (tryb === 'spacer') return null;
  return (
    <OrbitControls
      ref={sterowanie}
      makeDefault
      enableDamping
      // E20-01d: jeden palec obraca, dwa palce — szczypanie przybliża, przesuw przesuwa cel.
      touches={{ ONE: TOUCH.ROTATE, TWO: TOUCH.DOLLY_PAN }}
      maxPolarAngle={MAKS_KAT_BIEGUNOWY}
      minDistance={MIN_ODLEGLOSC}
    />
  );
}
