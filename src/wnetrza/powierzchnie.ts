import type { Punkt } from '@/geometria/odcinki';
import { roznicaWielokatow } from '@/geometria/obszary';
import { poleObszaru } from '@/geometria/strefy';
import { pole, type Wielokat } from '@/geometria/wielokat';
import type { Projekt } from '@/projekt/schemat';
import { TOLERANCJA_OBLICZEN } from '@/wspolne/jednostki';
import { pomieszczeniaKondygnacji, type PomieszczenieKondygnacji } from './pomieszczenia';
import { drzwiDzialowe, otworyZewnetrzne, type OdcinekOtworu } from './otwory';
import { geometriaSchodow } from './schody';
import { rozstrzygnijWykonczenie, type WykonczenieWidoczne } from './wykonczenia';

/**
 * Powierzchnie pomieszczeń do przedmiaru (E13-04b, ADR-039), mm² w liczbach całkowitych.
 *
 *  - posadzka = pole pomieszczenia (netto, bez ścian działowych i otworów w pokoju) − część otworu
 *    w stropie pod nią (rzut schodów kondygnacji niżej, które prowadzą na tę kondygnację), która
 *    leży w pokoju (E14-00b, ADR-043); metraż pokoju (`poleMm2`) bez zmian;
 *  - sufit = metraż pokoju − część otworu w stropie (rzut schodów tej kondygnacji, które prowadzą
 *    na następną), która leży w pokoju;
 *  - ściany = obwód pokoju (obrys i otwory pokoju) × wysokość w świetle − otwory (okna i drzwi
 *    ścian zewnętrznych tej kondygnacji, drzwi ścian działowych), które leżą na obwodzie pokoju.
 *    Drzwi działowe odejmujemy z obu sąsiednich pokoi. Wysokość otworu jest przycinana do
 *    wysokości ściany; wynik nie spada poniżej 0.
 *
 * Zaokrąglenie: każda wielkość per pomieszczenie jest liczona jako liczba rzeczywista i
 * zaokrąglana w dół do pełnych mm² (z tolerancją 1e-6 na błędy zmiennoprzecinkowe); sumy
 * kondygnacji to sumy zaokrąglonych wartości, więc nie rozjeżdżają się z tabelą.
 */

/** Dopuszczalne odchylenie otworu od linii obwodu pokoju (mm) przy ocenie, czy leży na obwodzie. */
const ODCHYLKA_MM = 1;

export interface PowierzchnieOkreslonegoPomieszczenia {
  klucz: string;
  nazwa: string;
  posadzkaMm2: number;
  sufitMm2: number;
  /** Ściany netto (po odjęciu otworów). */
  scianyMm2: number;
  scianyBruttoMm2: number;
  otworyMm2: number;
  /** Obwód pokoju (mm, w dół). */
  obwodMm: number;
  wykonczenia: {
    floor: WykonczenieWidoczne;
    wall: WykonczenieWidoczne;
    ceiling: WykonczenieWidoczne;
  };
  ostrzezenia: string[];
}

export interface PrzedmiarKondygnacji {
  pomieszczenia: PowierzchnieOkreslonegoPomieszczenia[];
  posadzkaMm2: number;
  sufitMm2: number;
  scianyMm2: number;
}

const wDol = (x: number) => Math.floor(x + TOLERANCJA_OBLICZEN);

/** Długość części odcinka [od, do], która leży na krawędzi a → b (współliniowo, ±ODCHYLKA_MM). */
function nakladanie(od: Punkt, doP: Punkt, a: Punkt, b: Punkt): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const dl = Math.hypot(dx, dy);
  if (dl === 0) return 0;
  const u: Punkt = [dx / dl, dy / dl];
  const rzut = (p: Punkt) => (p[0] - a[0]) * u[0] + (p[1] - a[1]) * u[1];
  const poprzecznie = (p: Punkt) => Math.abs((p[0] - a[0]) * u[1] - (p[1] - a[1]) * u[0]);
  if (poprzecznie(od) > ODCHYLKA_MM || poprzecznie(doP) > ODCHYLKA_MM) return 0;
  const [r0, r1] = [rzut(od), rzut(doP)].sort((x, y) => x - y) as [number, number];
  return Math.max(0, Math.min(r1, dl) - Math.max(r0, 0));
}

/** Długość odcinka na obwodzie pokoju (obrys i otwory); drzwi działowe — z każdej strony ściany. */
function dlugoscNaObwodzie(o: OdcinekOtworu, sciany: Wielokat[]): number {
  const warianty: [Punkt, Punkt][] = [[o.od, o.do]];
  if (o.pol !== undefined) {
    const dx = o.do[0] - o.od[0];
    const dy = o.do[1] - o.od[1];
    const dl = Math.hypot(dx, dy);
    const n: Punkt = [(-dy / dl) * o.pol, (dx / dl) * o.pol];
    warianty.length = 0;
    for (const z of [1, -1]) {
      warianty.push([
        [o.od[0] + n[0] * z, o.od[1] + n[1] * z],
        [o.do[0] + n[0] * z, o.do[1] + n[1] * z],
      ]);
    }
  }
  let suma = 0;
  for (const w of sciany) {
    for (let i = 0; i < w.length; i++) {
      const a = w[i] as Punkt;
      const b = w[(i + 1) % w.length] as Punkt;
      for (const [od, doP] of warianty) suma += nakladanie(od, doP, a, b);
    }
  }
  return suma;
}

function obwodWielokatow(w: readonly Wielokat[]): number {
  return w.reduce(
    (s, p) =>
      s +
      p.reduce((a, q, i) => {
        const r = p[(i + 1) % p.length] as Punkt;
        return a + Math.hypot(r[0] - q[0], r[1] - q[1]);
      }, 0),
    0,
  );
}

/** Pole części otworu `otwor` leżącej w pokoju (obrys minus otwory pokoju), mm². */
function poleWspolne(p: PomieszczenieKondygnacji, otwor: Wielokat): number {
  const wObrysie = (w: Wielokat) => pole(otwor) - poleObszaru(roznicaWielokatow(otwor, [w]));
  return wObrysie(p.wielokat) - p.otwory.reduce((s, w) => s + wObrysie(w), 0);
}

/**
 * Przedmiar kondygnacji `floorId` domu `domId`: posadzka, sufit i ściany każdego pomieszczenia
 * z wykończeniami (materiał z nadpisania albo domyślny wg funkcji pokoju) i sumy kondygnacji.
 * Pusty wynik, gdy brak domu albo kondygnacji.
 */
export function przedmiarKondygnacji(
  projekt: Projekt,
  domId: string,
  floorId: string,
): PrzedmiarKondygnacji {
  const dom = projekt.objects.find((o) => o.id === domId);
  const kondygnacja = dom?.type === 'house' ? dom.floors.find((f) => f.id === floorId) : undefined;
  if (dom?.type !== 'house' || !kondygnacja) {
    return { pomieszczenia: [], posadzkaMm2: 0, sufitMm2: 0, scianyMm2: 0 };
  }
  const H = kondygnacja.height;
  const otwory = [
    ...otworyZewnetrzne(dom, floorId),
    ...drzwiDzialowe(projekt.objects, dom, floorId),
  ];
  const otworyStropu = kondygnacja.stairs.map(
    (s) => geometriaSchodow(s, kondygnacja.height + kondygnacja.slab).otwor,
  );

  const nizej = dom.floors[dom.floors.findIndex((f) => f.id === floorId) - 1];
  const otworyPodlogi = nizej
    ? nizej.stairs.map((s) => geometriaSchodow(s, nizej.height + nizej.slab).otwor)
    : [];

  const pomieszczenia = pomieszczeniaKondygnacji(projekt, domId, floorId).pomieszczenia.map(
    (p): PowierzchnieOkreslonegoPomieszczenia => {
      const sciany = [p.wielokat, ...p.otwory];
      const obwod = obwodWielokatow(sciany);
      const brutto = obwod * H;
      const otworyMm2 = otwory.reduce((s, o) => {
        const wys = Math.max(0, Math.min(o.z1, H) - Math.min(o.z0, H));
        return s + dlugoscNaObwodzie(o, sciany) * wys;
      }, 0);
      const wOtworzeStropu = otworyStropu.reduce((s, o) => s + poleWspolne(p, o), 0);
      const wOtworzePodlogi = otworyPodlogi.reduce((s, o) => s + poleWspolne(p, o), 0);
      const uzycie = p.nadpisanie?.use;
      const f = p.nadpisanie;
      const wykonczenia = {
        floor: rozstrzygnijWykonczenie(f?.floorFinish, 'floor', uzycie, dom.interiorStyle),
        wall: rozstrzygnijWykonczenie(f?.wallFinish, 'wall', uzycie, dom.interiorStyle),
        ceiling: rozstrzygnijWykonczenie(f?.ceilingFinish, 'ceiling', uzycie, dom.interiorStyle),
      };
      return {
        klucz: p.klucz,
        nazwa: p.nazwa,
        posadzkaMm2: Math.max(0, p.poleMm2 - wDol(wOtworzePodlogi)),
        sufitMm2: Math.max(0, p.poleMm2 - wDol(wOtworzeStropu)),
        scianyMm2: Math.max(0, wDol(brutto - otworyMm2)),
        scianyBruttoMm2: wDol(brutto),
        otworyMm2: wDol(otworyMm2),
        obwodMm: wDol(obwod),
        wykonczenia,
        ostrzezenia: Object.values(wykonczenia).flatMap((w) =>
          w.ostrzezenie ? [w.ostrzezenie] : [],
        ),
      };
    },
  );
  const suma = (k: 'posadzkaMm2' | 'sufitMm2' | 'scianyMm2') =>
    pomieszczenia.reduce((s, p) => s + p[k], 0);
  return {
    pomieszczenia,
    posadzkaMm2: suma('posadzkaMm2'),
    sufitMm2: suma('sufitMm2'),
    scianyMm2: suma('scianyMm2'),
  };
}
