import type { Punkt } from '@/geometria/odcinki';
import type { Przeszkoda } from '@/geometria/kolizje';
import { boki } from '@/geometria/wielokat';
import { kondygnacjaSciany, parterKondygnacji, poziomKondygnacji } from '@/projekt/kondygnacje';
import { pienDrzewa, srodekObiektu, type Budynek } from '@/projekt/obiekty';
import { obrysLokalny } from '@/projekt/obrys';
import type { Obiekt, Projekt } from '@/projekt/schemat';
import { ukladDomu } from '@/projekt/sciany';
import { kawalkiScianyDzialowej, pasSciany } from '@/projekt/scianyDzialowe';
import type { Mm } from '@/wspolne/jednostki';
import { obwiedniaElementu, type KatalogMebli } from '@/wnetrza/katalogMebli';
import { obrysMebla } from '@/projekt/meble';
import { geometriaSchodow } from '@/wnetrza/schody';
import { gruboscScian, scianyModelu, type ScianaModelu } from './budynki';
import { wysokoscNawierzchni } from './nawierzchnie';
import {
  elementyOgrodzenia,
  GRUBOSC_SKRZYDLA,
  GRUBOSC_PRZESLA,
  plyta,
  rogiSlupka,
} from './ogrodzenia';
import { miesciSieSamochod, obrysSamochodu } from './samochod';
import { rogiSlupaZadaszenia, slupyZadaszenia } from './zadaszenia';

/**
 * Przeszkody spaceru (ADR-024): co w projekcie zatrzymuje pieszego. Powstają z tych samych
 * funkcji, z których scena buduje modele (trapezy i otwory ścian, słupy, elementy ogrodzenia,
 * obrys auta, pień), więc kolizja zgadza się z tym, co widać. Wszystko w mm w układzie
 * działki; czyste (bez Reacta i WebGL), projektu nie zmienia.
 */

/** Promień pieszego (mm): barki ok. 0,5 m. Większy niż `near` kamery (0,1 m). */
export const PROMIEN_PIESZEGO: Mm = 250;
/** Wysokość oczu nad płaskim terenem (mm). */
export const WYSOKOSC_OCZU: Mm = 1650;
/** Wysokość zwykłego stopnia: niższe obiekty są przechodnie, wyższe — przeszkodą (mm). */
export const PROG_STOPNIA: Mm = 200;
/** Drzwi muszą mieć górę wyżej niż oczy + 100 mm, żeby kamera mijała nadproże (mm). */
export const MIN_GORA_DRZWI: Mm = WYSOKOSC_OCZU + 100;

const ZERO = 1e-6;

/** Kopia wielokątu bez kolejnych powtórzeń wierzchołków (trójkąt zamiast zdegenerowanego czworokąta). */
function bezPowtorzen(punkty: readonly Punkt[]): Punkt[] {
  return punkty.filter((p, i) => {
    const poprzedni = punkty[(i + punkty.length - 1) % punkty.length] as Punkt;
    return Math.hypot(p[0] - poprzedni[0], p[1] - poprzedni[1]) > ZERO;
  });
}

const wielokat = (punkty: readonly Punkt[]): Przeszkoda => ({
  rodzaj: 'wielokat',
  punkty: bezPowtorzen(punkty),
});

/**
 * Kondygnacja, po której chodzi pieszy w domu (ADR-039): jej id, poziom posadzki (mm nad terenem)
 * i czy to parter — tylko z parteru drzwi zewnętrzne wychodzą na teren, na wyższych ściany są pełne.
 */
export interface KondygnacjaPieszego {
  id: string;
  poziom: Mm;
  parter: boolean;
}

type DomZKondygnacjami = Extract<Obiekt, { type: 'house' }>;

/**
 * Kondygnacje pieszego po id domu: wybrana (`doKondygnacji`, jeśli należy do domu) albo parter. Garaż
 * i budynek gospodarczy nie mają kondygnacji (poziom 0, jak parter).
 */
export function kondygnacjePieszego(
  obiekty: readonly Obiekt[],
  doKondygnacji: string | null = null,
): Map<string, KondygnacjaPieszego> {
  const wynik = new Map<string, KondygnacjaPieszego>();
  for (const o of obiekty) {
    if (o.type !== 'house') continue;
    const wybrana = o.floors.find((f) => f.id === doKondygnacji) ?? parterKondygnacji(o);
    if (!wybrana) continue;
    wynik.set(o.id, {
      id: wybrana.id,
      poziom: poziomKondygnacji(o, wybrana.id) ?? 0,
      parter: wybrana.kind === 'ground',
    });
  }
  return wynik;
}

/**
 * Czy otwór przepuszcza pieszego: drzwi niskie i wysokie (względem posadzki jego kondygnacji),
 * szczelina szersza niż 2 r. Poza parterem — nigdy (drzwi na piętrze prowadzą w powietrze).
 */
function czyPrzechodni(
  o: ScianaModelu['otwory'][number],
  k: KondygnacjaPieszego | undefined,
): boolean {
  const poziom = k?.poziom ?? 0;
  return (
    (k?.parter ?? true) &&
    o.rodzaj === 'door' &&
    o.dol - poziom <= PROG_STOPNIA &&
    o.gora - poziom >= MIN_GORA_DRZWI &&
    o.bi - o.ai > 2 * PROMIEN_PIESZEGO
  );
}

/** Ściany budynku: trapezy pocięte między otworami przechodnimi albo cały obrys (wąskie skrzydło). */
function scianyBudynku(b: Budynek, k: KondygnacjaPieszego | undefined): Przeszkoda[] {
  const { naDzialke } = ukladDomu(b);
  const sciany = scianyModelu(b);
  if (!sciany) return [wielokat(obrysLokalny(b).map(naDzialke))];
  const grubosc = gruboscScian(b);
  const wynik: Przeszkoda[] = [];
  for (const s of sciany) {
    const zewn = (t: number): Punkt => [s.p[0] + s.u[0] * t, s.p[1] + s.u[1] * t];
    const wewn = (t: number): Punkt => [
      s.p[0] + s.u[0] * t - s.n[0] * grubosc,
      s.p[1] + s.u[1] * t - s.n[1] * grubosc,
    ];
    /** Kawałek ściany: zewnętrzny zakres [s0, s1], wewnętrzny [t0, t1]. */
    const kawalek = (s0: number, s1: number, t0: number, t1: number) => {
      if (s1 - s0 <= ZERO && t1 - t0 <= ZERO) return;
      wynik.push(wielokat([zewn(s0), zewn(s1), wewn(t1), wewn(t0)].map(naDzialke)));
    };
    let s0 = 0;
    let t0 = s.sa;
    for (const o of s.otwory.filter((x) => czyPrzechodni(x, k))) {
      kawalek(s0, o.a, t0, o.ai);
      s0 = o.b;
      t0 = o.bi;
    }
    kawalek(s0, s.dlugosc, t0, s.sb);
  }
  return wynik;
}

/**
 * Schody jako przeszkody (E13-03d): rzut schodów kondygnacji pieszego (stopnie wznoszą się ponad jego
 * głowę) i kondygnacji niżej (ich wylot, otwór w stropie — nie wolno wpaść w dziurę). Chodzenie po schodach
 * jest poza etapem, więc blokują całym rzutem.
 */
function schodyJakoPrzeszkody(
  dom: DomZKondygnacjami,
  k: KondygnacjaPieszego | undefined,
): Przeszkoda[] {
  const i = dom.floors.findIndex((f) => f.id === k?.id);
  if (i < 0) return [];
  const { naDzialke } = ukladDomu(dom);
  return [dom.floors[i], dom.floors[i - 1]].flatMap((f) =>
    (f?.stairs ?? []).map((s) =>
      wielokat(geometriaSchodow(s, f ? f.height + f.slab : 0).otwor.map(naDzialke)),
    ),
  );
}

/** Prostokąt lokalny obiektu [0, w] × [0, d] w układzie działki. */
function prostokatObiektu(o: Obiekt & { size: readonly [Mm, Mm] }): Punkt[] {
  const { naDzialke } = ukladDomu(o as Pick<Budynek, 'pos' | 'rot'>);
  const [w, d] = o.size;
  return (
    [
      [0, 0],
      [w, 0],
      [w, d],
      [0, d],
    ] as Punkt[]
  ).map(naDzialke);
}

/**
 * Meble kondygnacji pieszego (E15-01f, ADR-040) jako wielokąty (obrys w rzucie, układ działki). Przeszkodą jest
 * mebel, którego pozycja ma `przeszkoda` i którego dolna krawędź (najniższy element bryły, skalowany do `size`)
 * leży poniżej `PROG_STOPNIA` — dywan (`przeszkoda: false`) i szafka wisząca (dół 1400 mm) przechodnie. Nieznany
 * `catalogId` (albo brak katalogu): prostopadłościan od posadzki, więc przeszkoda.
 */
function meblePrzeszkody(
  dom: DomZKondygnacjami,
  k: KondygnacjaPieszego | undefined,
  katalog: KatalogMebli | null,
): Przeszkoda[] {
  const floor =
    dom.floors.find((f) => f.id === k?.id) ?? dom.floors.find((f) => f.kind === 'ground');
  if (!floor) return [];
  const { naDzialke } = ukladDomu(dom);
  return floor.furniture.flatMap((m): Przeszkoda[] => {
    const poz = katalog?.pozycje.find((p) => p.id === m.catalogId);
    if (poz) {
      if (!poz.przeszkoda) return [];
      const dol = Math.min(...poz.bryla.map((e) => obwiedniaElementu(e).min[2]));
      if ((dol * m.size[2]) / poz.wymiary[2] >= PROG_STOPNIA) return [];
    }
    return [wielokat(obrysMebla(m).map(naDzialke))];
  });
}

function przeszkodyObiektu(
  o: Obiekt,
  obiekty: readonly Obiekt[],
  kondygnacje: ReadonlyMap<string, KondygnacjaPieszego>,
  katalog: KatalogMebli | null,
): Przeszkoda[] {
  switch (o.type) {
    case 'house':
      return [
        ...scianyBudynku(o, kondygnacje.get(o.id)),
        ...schodyJakoPrzeszkody(o, kondygnacje.get(o.id)),
        ...meblePrzeszkody(o, kondygnacje.get(o.id), katalog),
      ];
    case 'garage':
    case 'outbuilding':
      return scianyBudynku(o, kondygnacje.get(o.id));
    case 'carport':
    case 'gazebo': {
      const { naDzialke } = ukladDomu(o);
      const wynik: Przeszkoda[] = slupyZadaszenia(o).map((s) =>
        wielokat(rogiSlupaZadaszenia(s).map(naDzialke)),
      );
      if (o.type === 'carport' && miesciSieSamochod(o)) {
        wynik.push(wielokat(obrysSamochodu(o.size).map(naDzialke)));
      }
      return wynik;
    }
    case 'parking': {
      if (!miesciSieSamochod(o)) return [];
      return [wielokat(obrysSamochodu(o.size).map(ukladDomu(o).naDzialke))];
    }
    case 'terrace':
      return wysokoscNawierzchni(o) > PROG_STOPNIA ? [wielokat(prostokatObiektu(o))] : [];
    case 'well':
      // Kręg 800 mm (kopana) i obudowa 300 mm (wiercona) — oba wyżej niż próg stopnia.
      return [{ rodzaj: 'kolo', srodek: srodekObiektu(o), promien: o.size[0] / 2 }];
    case 'tree': {
      const pien = pienDrzewa(o);
      return [{ rodzaj: 'kolo', srodek: pien.srodek, promien: pien.srednica / 2 }];
    }
    case 'fence': {
      // Niskie (≤ PROG_STOPNIA) ogrodzenie jest przechodnie — spójnie z regułą wysokości.
      if (o.height <= PROG_STOPNIA) return [];
      const { slupki, przesla, skrzydla } = elementyOgrodzenia(o);
      return [
        ...slupki.map((s) => wielokat(rogiSlupka(s))),
        ...przesla.map((p) => wielokat(plyta(p.od, p.do, GRUBOSC_PRZESLA))),
        ...skrzydla.map((k) => wielokat(plyta(k.od, k.do, GRUBOSC_SKRZYDLA))),
      ];
    }
    case 'partition': {
      // Ściana działowa (E8-01): kawałki od terenu; drzwi przechodnie, gdy szersze niż
      // pieszy (2 r) — węższe zamykamy jak ścianę. Nadproże (≥ MIN_GORA_DRZWI) nie blokuje.
      if (o.height <= PROG_STOPNIA) return [];
      // Ściana innej kondygnacji niż ta, po której chodzi pieszy, nie blokuje (ściana „luźna” — zawsze).
      const floor = kondygnacjaSciany(o, obiekty);
      const wlasciciel =
        floor === null
          ? undefined
          : obiekty.find(
              (d): d is DomZKondygnacjami =>
                d.type === 'house' && d.floors.some((f) => f.id === floor),
            );
      if (wlasciciel && kondygnacje.get(wlasciciel.id)?.id !== floor) return [];
      const wynik: Przeszkoda[] = [];
      for (const k of kawalkiScianyDzialowej(o)) {
        const waskie = k.szerokoscDrzwi <= 2 * PROMIEN_PIESZEGO;
        // Nadproże niżej niż oczy + zapas zatrzymuje pieszego (puste nadproże — nie).
        const niskie = k.z1 > k.z0 && k.z0 < MIN_GORA_DRZWI;
        if (!k.nadproze || waskie || niskie)
          wynik.push(wielokat(pasSciany(k.od, k.do, o.thickness)));
      }
      return wynik;
    }
    // Niskie (≤ PROG_STOPNIA): podjazd 50, szambo 170 i krzew (ADR-023) — przechodnie.
    case 'driveway':
    case 'septic':
    case 'shrub':
      return [];
    default:
      return brakPrzeszkody(o);
  }
}

/** Typ bez decyzji o kolizji to błąd kompilacji (gałąź `never`). */
function brakPrzeszkody(o: never): never {
  throw new Error(`Brak decyzji o kolizji dla obiektu: ${JSON.stringify(o)}`);
}

/**
 * Przeszkody spaceru w mm w układzie działki: obiekty (tabela w ADR-024) i boki granicy
 * jako odcinki — z działki nie da się wyjść. `doKondygnacji` (E13-01e) — kondygnacja, po której chodzi
 * pieszy (id; null — parter); `katalog` — meble z `przeszkoda` (bez katalogu każdy mebel blokuje): ściany działowe innych kondygnacji nie blokują, a z wyższej kondygnacji
 * nie ma wyjścia drzwiami zewnętrznymi. Projektu nie zmienia.
 */
export function przeszkodySpaceru(
  projekt: Projekt,
  doKondygnacji: string | null = null,
  katalog: KatalogMebli | null = null,
): Przeszkoda[] {
  const kondygnacje = kondygnacjePieszego(projekt.objects, doKondygnacji);
  const granica = boki(projekt.site.boundary as readonly Punkt[]).map(([a, b]): Przeszkoda => ({
    rodzaj: 'odcinek',
    a,
    b,
  }));
  return [
    ...projekt.objects.flatMap((o) => przeszkodyObiektu(o, projekt.objects, kondygnacje, katalog)),
    ...granica,
  ];
}

/** Obrysy budynków (dom, garaż, budynek gospodarczy) w mm w układzie działki — do wyboru startu. */
export function obrysyBudynkow(projekt: Projekt): Punkt[][] {
  return projekt.objects.flatMap((o) => {
    if (o.type !== 'house' && o.type !== 'garage' && o.type !== 'outbuilding') return [];
    const { naDzialke } = ukladDomu(o);
    return [obrysLokalny(o).map(naDzialke)];
  });
}
