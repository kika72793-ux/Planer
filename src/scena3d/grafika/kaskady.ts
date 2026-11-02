import { Object3D, type DirectionalLight, type DirectionalLightShadow } from 'three';
import { ShadowBaseNode } from 'three/webgpu';
import {
  Fn,
  If,
  float,
  lightShadowMatrix,
  min,
  mix,
  shadow,
  shadowPositionWorld,
  smoothstep,
  uniform,
  vec4,
} from 'three/tsl';
import {
  czyKaskadaAktywna,
  czyPrzesunacOkno,
  polowyKaskad,
  srodekKaskady,
  type Wektor3,
} from '@/scena3d/kaskady';

/** Pas przy krawędzi okna (część jego boku), w którym cień bliski płynnie przechodzi w szerszy. */
const PRZEJSCIE = 0.12;
/** Liczba okien bliskich w węźle (kaskady: daleka + pośrednia + bliska). */
const OKNA = 2;

/** Placeholder światła jednego okna: tylko pozycja, cel i cień (jak `LwLight` w `CSMShadowNode`). */
class LekkieSwiatlo extends Object3D {
  readonly target = new Object3D();
  override castShadow = true;

  constructor(readonly shadow: DirectionalLightShadow) {
    super();
  }
}

/** Wejście przeliczenia okien w jednej klatce (patrz `WezelKaskad.aktualizuj`). */
export interface WejscieKaskad {
  /** Ognisko widoku na terenie: pieszy (spacer) albo cel orbity. */
  ognisko: Wektor3;
  /** Odległość oka od ogniska, m (spacer: 0). */
  odleglosc: number;
  /** Łączna liczba kaskad z tabeli poziomów (2–3; 1 oznacza same okno dalekie). */
  kaskady: number;
  /** Promień filtru PCF (teksele). */
  promienPcf: number;
  /** Przelicz okna niezależnie od ruchu ogniska (zmiana słońca, projektu, poziomu). */
  wymus: boolean;
}

/**
 * Cienie kaskadowe z oknami wokół kamery (E9-03c). Kaskada daleka to zwykły cień światła
 * (`light.shadow`: statyczna mapa całej działki, odświeżana jak dotąd), dwie bliskie to osobne
 * mapy ortograficzne o tym samym boku w px, ale kilka razy węższe — więc ostrzejsze. Przeliczenie
 * bliskiej mapy zamawia `aktualizuj`, gdy ognisko odsunie się od środka okna (a nie co klatkę),
 * dlatego rysowanie na żądanie nie ma pętli klatek. Wynik: daleki cień zmieszany z bliskimi wg
 * współrzędnych w oknie (płynne przejście na brzegu); okna wyłączone mają wagę 0 i nie są liczone.
 *
 * W odróżnieniu od `CSMShadowNode` okna nie są dopasowane do ostrosłupa widzenia — przy zwartej
 * działce taki ostrosłup w orbicie daje teksel kilka razy większy niż mapa całej działki.
 */
export class WezelKaskad extends ShadowBaseNode {
  static get type() {
    return 'WezelKaskad';
  }

  /** Placeholdery okien bliskich (od szerszego do węższego). */
  readonly lights: LekkieSwiatlo[] = [];
  /** Czy dane okno działa (jest liczone i miesza się z dalekim). */
  readonly aktywne: boolean[] = [];
  /** Łączna liczba kaskad (z daleką) w bieżącej konfiguracji: 1–3. */
  kaskady = 1;

  private readonly wagi = Array.from({ length: OKNA }, () => uniform(0));
  private readonly cienie: unknown[] = [];
  private readonly dalekie: unknown;
  private readonly srodki: (Wektor3 | null)[] = Array.from({ length: OKNA }, () => null);
  private readonly klucze: string[] = Array.from({ length: OKNA }, () => '');

  constructor(swiatlo: DirectionalLight) {
    super(swiatlo);
    this.dalekie = shadow(swiatlo, swiatlo.shadow);
    for (let i = 0; i < OKNA; i++) {
      const lekkie = new LekkieSwiatlo(swiatlo.shadow.clone());
      lekkie.shadow.autoUpdate = false;
      this.lights.push(lekkie);
      this.aktywne.push(false);
      this.cienie.push(shadow(lekkie as never, lekkie.shadow));
    }
  }

  /** Domyślne `updateBefore` ostrzega o „abstrakcyjnej funkcji”; mapy odświeżają same węzły cieni. */
  override updateBefore(): boolean | undefined {
    return undefined;
  }

  override setup(builder: Parameters<ShadowBaseNode['setupShadowPosition']>[0]) {
    return Fn(() => {
      this.setupShadowPosition(builder);
      const wynik = float(1).toVar('cienKaskad');
      wynik.assign(this.dalekie as never);
      for (let i = 0; i < OKNA; i++) {
        const lekkie = this.lights[i] as LekkieSwiatlo;
        const wspolrzedne = lightShadowMatrix(lekkie as never).mul(
          vec4(shadowPositionWorld as never, 1),
        );
        const uv = wspolrzedne.xy.div(wspolrzedne.w);
        const brzeg = min(min(uv.x, uv.x.oneMinus()), min(uv.y, uv.y.oneMinus()));
        const waga = smoothstep(0, PRZEJSCIE, brzeg).mul(this.wagi[i] as never);
        If(waga.greaterThan(0), () => {
          wynik.assign(mix(wynik, this.cienie[i] as never, waga));
        });
      }
      return wynik;
    })();
  }

  /**
   * Ustawia okna bliskie na tę klatkę (wołać przed rysowaniem). Okno włącza się, gdy oko jest
   * dość blisko ogniska (`czyKaskadaAktywna`), a jego mapę zamawia (`shadow.needsUpdate`) przy
   * włączeniu, zmianie konfiguracji (`wymus`, rozmiar, kierunek światła) i ruchu ogniska ponad
   * ćwierć połowy boku. Zwraca, czy zamówiono przebieg cieni.
   */
  aktualizuj(wejscie: WejscieKaskad): boolean {
    const swiatlo = this.light as DirectionalLight;
    const glowny = swiatlo.shadow;
    const promien = glowny.camera.right;
    const mapa = glowny.mapSize.x;
    const pozycja = swiatlo.position;
    const cel = swiatlo.target.position;
    const przesuniecie: Wektor3 = [pozycja.x - cel.x, pozycja.y - cel.y, pozycja.z - cel.z];
    const kierunek: Wektor3 = [-przesuniecie[0], -przesuniecie[1], -przesuniecie[2]];
    const polowy = polowyKaskad(promien, wejscie.kaskady);
    this.kaskady = wejscie.kaskady;
    let zamowiono = false;
    for (let i = 0; i < OKNA; i++) {
      const lekkie = this.lights[i] as LekkieSwiatlo;
      const polowa = polowy[i] ?? null;
      const byloAktywne = this.aktywne[i] === true;
      const aktywne = czyKaskadaAktywna(polowa, wejscie.odleglosc, byloAktywne);
      this.aktywne[i] = aktywne;
      (this.wagi[i] as { value: number }).value = aktywne ? 1 : 0;
      if (!aktywne || polowa === null) {
        lekkie.shadow.needsUpdate = false;
        continue;
      }
      // Parametry okna zależne od działki i światła: ich zmiana przelicza okno od razu.
      const klucz = [
        polowa,
        mapa,
        wejscie.promienPcf,
        glowny.bias,
        glowny.normalBias,
        ...przesuniecie,
      ].join('|');
      const srodek = this.srodki[i] ?? null;
      const przelicz =
        wejscie.wymus ||
        !byloAktywne ||
        srodek === null ||
        this.klucze[i] !== klucz ||
        czyPrzesunacOkno(wejscie.ognisko, srodek, polowa);
      if (!przelicz) continue;
      const nowy = srodekKaskady(wejscie.ognisko, kierunek, polowa, mapa);
      this.srodki[i] = nowy;
      this.klucze[i] = klucz;
      const s = lekkie.shadow;
      // Bias skaluje się z teksela okna (stosunek do mapy dalekiej = polowa / promien).
      const udzial = polowa / promien;
      s.mapSize.set(mapa, mapa);
      s.radius = wejscie.promienPcf;
      s.bias = glowny.bias * udzial;
      s.normalBias = glowny.normalBias * udzial;
      s.camera.left = -polowa;
      s.camera.right = polowa;
      s.camera.top = polowa;
      s.camera.bottom = -polowa;
      s.camera.near = glowny.camera.near;
      s.camera.far = glowny.camera.far;
      s.camera.updateProjectionMatrix();
      lekkie.position.set(
        nowy[0] + przesuniecie[0],
        nowy[1] + przesuniecie[1],
        nowy[2] + przesuniecie[2],
      );
      lekkie.target.position.set(nowy[0], nowy[1], nowy[2]);
      lekkie.updateMatrixWorld();
      lekkie.target.updateMatrixWorld();
      s.needsUpdate = true;
      zamowiono = true;
    }
    return zamowiono;
  }

  /** Gasi okna bliskie (światło bez cienia: noc, poziom bez cieni): waga 0, brak przebiegów. */
  dezaktywuj(): void {
    for (let i = 0; i < OKNA; i++) {
      this.aktywne[i] = false;
      (this.wagi[i] as { value: number }).value = 0;
      (this.lights[i] as LekkieSwiatlo).shadow.needsUpdate = false;
    }
  }

  override dispose(): void {
    for (const w of [this.dalekie, ...this.cienie]) (w as { dispose(): void }).dispose();
    for (const lekkie of this.lights) lekkie.shadow.dispose();
    super.dispose();
  }
}
