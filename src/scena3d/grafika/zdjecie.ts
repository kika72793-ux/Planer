import { Vector2, type PerspectiveCamera, type Vector3 } from 'three';
import type { Scene, WebGPURenderer } from 'three/webgpu';
import { bezOdbic, type EfektyPoziomu } from '@/scena3d/jakosc';
import { kadrZdjecia, parametryGlebi, type InfoZdjecia } from '@/scena3d/prezentacja';
import type { DodatkiLancucha, Lancuch } from './lancuch';

/**
 * Zdjęcie PNG widoku 3D (E9-05, część 1 i 3). Osobny kawałek JS, doczytywany dopiero po wybraniu
 * rozdzielczości w menu „Zdjęcie” — ani JS startowy, ani sam start sceny go nie zawierają.
 *
 * Jak powstaje obraz: renderer (ten sam, więc shadery, tekstury i mapy cieni są wspólne) na czas jednego
 * synchronicznego fragmentu dostaje rozmiar zdjęcia (`setPixelRatio(1)` + `setSize`), rysuje scenę kamerą
 * o proporcjach zdjęcia (kopia kamery sceny, pole widzenia z `kadrZdjecia` — kadr dopasowany, nie
 * rozciągnięty), kopiuje płótno do płótna 2D i od razu wraca do poprzedniego rozmiaru. Wszystko w jednym
 * zadaniu przeglądarki, więc zmiana rozmiaru nie jest widoczna (a nakładka „Przygotowuję zdjęcie…” zasłania
 * scenę), a zdjęcie nie zawiera elementów interfejsu. Cele renderowania łańcucha efektów powstają razem z
 * łańcuchem i są zwalniane po zdjęciu (`Lancuch.dispose`).
 *
 * Efekty: nieograniczone urządzenie — łańcuch Ultra (AO, bloom, SMAA, SSR, SSGI) zbudowany osobno na to
 * zdjęcie; ograniczone (telefon, renderowanie programowe) — poziom bieżący, czyli rysowanie wprost.
 * Gdy łańcuch się nie uda (np. za mało pamięci), kolejne próby: bez SSR i SSGI, potem wprost.
 */

/** Po tym czasie (ms) zdjęcie powstaje mimo niedoczytanych tekstur SMAA. */
const LIMIT_TEKSTUR_MS = 8_000;

export interface WejscieZdjecia {
  gl: WebGPURenderer;
  scena: Scene;
  /** Kamera sceny (R3F): nie jest zmieniana — zdjęcie używa jej kopii. */
  kamera: PerspectiveCamera;
  /** Cel kamery (orbity): na nim leży ostrość głębi ostrości. */
  cel: Vector3;
  szerokosc: number;
  wysokosc: number;
  /** Efekty zdjęcia z `efektyZdjecia`; `null` — rysowanie wprost (MSAA). */
  efekty: EfektyPoziomu | null;
  /** Rozmycie tła (głębia ostrości); ignorowane, gdy `efekty` jest `null`. */
  glebia: boolean;
}

export interface WynikZdjecia extends InfoZdjecia {
  blob: Blob;
}

/** Kopia kamery o proporcjach zdjęcia; pole widzenia dobrane tak, by cały kadr z ekranu mieścił się w zdjęciu. */
function kameraZdjecia(kamera: PerspectiveCamera, szer: number, wys: number): PerspectiveCamera {
  const k = kamera.clone();
  k.aspect = szer / wys;
  k.fov = kadrZdjecia(kamera.fov, kamera.aspect, szer / wys);
  k.updateProjectionMatrix();
  k.updateMatrixWorld(true);
  return k;
}

/** Łańcuch efektów dla zdjęcia (Ultra albo sama głębia + SMAA); moduły ładowane dynamicznie. */
async function zbudujLancuchZdjecia(
  w: WejscieZdjecia,
  efekty: EfektyPoziomu,
  glebia: boolean,
  kamera: PerspectiveCamera,
): Promise<Lancuch> {
  const lancuch = await import('./lancuch');
  const odbicia = efekty.ssr || efekty.ssgi ? await lancuch.wczytajOdbicia() : null;
  const dodatki: DodatkiLancucha = {};
  if (glebia) {
    const modul = await import('./glebia');
    dodatki.glebia = {
      modul,
      parametry: parametryGlebi(kamera.position.distanceTo(w.cel), w.wysokosc),
    };
  }
  // SMAA wczytuje tekstury asynchronicznie (`Image.onload`): bez nich obraz wyszedłby bez antyaliasingu.
  let gotowe: () => void = () => undefined;
  const tekstury = new Promise<void>((r) => (gotowe = r));
  const zbudowany = lancuch.zbudujLancuch(
    w.gl,
    w.scena,
    kamera,
    efekty,
    odbicia,
    () => gotowe(),
    dodatki,
  );
  if (efekty.aa !== 'smaa') gotowe();
  let limit = 0;
  await Promise.race([
    tekstury,
    new Promise<void>((r) => (limit = window.setTimeout(r, LIMIT_TEKSTUR_MS))),
  ]);
  window.clearTimeout(limit);
  return zbudowany;
}

/**
 * Kolejna „klatka” węzłów renderera. Węzły aktualizowane co klatkę (`NodeUpdateType.FRAME`, m.in. głębia
 * ostrości, która rozmiar buforów bierze z wejścia narysowanego w poprzedniej klatce) odświeżają się raz na
 * `nodeFrame.frameId`, a ten rośnie tylko w pętli animacji renderera (`requestAnimationFrame`) — dwa
 * `render()` w jednym zadaniu to dla nich jedna klatka. `nodeFrame` jest polem prywatnym three (wersja
 * zablokowana w `package.json`); `false` — nie ma jak przesunąć klatki (zdjęcie z głębią ostrości się nie uda).
 */
function nastepnaKlatkaWezlow(gl: WebGPURenderer): boolean {
  const ramka = (gl as unknown as { _nodes?: { nodeFrame?: { update?: () => void } } })._nodes
    ?.nodeFrame;
  if (typeof ramka?.update !== 'function') return false;
  ramka.update();
  return true;
}

/**
 * Rysuje scenę w rozmiarze zdjęcia i kopiuje obraz do płótna 2D, po czym przywraca rozmiar renderera.
 * Synchroniczne w całości: płótno WebGL / WebGPU ma zawartość tylko do końca zadania, w którym je narysowano.
 */
function narysujDoPlotna(
  w: WejscieZdjecia,
  kamera: PerspectiveCamera,
  lancuch: Lancuch | null,
  przebiegi: number,
): HTMLCanvasElement {
  const wynik = document.createElement('canvas');
  wynik.width = w.szerokosc;
  wynik.height = w.wysokosc;
  const ctx = wynik.getContext('2d');
  if (!ctx) throw new Error('Brak kontekstu 2D do zapisu zdjęcia');
  const rozmiar = w.gl.getSize(new Vector2());
  const dpr = w.gl.getPixelRatio();
  try {
    w.gl.setPixelRatio(1);
    w.gl.setSize(w.szerokosc, w.wysokosc, false);
    if (lancuch) {
      // Głębia ostrości (`przebiegi` = 2) czyta rozmiar wejścia z poprzedniej klatki: dopiero drugi przebieg,
      // w nowej klatce węzłów, ma bufory w rozmiarze zdjęcia (pierwszy daje jednolity kolor). Pozostałe efekty
      // wystarcza narysować raz.
      for (let i = 0; i < przebiegi; i++) {
        if (i > 0 && !nastepnaKlatkaWezlow(w.gl))
          throw new Error('Brak odświeżania węzłów renderera');
        lancuch.render();
      }
    } else w.gl.render(w.scena, kamera);
    // Płótno sceny jest z kanałem alfa: biel pod spodem, gdyby coś nie pokryło całego kadru.
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w.szerokosc, w.wysokosc);
    ctx.drawImage(w.gl.domElement, 0, 0);
  } finally {
    // Poprzedni rozmiar renderera (R3F ustawia go sam przy zmianie rozmiaru kontenera).
    w.gl.setRenderTarget(null);
    w.gl.setPixelRatio(dpr);
    w.gl.setSize(rozmiar.x, rozmiar.y, false);
  }
  return wynik;
}

function wPng(plotno: HTMLCanvasElement): Promise<Blob> {
  return new Promise((ok, blad) => {
    plotno.toBlob(
      (b) => (b ? ok(b) : blad(new Error('Nie udało się zapisać obrazu PNG'))),
      'image/png',
    );
  });
}

/** Wykonuje zdjęcie; błąd (po wszystkich próbach, od łańcucha po rysowanie wprost) trafia do wywołującego. */
export async function wykonajZdjecie(w: WejscieZdjecia): Promise<WynikZdjecia> {
  const proby: { efekty: EfektyPoziomu | null; glebia: boolean }[] = [];
  if (w.efekty) {
    proby.push({ efekty: w.efekty, glebia: w.glebia });
    const bez = bezOdbic(w.efekty);
    if ((w.efekty.ssr || w.efekty.ssgi) && bez.lancuch) {
      proby.push({ efekty: bez, glebia: w.glebia });
    }
  }
  proby.push({ efekty: null, glebia: false });

  let ostatniBlad: unknown = null;
  for (const proba of proby) {
    let lancuch: Lancuch | null = null;
    try {
      const kamera = kameraZdjecia(w.kamera, w.szerokosc, w.wysokosc);
      if (proba.efekty) lancuch = await zbudujLancuchZdjecia(w, proba.efekty, proba.glebia, kamera);
      const plotno = narysujDoPlotna(w, kamera, lancuch, proba.glebia ? 2 : 1);
      const blob = await wPng(plotno);
      plotno.width = 0;
      plotno.height = 0;
      return {
        blob,
        szerokosc: w.szerokosc,
        wysokosc: w.wysokosc,
        bajty: blob.size,
        lancuch: proba.efekty !== null,
        glebia: proba.efekty !== null && proba.glebia,
      };
    } catch (blad) {
      ostatniBlad = blad;
      if (proba.efekty)
        console.warn('Zdjęcie z efektami nie powiodło się — próbuję prościej', blad);
    } finally {
      // Cele renderowania i materiały łańcucha (bufory pełnego rozmiaru zdjęcia) — zawsze zwolnione.
      lancuch?.dispose();
    }
  }
  throw ostatniBlad instanceof Error ? ostatniBlad : new Error('Nie udało się zrobić zdjęcia');
}

/** Pobranie pliku przez `<a download>` (Firefox wymaga elementu w dokumencie). */
export function pobierzPlik(blob: Blob, nazwa: string): void {
  const adres = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = adres;
  a.download = nazwa;
  a.style.display = 'none';
  document.body.append(a);
  a.click();
  a.remove();
  // Pobieranie startuje synchronicznie z kliknięcia; adres zwalniamy z zapasem.
  setTimeout(() => URL.revokeObjectURL(adres), 30_000);
}
