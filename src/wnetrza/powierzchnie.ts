import type { Punkt } from '@/geometria/odcinki';
import { roznicaWielokatow } from '@/geometria/obszary';
import { poleObszaru } from '@/geometria/strefy';
import { naUkladLokalny } from '@/geometria/ukladLokalny';
import { pole, type Wielokat } from '@/geometria/wielokat';
import { kondygnacjaSciany } from '@/projekt/kondygnacje';
import { obrysLokalny } from '@/projekt/obrys';
import { DOMYSLNY_OTWOR } from '@/projekt/otwory';
import type { Dom, Projekt } from '@/projekt/schemat';
import { WYSOKOSC_DRZWI_WEWNETRZNYCH } from '@/projekt/scianyDzialowe';
import { TOLERANCJA_OBLICZEN } from '@/wspolne/jednostki';
import { pomieszczeniaKondygnacji, type PomieszczenieKondygnacji } from './pomieszczenia';
import { geometriaSchodow } from './schody';
import { rozstrzygnijWykonczenie, type WykonczenieWidoczne } from './wykonczenia';

/**
 * Powierzchnie pomieszczeń do przedmiaru (E13-04b, ADR-039), mm² w liczbach całkowitych.
 *
 *  - posadzka = pole pomieszczenia (netto, bez ścian działowych i otworów w pokoju);
 *  - sufit = posadzka − część otworu w stropie (rzut schodów tej kondygnacji, które prowadzą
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

/** Odcinek otworu na linii ściany: od → do w układzie lokalnym domu oraz zakres wysokości. */
interface OdcinekOtworu {
  od: Punkt;
  do: Punkt;
  /** Wysokość od posadzki: dolna i górna krawędź. */
  z0: number;
  z1: number;
}

/** Otwory ścian zewnętrznych: odcinek przesunięty do wnętrza o grubość ściany (linia wewnętrzna). */
function otworyZewnetrzne(dom: Dom, floorId: string): OdcinekOtworu[] {
  const obrys = obrysLokalny(dom);
  const wynik: OdcinekOtworu[] = [];
  for (const s of dom.walls) {
    const a = obrys[s.side] as Punkt;
    const b = obrys[(s.side + 1) % obrys.length] as Punkt;
    const dl = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const u: Punkt = [(b[0] - a[0]) / dl, (b[1] - a[1]) / dl];
    const n: Punkt = [-u[1] * dom.wallThickness, u[0] * dom.wallThickness];
    for (const o of s.openings) {
      if (o.floor !== floorId) continue;
      const wym = DOMYSLNY_OTWOR[o.kind];
      const z0 = o.sill ?? wym.sill ?? 0;
      const na = (t: number): Punkt => [a[0] + u[0] * t + n[0], a[1] + u[1] * t + n[1]];
      wynik.push({
        od: na(o.at),
        do: na(o.at + o.width),
        z0,
        z1: z0 + (o.height ?? wym.height ?? 0),
      });
    }
  }
  return wynik;
}

/** Drzwi ścian działowych kondygnacji: odcinek osi — obie strony ściany sprawdza `dlugoscNaObwodzie`. */
function drzwiDzialowe(
  projekt: Projekt,
  dom: Dom,
  floorId: string,
): (OdcinekOtworu & { pol: number })[] {
  const wynik: (OdcinekOtworu & { pol: number })[] = [];
  for (const o of projekt.objects) {
    if (o.type !== 'partition' || kondygnacjaSciany(o, projekt.objects) !== floorId) continue;
    const pts = o.points.map((p) => naUkladLokalny(p, dom.pos, dom.rot));
    for (const d of o.doors) {
      let poczatek = 0;
      for (let i = 0; i + 1 < pts.length; i++) {
        const p = pts[i] as Punkt;
        const q = pts[i + 1] as Punkt;
        const dl = Math.hypot(q[0] - p[0], q[1] - p[1]);
        if (d.at + d.width / 2 <= poczatek + dl || i + 2 === pts.length) {
          const u: Punkt = [(q[0] - p[0]) / dl, (q[1] - p[1]) / dl];
          const t0 = d.at - poczatek;
          wynik.push({
            od: [p[0] + u[0] * t0, p[1] + u[1] * t0],
            do: [p[0] + u[0] * (t0 + d.width), p[1] + u[1] * (t0 + d.width)],
            z0: 0,
            z1: WYSOKOSC_DRZWI_WEWNETRZNYCH,
            pol: o.thickness / 2,
          });
          break;
        }
        poczatek += dl;
      }
    }
  }
  return wynik;
}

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
function dlugoscNaObwodzie(o: OdcinekOtworu & { pol?: number }, sciany: Wielokat[]): number {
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
  const otwory = [...otworyZewnetrzne(dom, floorId), ...drzwiDzialowe(projekt, dom, floorId)];
  const otworyStropu = kondygnacja.stairs.map(
    (s) => geometriaSchodow(s, kondygnacja.height + kondygnacja.slab).otwor,
  );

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
      const uzycie = p.nadpisanie?.use;
      const f = p.nadpisanie;
      const wykonczenia = {
        floor: rozstrzygnijWykonczenie(f?.floorFinish, 'floor', uzycie),
        wall: rozstrzygnijWykonczenie(f?.wallFinish, 'wall', uzycie),
        ceiling: rozstrzygnijWykonczenie(f?.ceilingFinish, 'ceiling', uzycie),
      };
      return {
        klucz: p.klucz,
        nazwa: p.nazwa,
        posadzkaMm2: p.poleMm2,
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
