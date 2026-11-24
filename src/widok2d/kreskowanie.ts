import type { Punkt } from '@/geometria/odcinki';
import { roznicaWielokatow } from '@/geometria/obszary';
import { liniaWewnetrzna, type Wielokat } from '@/geometria/wielokat';
import { kondygnacjaSciany, parterKondygnacji } from '@/projekt/kondygnacje';
import { obrysLokalny } from '@/projekt/obrys';
import { kawalkiScianyDzialowej, pasSciany } from '@/projekt/scianyDzialowe';
import { scianyDomu, ukladDomu } from '@/projekt/sciany';
import type { Dom, Projekt } from '@/projekt/schemat';

/**
 * Kreskowanie ścian w rzucie (E22-10a, ADR-051 p. 14): wzór zależy od **rodzaju** ściany, nie od
 * materiału (model go nie zna): ściany zewnętrzne domu (nośne) — kreski pod 45°, ściany działowe —
 * kreski pod 135°. Czysta geometria w mm (układ działki), ładowana leniwie z PDF i DXF.
 * Kreskowanie omija otwory (okna i drzwi) i przerwy na drzwi ścian działowych.
 */

export type RodzajSciany = 'nosna' | 'dzialowa';

/** Wzór wg rodzaju: kąt kresek (stopnie) i nazwa do legendy. */
export const WZORY_KRESKOWANIA: Readonly<Record<RodzajSciany, { kat: number; nazwa: string }>> = {
  nosna: { kat: 45, nazwa: 'Ściana zewnętrzna (nośna)' },
  dzialowa: { kat: 135, nazwa: 'Ściana działowa' },
};

/** Obszar ściany: [obrys, ...otwory] (jak `Obszar` z geometrii). */
export interface ObszarKreskowania {
  rodzaj: RodzajSciany;
  pierscienie: Wielokat[];
}

/**
 * Kreski wypełniające obszar: proste pod kątem `kat` co `odstep` (mm, mierzony prostopadle),
 * obcięte do obszaru regułą parzystości (pierścienie wewnętrzne to otwory). Kolejność: rosnąca
 * odległość od początku układu, w obrębie prostej od początku do końca.
 */
export function kreski(
  pierscienie: readonly Wielokat[],
  kat: number,
  odstep: number,
): [Punkt, Punkt][] {
  if (odstep <= 0 || pierscienie.length === 0) return [];
  const r = (kat * Math.PI) / 180;
  const u: Punkt = [Math.cos(r), Math.sin(r)];
  const n: Punkt = [-u[1], u[0]];
  // Współrzędne w układzie (t wzdłuż kresek, s prostopadle).
  const lokalne = pierscienie.map((w) =>
    w.map((p): Punkt => [p[0] * u[0] + p[1] * u[1], p[0] * n[0] + p[1] * n[1]]),
  );
  const ss = lokalne.flat().map((p) => p[1]);
  const wynik: [Punkt, Punkt][] = [];
  const od = Math.ceil(Math.min(...ss) / odstep);
  const doK = Math.floor(Math.max(...ss) / odstep);
  for (let k = od; k <= doK; k++) {
    // Lekkie przesunięcie, by kreska nie leżała dokładnie na wierzchołkach (osie równoległe do boków).
    const s = k * odstep + 1e-6;
    const ts: number[] = [];
    for (const w of lokalne) {
      w.forEach((a, i) => {
        const b = w[(i + 1) % w.length] as Punkt;
        if (a[1] <= s === b[1] <= s) return;
        ts.push(a[0] + ((s - a[1]) * (b[0] - a[0])) / (b[1] - a[1]));
      });
    }
    ts.sort((x, y) => x - y);
    for (let i = 0; i + 1 < ts.length; i += 2) {
      const t0 = ts[i] as number;
      const t1 = ts[i + 1] as number;
      if (t1 - t0 < 1e-6) continue;
      wynik.push([
        [t0 * u[0] + s * n[0], t0 * u[1] + s * n[1]],
        [t1 * u[0] + s * n[0], t1 * u[1] + s * n[1]],
      ]);
    }
  }
  return wynik;
}

/**
 * Obszary ścian kondygnacji `floorId` domu: ściany zewnętrzne (obrys minus wnętrze minus otwory tej
 * kondygnacji) i ściany działowe tej kondygnacji (pasy bez przerw na drzwi).
 */
export function obszaryScian(projekt: Projekt, dom: Dom, floorId: string): ObszarKreskowania[] {
  const wynik: ObszarKreskowania[] = [];
  const { naDzialke } = ukladDomu(dom);
  const obrys = obrysLokalny(dom);
  const wnetrze = liniaWewnetrzna(obrys, dom.wallThickness);
  const parter = parterKondygnacji(dom)?.id;
  const otwory: Wielokat[] = [];
  for (const s of scianyDomu(dom)) {
    // Prostokąt otworu przez grubość ściany (z zapasem poza licami; rzut pomija go przy różnicy).
    const g = dom.wallThickness;
    for (const x of s.otwory) {
      if ((x.otwor.floor ?? parter) !== floorId) continue;
      const w = (p: Punkt): Punkt => [
        p[0] - (s.normalna[0] * g) / 2,
        p[1] - (s.normalna[1] * g) / 2,
      ];
      otwory.push(pasSciany(w(x.od), w(x.do), g + 20));
    }
  }
  const zewnetrzny = obrys.map(naDzialke);
  const wewnetrzny = wnetrze ? [wnetrze.map(naDzialke)] : [];
  for (const obszar of roznicaWielokatow(zewnetrzny, [...wewnetrzny, ...otwory])) {
    wynik.push({ rodzaj: 'nosna', pierscienie: obszar });
  }
  for (const o of projekt.objects) {
    if (o.type !== 'partition' || kondygnacjaSciany(o, projekt.objects) !== floorId) continue;
    for (const k of kawalkiScianyDzialowej(o)) {
      if (k.nadproze) continue;
      wynik.push({ rodzaj: 'dzialowa', pierscienie: [pasSciany(k.od, k.do, o.thickness)] });
    }
  }
  return wynik;
}
