import type { Punkt } from '@/geometria/odcinki';
import { obwiednia, type Obwiednia } from '@/geometria/wielokat';
import { kondygnacjaSciany, parterKondygnacji } from '@/projekt/kondygnacje';
import { scianyDomu, ukladDomu } from '@/projekt/sciany';
import type { Dom, Projekt } from '@/projekt/schemat';
import { geometriaSchodow } from '@/wnetrza/schody';
import { pomieszczeniaKondygnacji } from '@/wnetrza/pomieszczenia';
import { formatujM, formatujPole } from '@/wspolne/jednostki';
import { miejsceEtykiety, miejsceEtykietyPozaPrzeszkodami } from './etykieta';
import type { MebelWidoku } from './meble2d';
import {
  ARKUSZE,
  MARGINES,
  TABLICZKA_WYS,
  mmSwiataNaMmPapieru,
  podzialkaPdf,
  zawin,
  type Arkusz,
  type OrientacjaStrony,
  type Prymityw,
  type Skala,
} from './eksportPdf';
import { kondygnacjaDomu } from './kondygnacje2d';
import { kreski, obszaryScian, WZORY_KRESKOWANIA, type RodzajSciany } from './kreskowanie';
import { lancuchWymiarow, znacznikiLancucha } from './lancuchWymiarow';
import { lancuchyWewnetrzne, otworyKondygnacji } from './lancuchyWewnetrzne';
import { rysunekObiektu, type LukDrzwi } from './obiekty2d';
import type { StronaRaportu } from './raportZgodnosci';
import { NAZWA_RODZAJU_STOLARKI, tabelaStolarki, wymiarStolarki } from './stolarka';
import { przytnijTekst } from './tabliczka';
import type { WarstwaRzutu } from './warstwyRzutu';

/**
 * Rzut kondygnacji domu w PDF (E13-02d, ADR-039): osobna strona na kondygnację — pomieszczenia
 * (obrys, nazwa i m², skala szarości), ściany działowe i otwory tej kondygnacji, schody
 * (stopnie, linia ruchu, strzałka) i tabela metraży = `pomieszczeniaKondygnacji`. Prymitywy
 * w mm papieru (y w dół), render przez `pdf.ts` jak strony raportu.
 */

/** Dopisek pod tabelą metraży (powierzchnia użytkowa wg PN-ISO 9836 wymaga weryfikacji). */
export const DOPISEK_METRAZU = 'Powierzchnia użytkowa — orientacyjnie, PN-ISO 9836 do weryfikacji.';

export type ZakresKondygnacji = 'aktywna' | 'wszystkie';

/**
 * Meble kondygnacji do narysowania na rzucie (E15-02e): ten sam model co w rzucie 2D
 * (`mebleWidoku`). Wywołujący podaje go z leniwego kawałka z katalogiem — ten moduł nie
 * importuje katalogu ani geometrii mebli (rozmiar kawałka PDF).
 */
export type MebleKondygnacji = (dom: Dom, floorId: string) => readonly MebelWidoku[];
/** Grubość obrysu symbolu mebla (mm papieru) — odróżnia go od innych wielokątów strony. */
export const GR_MEBEL = 0.25;

/**
 * Opcje rzutu (E22-10a). Bez opcji — rzut dotychczasowy. `warstwy` — widoczne warstwy rzutu
 * (`meble`, `wymiary`, `wymiary-wewnetrzne`, `strefy`, `opisy`; `siatka` i `podklad` dotyczą tylko
 * ekranu); `kreskowanie` — kreskowanie ścian wg rodzaju z legendą pod tabelą.
 */
export interface OpcjeRzutuPdf {
  warstwy?: ReadonlySet<WarstwaRzutu>;
  kreskowanie?: boolean;
}

/** Odstęp kresek (mm papieru) i grubość kreski kreskowania ścian. */
const ODSTEP_KRESEK: Readonly<Record<RodzajSciany, number>> = { nosna: 1.2, dzialowa: 0.8 };
const GR_KRESKA = 0.08;
/** Odsunięcie wewnętrznego łańcucha wymiarów od lica ściany, w głąb pomieszczenia (mm papieru). */
const ODSUNIECIE_WEWNETRZNE = 4;
/** Wiersze legendy kreskowania: nagłówek i po jednym na rodzaj ściany. */
const WIERSZE_LEGENDY = 3;

const GR_OBRYS = 0.5;
const GR_SCIANA = 0.3;
const GR_CIENKA = 0.15;
const T_TYTUL = 4.2;
const T_TEKST = 2.4;
const T_POKOJ = 2;
const WIERSZ = 4.2;
/** Zapas wokół obrysu domu na dwie linie wymiarowe z opisami (mm papieru). */
const ZAPAS = 17;
/** Odsunięcie łańcucha otworów i wymiaru całkowitego od ściany (mm papieru). */
const ODSUNIECIE_LANCUCHA = 7;
const ODSUNIECIE_CALKOWITEGO = 12;
const T_WYMIAR = 1.9;
const T_OZNACZENIE = 1.8;
const TYTUL_WYS = 12;

const szer = (tekst: string, rozmiar: number) => tekst.length * rozmiar * 0.6;

/** Kondygnacje do wydruku: domy z > 1 kondygnacją; aktywna — jedna na dom, wszystkie — każda. */
export function kondygnacjeDoRzutu(
  projekt: Projekt,
  zakres: ZakresKondygnacji,
  aktywna: string | null,
): { dom: Dom; floorId: string }[] {
  const wynik: { dom: Dom; floorId: string }[] = [];
  for (const o of projekt.objects) {
    if (o.type !== 'house' || o.floors.length < 2) continue;
    if (zakres === 'wszystkie') for (const f of o.floors) wynik.push({ dom: o, floorId: f.id });
    else {
      const id = kondygnacjaDomu(o, aktywna ?? '');
      if (id !== null) wynik.push({ dom: o, floorId: id });
    }
  }
  return wynik;
}

/** Łuk skrzydła drzwi jako łamana (zawias → koniec zamknięty → łuk → koniec otwarty → zawias). */
function lukJakoLamana(l: LukDrzwi): Punkt[] {
  const [c, a, b] = [l.srodek, l.od, l.do];
  const ta = Math.atan2(a[1] - c[1], a[0] - c[0]);
  let d = Math.atan2(b[1] - c[1], b[0] - c[0]) - ta;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d <= -Math.PI) d += 2 * Math.PI;
  const luk = Array.from({ length: 13 }, (_, i): Punkt => {
    const t = ta + (d * i) / 12;
    return [c[0] + l.promien * Math.cos(t), c[1] + l.promien * Math.sin(t)];
  });
  return [c, ...luk, c];
}

/** Strona z rzutem jednej kondygnacji; null — gdy dom albo kondygnacja nie istnieje. */
export function stronaKondygnacji(
  projekt: Projekt,
  dom: Dom,
  floorId: string,
  meble?: MebleKondygnacji,
  opcje: OpcjeRzutuPdf = {},
): { strona: StronaRaportu; skala: Skala; arkusz: Arkusz; miesciSie: boolean } | null {
  const widoczna = (w: WarstwaRzutu) =>
    opcje.warstwy ? opcje.warstwy.has(w) : w !== 'wymiary-wewnetrzne';
  const kreskowanie = opcje.kreskowanie === true;
  const i = dom.floors.findIndex((f) => f.id === floorId);
  const f = dom.floors[i];
  if (!f) return null;
  const { naDzialke } = ukladDomu(dom);
  const pom = pomieszczeniaKondygnacji(projekt, dom.id, floorId).pomieszczenia;
  const rd = rysunekObiektu(dom, floorId);
  const obrysDomu = rd.obrys ?? [];
  const obw: Obwiednia = obwiednia(obrysDomu);
  const szerSwiata = obw.max[0] - obw.min[0];
  const wysSwiata = obw.max[1] - obw.min[1];

  // Tabela: nagłówek + wiersze pomieszczeń + suma, potem dopisek (zawinięty niżej).
  const stolarka = tabelaStolarki(dom).filter((x) => x.floorId === floorId);
  const wierszeTabel = Math.max(pom.length, stolarka.length);
  const tabelaWys =
    (wierszeTabel + 2) * WIERSZ + 2 * WIERSZ + 4 + (kreskowanie ? WIERSZE_LEGENDY * WIERSZ : 0);
  const kolejnosc: OrientacjaStrony[] =
    szerSwiata > wysSwiata ? ['pozioma', 'pionowa'] : ['pionowa', 'pozioma'];
  let wybor: { skala: Skala; arkusz: Arkusz; w: number; h: number } | null = null;
  let miesciSie = true;
  const probuj = (skala: Skala, arkusz: Arkusz, o: OrientacjaStrony) => {
    const { szerokosc, wysokosc } = ARKUSZE[arkusz];
    const [w, h] = o === 'pionowa' ? [szerokosc, wysokosc] : [wysokosc, szerokosc];
    const poleW = w - 2 * MARGINES;
    const poleH = h - 2 * MARGINES - TYTUL_WYS - TABLICZKA_WYS - tabelaWys - 3;
    const ok = szerSwiata / skala + 2 * ZAPAS <= poleW && wysSwiata / skala + 2 * ZAPAS <= poleH;
    return ok ? { skala, arkusz, w, h } : null;
  };
  for (const skala of [100, 200] as const) {
    for (const arkusz of ['A4', 'A3'] as const) {
      for (const o of kolejnosc) wybor ??= probuj(skala, arkusz, o);
    }
  }
  if (!wybor) {
    miesciSie = false;
    const { szerokosc, wysokosc } = ARKUSZE.A3;
    wybor = { skala: 200, arkusz: 'A3', w: szerokosc, h: wysokosc };
  }
  const { skala, arkusz, w: W, h: H } = wybor;

  const poleY0 = MARGINES + TYTUL_WYS;
  const poleH = H - 2 * MARGINES - TYTUL_WYS - TABLICZKA_WYS - tabelaWys - 3;
  const cx = W / 2;
  const cy = poleY0 + poleH / 2;
  const sx = (obw.min[0] + obw.max[0]) / 2;
  const sy = (obw.min[1] + obw.max[1]) / 2;
  const naPapier = (p: Punkt): Punkt => [
    cx + mmSwiataNaMmPapieru(p[0] - sx, skala),
    cy - mmSwiataNaMmPapieru(p[1] - sy, skala),
  ];
  const prym: Prymityw[] = [];
  const linia = (
    od: Punkt,
    d: Punkt,
    grubosc: number,
    kreska: readonly [number, number] | null = null,
  ) => prym.push({ rodzaj: 'linia', od, do: d, grubosc, kreska });
  const lamana = (
    punkty: readonly Punkt[],
    zamknieta: boolean,
    grubosc: number,
    kreska: readonly [number, number] | null = null,
  ) => {
    const n = zamknieta ? punkty.length : punkty.length - 1;
    for (let k = 0; k < n; k++) {
      linia(
        naPapier(punkty[k] as Punkt),
        naPapier(punkty[(k + 1) % punkty.length] as Punkt),
        grubosc,
        kreska,
      );
    }
  };
  const wielokat = (punkty: readonly Punkt[], grubosc: number, wypelnienie: number | null) =>
    prym.push({ rodzaj: 'wielokat', punkty: punkty.map(naPapier), grubosc, wypelnienie });
  const tekst = (
    t: string,
    pozycja: Punkt,
    rozmiar: number,
    kotwica: 'srodek' | 'lewo' = 'lewo',
    kat = 0,
  ) => prym.push({ rodzaj: 'tekst', tekst: t, pozycja, rozmiar, kat, kotwica });

  // Schody tej kondygnacji (stopnie, otwór) i otwór schodów z kondygnacji niżej: etykiety
  // pomieszczeń ich nie zakrywają (UX p. 18).
  const nizej = dom.floors[i - 1];
  const przeszkody = [
    ...f.stairs.flatMap((s) => {
      const g = geometriaSchodow(s, f.height + f.slab);
      return [g.otwor, ...g.stopnie.map((st) => st.wielokat)].map((w) => w.map(naDzialke));
    }),
    ...(nizej?.stairs ?? []).map((s) =>
      geometriaSchodow(s, nizej ? nizej.height + nizej.slab : 0).otwor.map(naDzialke),
    ),
  ];

  // Pomieszczenia: jasne wypełnienie i cienki obrys (otwory — słupy, pokoje w pokoju — obrysem).
  // Pełna etykieta, gdy się mieści; inaczej numer z legendą w tabeli (nigdy na schodach).
  pom.forEach((p, k) => {
    const wk = p.wielokat.map(naDzialke);
    if (widoczna('strefy')) {
      wielokat(wk, GR_CIENKA, 0.95);
      for (const o of p.otwory) lamana(o.map(naDzialke), true, GR_CIENKA);
    }
    if (!widoczna('opisy')) return;
    const podstawowe = miejsceEtykiety(wk);
    const m = miejsceEtykietyPozaPrzeszkodami(wk, przeszkody);
    const przesuniete = m.punkt[0] !== podstawowe.punkt[0] || m.punkt[1] !== podstawowe.punkt[1];
    const srednica = mmSwiataNaMmPapieru(2 * m.promien, skala);
    const pole = formatujPole(p.poleMm2);
    const srodek = naPapier(m.punkt);
    const szerNazwy = Math.max(szer(p.nazwa, T_POKOJ), szer(pole, T_POKOJ));
    // Po przesunięciu koło ma pomieścić cały prostokąt etykiety (szerokość i wysokość).
    const potrzeba = (w: number, h: number) => (przesuniete ? Math.hypot(w, h) : w) + 1;
    if (srednica >= potrzeba(szerNazwy, 2 * T_POKOJ + 1)) {
      tekst(p.nazwa, [srodek[0], srodek[1] - 1.2], T_POKOJ, 'srodek');
      tekst(pole, [srodek[0], srodek[1] + 1.4], T_POKOJ, 'srodek');
    } else if (srednica >= potrzeba(szer(String(k + 1), T_POKOJ), T_POKOJ)) {
      tekst(String(k + 1), srodek, T_POKOJ, 'srodek');
    }
  });

  // Obrys domu (ściany zewnętrzne) i otwory tej kondygnacji.
  lamana(obrysDomu, true, GR_OBRYS);
  for (const x of rd.okna) linia(naPapier(x.od), naPapier(x.do), 0.6);
  for (const x of rd.drzwi) linia(naPapier(x.od), naPapier(x.do), 0.6, [0.8, 0.5]);
  for (const l of rd.luki) lamana(lukJakoLamana(l), false, GR_CIENKA);

  // Zewnętrzne łańcuchy wymiarów (E23-09a): linia 1 — przerwy i otwory, linia 2 — cała ściana;
  // przy otworach oznaczenia stolarki (O1…, D1…) z tabeli poniżej.
  const oznaczenia = new Map(stolarka.map((x) => [x.idOtworu, x.oznaczenie]));
  const naFloor = (floor: string | undefined) => (floor ?? parterKondygnacji(dom)?.id) === floorId;
  for (const sc of widoczna('wymiary') ? scianyDomu(dom) : []) {
    const otw = sc.otwory.filter((x) => naFloor(x.otwor.floor));
    const lancuch = lancuchWymiarow(
      sc,
      otw.map((x) => ({ at: x.otwor.at, width: x.otwor.width })),
    );
    const znaczniki = znacznikiLancucha(lancuch);
    const calosc = znaczniki[znaczniki.length - 1] as number;
    if (calosc <= 0) continue;
    const pa = naPapier(sc.od);
    const pb = naPapier(sc.do);
    const dlPapieru = Math.hypot(pb[0] - pa[0], pb[1] - pa[1]);
    if (dlPapieru === 0) continue;
    // Normalna zewnętrzna na papierze (oś y odwrócona).
    const n: Punkt = [sc.normalna[0], -sc.normalna[1]];
    const wzdluz = (t: number): Punkt => [
      pa[0] + ((pb[0] - pa[0]) * t) / calosc,
      pa[1] + ((pb[1] - pa[1]) * t) / calosc,
    ];
    const przesun = (p: Punkt, d: number): Punkt => [p[0] + n[0] * d, p[1] + n[1] * d];
    let kat = (Math.atan2(pb[1] - pa[1], pb[0] - pa[0]) * 180) / Math.PI;
    if (kat > 90) kat -= 180;
    if (kat <= -90) kat += 180;
    const wymiar = (t: number[], odsuniecie: number, opisy: string[]) => {
      const pierwszy = t[0] as number;
      const ostatni = t[t.length - 1] as number;
      linia(przesun(wzdluz(pierwszy), odsuniecie), przesun(wzdluz(ostatni), odsuniecie), GR_CIENKA);
      t.forEach((tt) => {
        const p = wzdluz(tt);
        linia(przesun(p, 1.5), przesun(p, odsuniecie + 1.5), GR_CIENKA);
        const q = przesun(p, odsuniecie);
        linia([q[0] - 0.8, q[1] - 0.8], [q[0] + 0.8, q[1] + 0.8], GR_SCIANA);
      });
      opisy.forEach((opis, j) => {
        const sr = wzdluz(((t[j] as number) + (t[j + 1] as number)) / 2);
        const dl = (dlPapieru * (((t[j + 1] as number) - (t[j] as number)) / calosc)) as number;
        // Opis odcinka tylko wtedy, gdy się mieści; wymiar całkowity pokazujemy zawsze.
        if (opisy.length > 1 && dl < szer(opis, T_WYMIAR) + 1) return;
        tekst(opis, przesun(sr, odsuniecie + 1.8), T_WYMIAR, 'srodek', kat);
      });
    };
    if (lancuch.length > 1) {
      wymiar(
        znaczniki,
        ODSUNIECIE_LANCUCHA,
        lancuch.map((x) => formatujM(x)),
      );
    }
    wymiar([0, calosc], ODSUNIECIE_CALKOWITEGO, [formatujM(calosc)]);
    for (const x of otw) {
      const oznaczenie = oznaczenia.get(x.otwor.id);
      if (!oznaczenie) continue;
      const sr = wzdluz(x.otwor.at + x.otwor.width / 2);
      tekst(oznaczenie, przesun(sr, 3.4), T_OZNACZENIE, 'srodek');
    }
  }

  // Ściany działowe tej kondygnacji (pasy, przerwy na drzwi, łuki skrzydeł).
  for (const o of projekt.objects) {
    if (o.type !== 'partition' || kondygnacjaSciany(o, projekt.objects) !== floorId) continue;
    const r = rysunekObiektu(o);
    for (const p of r.pasy) wielokat(p, GR_SCIANA, 0.6);
    for (const x of r.drzwi) linia(naPapier(x.od), naPapier(x.do), 0.6, [0.8, 0.5]);
    for (const l of r.luki) lamana(lukJakoLamana(l), false, GR_CIENKA);
  }

  // Kreskowanie ścian wg rodzaju (E22-10a): kreski w układzie świata, odstęp w mm papieru.
  if (kreskowanie) {
    for (const obszar of obszaryScian(projekt, dom, floorId)) {
      const wzor = WZORY_KRESKOWANIA[obszar.rodzaj];
      for (const [a, b] of kreski(
        obszar.pierscienie,
        wzor.kat,
        ODSTEP_KRESEK[obszar.rodzaj] * skala,
      )) {
        linia(naPapier(a), naPapier(b), GR_KRESKA);
      }
    }
  }

  // Wymiary wewnętrzne pomieszczeń (E22-10a): łańcuch przy każdym boku, od lica do lica.
  if (widoczna('wymiary-wewnetrzne')) {
    const lancuchy = lancuchyWewnetrzne(
      pom.map((p) => ({ klucz: p.klucz, wielokat: p.wielokat.map(naDzialke) })),
      otworyKondygnacji(projekt, dom, floorId),
    );
    for (const l of lancuchy) {
      const pa = naPapier(l.od);
      const pb = naPapier(l.do);
      const dlPapieru = Math.hypot(pb[0] - pa[0], pb[1] - pa[1]);
      if (dlPapieru < 8) continue;
      const n: Punkt = [l.normalna[0], -l.normalna[1]];
      const t = znacznikiLancucha(l.odcinki);
      const wzdluz = (x: number): Punkt => [
        pa[0] + ((pb[0] - pa[0]) * x) / l.dlugosc,
        pa[1] + ((pb[1] - pa[1]) * x) / l.dlugosc,
      ];
      const przesun = (p: Punkt, d: number): Punkt => [p[0] + n[0] * d, p[1] + n[1] * d];
      let kat = (Math.atan2(pb[1] - pa[1], pb[0] - pa[0]) * 180) / Math.PI;
      if (kat > 90) kat -= 180;
      if (kat <= -90) kat += 180;
      const d = ODSUNIECIE_WEWNETRZNE;
      linia(przesun(pa, d), przesun(pb, d), GR_CIENKA);
      for (const x of t) {
        const p = wzdluz(x);
        const q = przesun(p, d);
        linia(przesun(p, 0.5), przesun(p, d + 1), GR_CIENKA);
        linia([q[0] - 0.8, q[1] - 0.8], [q[0] + 0.8, q[1] + 0.8], GR_SCIANA);
      }
      l.odcinki.forEach((odcinek, j) => {
        const opis = formatujM(odcinek);
        const sr = wzdluz(((t[j] as number) + (t[j + 1] as number)) / 2);
        const dl = (dlPapieru * odcinek) / l.dlugosc;
        // Opis odcinka tylko wtedy, gdy się mieści; wymiar całego boku pokazujemy zawsze.
        if (l.odcinki.length > 1 && dl < szer(opis, T_WYMIAR) + 1) return;
        tekst(opis, przesun(sr, d + 1.8), T_WYMIAR, 'srodek', kat);
      });
    }
  }

  // Meble: obrys (szarość), symbol z bryły (górne przerywane) i przód grubszą linią.
  for (const w of (widoczna('meble') && meble?.(dom, floorId)) || []) {
    wielokat(w.obrys, GR_MEBEL, 0.97);
    for (const e of w.elementy) lamana(e.wielokat, true, GR_CIENKA, e.gorny ? [1, 0.7] : null);
    linia(naPapier(w.front[0]), naPapier(w.front[1]), GR_OBRYS);
  }

  // Schody tej kondygnacji (stopnie, linia ruchu, strzałka) i otwór schodów z kondygnacji niżej.
  for (const s of f.stairs) {
    const g = geometriaSchodow(s, f.height + f.slab);
    for (const st of g.stopnie) wielokat(st.wielokat.map(naDzialke), GR_CIENKA, null);
    wielokat(g.otwor.map(naDzialke), GR_SCIANA, null);
    const l = g.linia.map(naDzialke);
    lamana(l, false, GR_SCIANA);
    const a = naPapier(l[l.length - 2] as Punkt);
    const b = naPapier(l[l.length - 1] as Punkt);
    const d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const u: Punkt = [(b[0] - a[0]) / d, (b[1] - a[1]) / d];
    const n: Punkt = [-u[1], u[0]];
    prym.push({
      rodzaj: 'wielokat',
      punkty: [
        b,
        [b[0] - u[0] * 3 + n[0] * 1.3, b[1] - u[1] * 3 + n[1] * 1.3],
        [b[0] - u[0] * 3 - n[0] * 1.3, b[1] - u[1] * 3 - n[1] * 1.3],
      ],
      grubosc: GR_CIENKA,
      wypelnienie: 0,
    });
  }
  for (const s of nizej?.stairs ?? []) {
    const g = geometriaSchodow(s, nizej ? nizej.height + nizej.slab : 0);
    lamana(g.otwor.map(naDzialke), true, GR_SCIANA, [1.5, 1]);
  }

  // Tytuł i tabela metraży.
  tekst(`Rzut: ${f.name}`, [MARGINES, MARGINES + 5], T_TYTUL);
  tekst(`Dom ${dom.id}; skala 1:${skala}; ${arkusz}`, [MARGINES, MARGINES + 10], T_TEKST);
  const yTab = H - MARGINES - TABLICZKA_WYS - tabelaWys;
  linia([MARGINES, yTab], [W - MARGINES, yTab], GR_CIENKA);
  tekst('Pomieszczenia', [MARGINES, yTab + 4], T_TEKST + 0.4);
  let suma = 0;
  pom.forEach((p, k) => {
    suma += p.poleMm2;
    tekst(`${k + 1}. ${p.nazwa}`, [MARGINES, yTab + 4 + (k + 1) * WIERSZ], T_TEKST);
    tekst(formatujPole(p.poleMm2), [MARGINES + 90, yTab + 4 + (k + 1) * WIERSZ], T_TEKST);
  });
  const yRazem = yTab + 4 + (pom.length + 1) * WIERSZ;
  tekst('Razem', [MARGINES, yRazem], T_TEKST + 0.4);
  tekst(formatujPole(suma), [MARGINES + 90, yRazem], T_TEKST + 0.4);
  zawin(DOPISEK_METRAZU, W - 2 * MARGINES, T_TEKST).forEach((wiersz, k) =>
    tekst(wiersz, [MARGINES, yTab + 4 + (wierszeTabel + 2 + k) * WIERSZ], T_TEKST),
  );

  // Legenda kreskowania (E22-10a): próbka wzoru i nazwa rodzaju ściany pod dopiskiem.
  if (kreskowanie) {
    const y0 = yTab + 4 + (wierszeTabel + 4) * WIERSZ;
    tekst('Legenda', [MARGINES, y0], T_TEKST + 0.4);
    (['nosna', 'dzialowa'] as const).forEach((rodzaj, k) => {
      const wzor = WZORY_KRESKOWANIA[rodzaj];
      const y = y0 + (k + 1) * WIERSZ;
      const [x1, y1, szerokoscProbki, wysokoscProbki] = [MARGINES, y - 2.8, 12, 3];
      const rog: Punkt[] = [
        [x1, y1],
        [x1 + szerokoscProbki, y1],
        [x1 + szerokoscProbki, y1 + wysokoscProbki],
        [x1, y1 + wysokoscProbki],
      ];
      rog.forEach((r, k) => linia(r, rog[(k + 1) % 4] as Punkt, GR_CIENKA));
      // Próbka w układzie y w górę (jak świat), potem na papier (y w dół).
      for (const [a, b] of kreski(
        [
          [
            [0, 0],
            [szerokoscProbki, 0],
            [szerokoscProbki, wysokoscProbki],
            [0, wysokoscProbki],
          ],
        ],
        wzor.kat,
        ODSTEP_KRESEK[rodzaj],
      )) {
        linia(
          [x1 + a[0], y1 + wysokoscProbki - a[1]],
          [x1 + b[0], y1 + wysokoscProbki - b[1]],
          GR_KRESKA,
        );
      }
      tekst(wzor.nazwa, [MARGINES + 16, y], T_TEKST);
    });
  }

  // Tabela stolarki tej kondygnacji (oznaczenie, rodzaj, szerokość × wysokość, kondygnacja).
  if (stolarka.length > 0) {
    const xs = MARGINES + 105;
    const kolumny = [0, 13, 28, 60].map((d) => xs + d);
    const szerKond = W - MARGINES - (kolumny[3] as number);
    ['Ozn.', 'Rodzaj', 'Szer. × wys.', 'Kondygnacja'].forEach((naglowek, c) =>
      tekst(naglowek, [kolumny[c] as number, yTab + 4], T_TEKST + 0.4),
    );
    stolarka.forEach((x, k) => {
      const y = yTab + 4 + (k + 1) * WIERSZ;
      tekst(x.oznaczenie, [kolumny[0] as number, y], T_TEKST);
      tekst(NAZWA_RODZAJU_STOLARKI[x.rodzaj], [kolumny[1] as number, y], T_TEKST);
      tekst(wymiarStolarki(x), [kolumny[2] as number, y], T_TEKST);
      tekst(przytnijTekst(x.kondygnacja, szerKond, T_TEKST), [kolumny[3] as number, y], T_TEKST);
    });
  }

  // Podziałka w prawym górnym rogu, w pasie tytułu.
  const pod = podzialkaPdf(skala);
  const x0 = W - MARGINES - pod.dlugoscPapieru - 6;
  const yp = MARGINES + 5;
  linia([x0, yp], [x0 + pod.dlugoscPapieru, yp], GR_SCIANA);
  for (let k = 0; k <= pod.przedzialy; k++) {
    const x = x0 + (pod.dlugoscPapieru * k) / pod.przedzialy;
    linia([x, yp - 1.2], [x, yp + 1.2], GR_SCIANA);
    tekst(String((pod.dlugoscMm * k) / pod.przedzialy / 1000), [x, yp + 3.2], 2, 'srodek');
  }

  return {
    strona: { szerokosc: W, wysokosc: H, prymitywy: prym, tytul: `Rzut: ${f.name}`, skala },
    skala,
    arkusz,
    miesciSie,
  };
}

/** Strony rzutów kondygnacji i uwagi (np. rzut niemieszczący się nawet w 1:200 na A3). */
export function stronyKondygnacji(
  projekt: Projekt,
  zakres: ZakresKondygnacji,
  aktywna: string | null,
  meble?: MebleKondygnacji,
  opcje?: OpcjeRzutuPdf,
): { strony: StronaRaportu[]; uwagi: string[] } {
  const strony: StronaRaportu[] = [];
  const uwagi: string[] = [];
  for (const { dom, floorId } of kondygnacjeDoRzutu(projekt, zakres, aktywna)) {
    const s = stronaKondygnacji(projekt, dom, floorId, meble, opcje);
    if (!s) continue;
    strony.push(s.strona);
    if (!s.miesciSie) {
      uwagi.push(`Rzut kondygnacji „${floorId}” nie mieści się w skali 1:200 na arkuszu A3.`);
    }
  }
  return { strony, uwagi };
}
