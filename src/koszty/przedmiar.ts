import type { Punkt } from '@/geometria/odcinki';
import { roznicaWielokatow } from '@/geometria/obszary';
import { poleObszaru } from '@/geometria/strefy';
import { liniaWewnetrzna, obwod, pole } from '@/geometria/wielokat';
import { kondygnacjaSciany, zgodnoscWysokosci } from '@/projekt/kondygnacje';
import { dlugoscOgrodzenia, poleRzutu, type ObiektTypu } from '@/projekt/obiekty';
import { obrysLokalny } from '@/projekt/obrys';
import { obrysOkapu, polacieDachu, wysokoscPolaci } from '@/projekt/dach';
import { DOMYSLNY_OTWOR } from '@/projekt/otwory';
import type { Obiekt, Projekt } from '@/projekt/schemat';
import { WYSOKOSC_DRZWI_WEWNETRZNYCH } from '@/projekt/scianyDzialowe';
import { pozycjaMebla, type KatalogMebli } from '@/wnetrza/katalogMebli';
import { zestawienieMebli } from '@/wnetrza/kolizjeMebli';
import { geometriaSchodow } from '@/wnetrza/schody';
import { przedmiarKondygnacji } from '@/wnetrza/powierzchnie';
import {
  formatujMiare,
  mm2NaM2,
  mm3NaM3,
  mmNaMetry,
  wDol,
  type Miara,
  type RodzajElementu,
} from './jednostki';

/**
 * Przedmiar z modelu (E17-01c, ADR-042): ilości elementów projektu w mm, mm², mm³ i sztukach.
 * Nie jest zapisywany w projekcie — liczy się go z modelu przy każdym wywołaniu.
 *
 * Przedmiar jest wskaźnikowy (m² ściany, m³ betonu), nie materiałowy. Wszystkie ilości to
 * liczby całkowite zaokrąglane w dół (jak powierzchnie w ADR-039); ułamki występują tylko
 * w obliczeniach pośrednich. Sumy są sumami zaokrąglonych składników.
 *
 * Geometrię liczymy w układzie lokalnym budynku (obrys, połacie), więc przesunięcie i obrót
 * projektu niczego nie zmieniają. Pozycje o zerowej ilości głównej nie powstają.
 */

/** Założenia przedmiaru (`dane/ceny/zalozenia.json`, nadpisywalne w `costs.foundation`). */
export interface ZalozeniaPrzedmiaru {
  /** Szerokość i wysokość ławy fundamentowej (mm). */
  lawaSzerokoscMm: number;
  lawaWysokoscMm: number;
  /** Grubość i wysokość ściany fundamentowej (mm). */
  scianaFundamentowaGruboscMm: number;
  scianaFundamentowaWysokoscMm: number;
  /** Grubość ścian zewnętrznych garażu i budynku gospodarczego (dom ma `wallThickness`). */
  gruboscScianBudynkowMm: number;
}

/** Pola cennika, po których pozycja przedmiaru jest dopasowywana do pozycji cennika. */
export interface DopasowaniePozycji {
  wykonczenie?: string;
  catalogId?: string;
  kategoria?: string;
  rodzajOtworu?: 'window' | 'door';
}

export type MiaryPozycji = Partial<Record<Miara, number>>;

export interface PozycjaPrzedmiaru {
  /** Stabilny: `<obiektId>/<element>[/<floorId>][/<wykonczenie|catalogId|kategoria>]`. */
  klucz: string;
  element: RodzajElementu;
  obiektId: string;
  floorId?: string;
  dopasowanie: DopasowaniePozycji;
  miary: MiaryPozycji;
  /** Rachunek po polsku (skąd się wzięła ilość). */
  opis: string;
  ostrzezenia: string[];
}

type Dom = ObiektTypu<'house'>;
type Budynek = Extract<Obiekt, { walls: unknown }>;
type ObiektZDachem = Extract<Obiekt, { roof: unknown }>;

const nowa = (
  obiekt: { id: string },
  element: RodzajElementu,
  sciezka: string[],
  miary: MiaryPozycji,
  opis: string,
  opcje: { floorId?: string; dopasowanie?: DopasowaniePozycji; ostrzezenia?: string[] } = {},
): PozycjaPrzedmiaru => ({
  klucz: [obiekt.id, element, ...sciezka].join('/'),
  element,
  obiektId: obiekt.id,
  ...(opcje.floorId === undefined ? {} : { floorId: opcje.floorId }),
  dopasowanie: opcje.dopasowanie ?? {},
  miary,
  opis,
  ostrzezenia: opcje.ostrzezenia ?? [],
});

/** Wymiary otworu z wartościami domyślnymi sceny (`DOMYSLNY_OTWOR`). */
const poleOtworu = (o: { kind: 'window' | 'door'; width: number; height?: number | undefined }) =>
  o.width * (o.height ?? DOMYSLNY_OTWOR[o.kind].height ?? 0);

const nazwaKondygnacji = (dom: Dom, floorId: string) =>
  dom.floors.find((f) => f.id === floorId)?.name ?? floorId;

/** Grubość ścian zewnętrznych budynku. */
const grubosc = (b: Budynek, z: ZalozeniaPrzedmiaru) =>
  b.type === 'house' ? b.wallThickness : z.gruboscScianBudynkowMm;

/** Odcinek ściany zewnętrznej: kondygnacja (domu) albo cały budynek (garaż, gospodarczy). */
interface Odcinek {
  floorId?: string;
  nazwa: string;
  wysokosc: number;
}

/** Kondygnacje ze ścianami zewnętrznymi: bez poddasza (ściany poddasza to szczyty pod dachem). */
function odcinkiScian(b: Budynek): { odcinki: Odcinek[]; ostrzezenia: string[] } {
  if (b.type !== 'house')
    return { odcinki: [{ nazwa: 'cały budynek', wysokosc: b.height }], ostrzezenia: [] };
  const odcinki = b.floors
    .filter((f) => f.kind !== 'attic')
    .map((f) => ({ floorId: f.id, nazwa: f.name, wysokosc: f.height + f.slab }));
  const z = zgodnoscWysokosci(b);
  const ostrzezenia = z.zgodna
    ? []
    : [
        `Wysokość ścian domu (${mmNaMetry(z.wysokoscScian)}) różni się od sumy kondygnacji (${mmNaMetry(z.sumaKondygnacji)}) — ściany liczone z kondygnacji`,
      ];
  return { odcinki, ostrzezenia };
}

function fundament(b: Budynek, z: ZalozeniaPrzedmiaru): PozycjaPrzedmiaru[] {
  const obwodMm = obwod(obrysLokalny(b));
  const przekroj =
    z.lawaSzerokoscMm * z.lawaWysokoscMm +
    z.scianaFundamentowaGruboscMm * z.scianaFundamentowaWysokoscMm;
  const objetosc = wDol(obwodMm * przekroj);
  if (objetosc <= 0) return [];
  return [
    nowa(
      b,
      'fundament',
      [],
      { objetoscMm3: objetosc, dlugoscMm: wDol(obwodMm) },
      `Obwód ${mmNaMetry(wDol(obwodMm))} × przekrój ławy i ściany fundamentowej ${przekroj} mm² = ${mm3NaM3(objetosc)}`,
    ),
  ];
}

function scianyZewnetrzne(b: Budynek, z: ZalozeniaPrzedmiaru): PozycjaPrzedmiaru[] {
  const obwodMm = obwod(obrysLokalny(b));
  const t = grubosc(b, z);
  const { odcinki, ostrzezenia } = odcinkiScian(b);
  return odcinki.flatMap((s, i) => {
    const otwory = b.walls
      .flatMap((w) => w.openings)
      .filter((o) => (o.floor ?? undefined) === s.floorId);
    const otworyMm2 = otwory.reduce((suma, o) => suma + poleOtworu(o), 0);
    const brutto = wDol(obwodMm * s.wysokosc);
    const netto = Math.max(0, brutto - otworyMm2);
    if (netto <= 0) return [];
    const opis = `Obwód ${mmNaMetry(wDol(obwodMm))} × wysokość ${mmNaMetry(s.wysokosc)} = ${mm2NaM2(brutto)}, minus otwory ${mm2NaM2(otworyMm2)}, grubość ${t} mm`;
    return [
      nowa(
        b,
        'sciany-zewnetrzne',
        s.floorId === undefined ? [] : [s.floorId],
        { poleMm2: netto, objetoscMm3: netto * t, dlugoscMm: wDol(obwodMm) },
        `${s.nazwa}: ${opis}`,
        {
          ...(s.floorId === undefined ? {} : { floorId: s.floorId }),
          ostrzezenia: i === 0 ? ostrzezenia : [],
        },
      ),
    ];
  });
}

/**
 * Pole ścian szczytowych (mm², liczba rzeczywista): ponad `height` budynku, pod płaszczyznami
 * połaci, wzdłuż ścian obrysu. Płaszczyzny połaci biorą się z `wysokoscPolaci`; wzdłuż ściany
 * dach to minimum płaszczyzn (dolna obwiednia — odcinkami liniowa), więc całkujemy ją dokładnie.
 */
function polePodDachem(b: Budynek): number {
  const obrys = obrysLokalny(b);
  const spadki = [
    ...new Set(
      polacieDachu(b)
        .map((p) => p.spadek)
        .filter((s): s is number => s !== null),
    ),
  ];
  if (b.roof.type === 'flat' || spadki.length === 0) return 0;
  let suma = 0;
  obrys.forEach((a, k) => {
    const c = obrys[(k + 1) % obrys.length] as Punkt;
    const dl = Math.hypot(c[0] - a[0], c[1] - a[1]);
    const ponad = (s: number, p: Punkt) => wysokoscPolaci(b, { spadek: s }, p) - b.height;
    const g = spadki.map((s) => ponad(s, a));
    const h = spadki.map((s) => ponad(s, c));
    const ts = new Set([0, 1]);
    spadki.forEach((_, i) =>
      spadki.forEach((_, j) => {
        const mian = (h[i] as number) - (g[i] as number) - ((h[j] as number) - (g[j] as number));
        if (j <= i || Math.abs(mian) < 1e-12) return;
        const t = ((g[j] as number) - (g[i] as number)) / mian;
        if (t > 0 && t < 1) ts.add(t);
      }),
    );
    const t = [...ts].sort((x, y) => x - y);
    const wysokosc = (u: number) =>
      Math.max(
        0,
        Math.min(
          ...spadki.map((_, i) => (g[i] as number) + ((h[i] as number) - (g[i] as number)) * u),
        ),
      );
    for (let m = 0; m + 1 < t.length; m++) {
      const [u0, u1] = [t[m] as number, t[m + 1] as number];
      suma += (dl * (u1 - u0) * (wysokosc(u0) + wysokosc(u1))) / 2;
    }
  });
  return suma;
}

function scianySzczytowe(b: Budynek, z: ZalozeniaPrzedmiaru): PozycjaPrzedmiaru[] {
  const polePole = wDol(polePodDachem(b));
  if (polePole <= 0) return [];
  const t = grubosc(b, z);
  return [
    nowa(
      b,
      'sciany-szczytowe',
      [],
      { poleMm2: polePole, objetoscMm3: polePole * t },
      `Ściany pod połaciami dachu (${b.roof.type}, nachylenie ${b.roof.pitch / 100}°): ${mm2NaM2(polePole)}, grubość ${t} mm`,
    ),
  ];
}

/** Okna i drzwi zewnętrzne (budynek) per kondygnacja: sztuki i pole. */
function otworyZewnetrzne(b: Budynek): PozycjaPrzedmiaru[] {
  const grupy = new Map<
    string,
    { floorId: string | undefined; rodzaj: 'window' | 'door'; szt: number; pole: number }
  >();
  for (const w of b.walls) {
    for (const o of w.openings) {
      const k = `${o.floor ?? ''}|${o.kind}`;
      const g = grupy.get(k) ?? { floorId: o.floor, rodzaj: o.kind, szt: 0, pole: 0 };
      g.szt++;
      g.pole += poleOtworu(o);
      grupy.set(k, g);
    }
  }
  return [...grupy.values()].map((g) => {
    const dom = b.type === 'house' ? b : undefined;
    const gdzie = dom && g.floorId !== undefined ? `, ${nazwaKondygnacji(dom, g.floorId)}` : '';
    const element = g.rodzaj === 'window' ? 'okna' : 'drzwi-zewnetrzne';
    return nowa(
      b,
      element,
      g.floorId === undefined ? [] : [g.floorId],
      { sztuki: g.szt, poleMm2: g.pole },
      `${g.szt} szt. (${g.rodzaj === 'window' ? 'okna' : 'drzwi zewnętrzne'}${gdzie}), razem ${mm2NaM2(g.pole)}`,
      {
        ...(g.floorId === undefined ? {} : { floorId: g.floorId }),
        dopasowanie: { rodzajOtworu: g.rodzaj },
      },
    );
  });
}

/** Strop nad kondygnacją, nad którą jest kolejna: płyta w obrysie wewnętrznym bez otworów schodów. */
function stropy(dom: Dom): PozycjaPrzedmiaru[] {
  const wewn = liniaWewnetrzna(obrysLokalny(dom), dom.wallThickness);
  if (!wewn) return [];
  return dom.floors.flatMap((f, i) => {
    if (i + 1 >= dom.floors.length || f.slab <= 0) return [];
    const otwory = f.stairs.map((s) => geometriaSchodow(s, f.height + f.slab).otwor);
    const plyta = wDol(poleObszaru(roznicaWielokatow(wewn, otwory)));
    if (plyta <= 0) return [];
    return [
      nowa(
        dom,
        'strop',
        [f.id],
        { poleMm2: plyta, objetoscMm3: plyta * f.slab },
        `Strop nad kondygnacją „${f.name}”: obrys wewnętrzny minus ${otwory.length} otw. schodów = ${mm2NaM2(plyta)}, grubość ${f.slab} mm`,
        { floorId: f.id },
      ),
    ];
  });
}

/** Dach i okna dachowe obiektu z dachem. */
function dach(o: ObiektZDachem): PozycjaPrzedmiaru[] {
  const plaski = o.roof.type === 'flat';
  const cos = Math.cos(((o.roof.pitch / 100) * Math.PI) / 180);
  const naPolac = (rzut: number) => wDol(plaski ? rzut : rzut / cos);
  const polacie = polacieDachu(o);
  const brutto = polacie.reduce((s, p) => s + naPolac(pole(p.lokalnie)), 0);
  const okna = o.roof.windows.map((w) => naPolac(w.size[0] * w.size[1]));
  const oknaMm2 = okna.reduce((s, x) => s + x, 0);
  const netto = Math.max(0, brutto - oknaMm2);
  const okapy = polacie.flatMap((p) => (p.okap ? [p.okap] : []));
  const okap = wDol(
    okapy.length > 0
      ? okapy.reduce((s, [a, c]) => s + Math.hypot(c[0] - a[0], c[1] - a[1]), 0)
      : obwod(obrysOkapu(o)),
  );
  const wynik: PozycjaPrzedmiaru[] = [];
  if (netto > 0) {
    wynik.push(
      nowa(
        o,
        'dach',
        [],
        { poleMm2: netto, dlugoscMm: okap },
        `Dach (${o.roof.type}, nachylenie ${o.roof.pitch / 100}°): połacie ${mm2NaM2(brutto)} minus okna dachowe ${mm2NaM2(oknaMm2)}, okap ${mmNaMetry(okap)}`,
      ),
    );
  }
  if (okna.length > 0) {
    wynik.push(
      nowa(
        o,
        'okna-dachowe',
        [],
        { sztuki: okna.length, poleMm2: oknaMm2 },
        `${okna.length} szt., razem ${mm2NaM2(oknaMm2)}`,
      ),
    );
  }
  return wynik;
}

/** Ściany działowe i drzwi wewnętrzne, grupowane per kondygnacja domu (albo osobno ściana „luźna”). */
function scianyDzialowe(projekt: Projekt): PozycjaPrzedmiaru[] {
  const domy = projekt.objects.filter((o): o is Dom => o.type === 'house');
  const grupy = new Map<
    string,
    {
      obiekt: { id: string };
      floorId: string | undefined;
      nazwa: string;
      pole: number;
      dl: number;
      drzwi: number;
      drzwiMm2: number;
    }
  >();
  for (const s of projekt.objects) {
    if (s.type !== 'partition') continue;
    const floorId = kondygnacjaSciany(s, projekt.objects) ?? undefined;
    const dom = domy.find((d) => d.floors.some((f) => f.id === floorId));
    const obiekt = dom ?? s;
    const klucz = dom ? `${dom.id}/${floorId}` : s.id;
    const g = grupy.get(klucz) ?? {
      obiekt,
      floorId: dom ? floorId : undefined,
      nazwa: dom && floorId !== undefined ? nazwaKondygnacji(dom, floorId) : `ściana „${s.id}”`,
      pole: 0,
      dl: 0,
      drzwi: 0,
      drzwiMm2: 0,
    };
    const dl = dlugoscOgrodzenia(s);
    const wysDrzwi = Math.min(WYSOKOSC_DRZWI_WEWNETRZNYCH, s.height);
    const drzwiMm2 = s.doors.reduce((suma, d) => suma + d.width * wysDrzwi, 0);
    g.dl += wDol(dl);
    g.pole += Math.max(0, wDol(dl * s.height) - drzwiMm2);
    g.drzwi += s.doors.length;
    g.drzwiMm2 += drzwiMm2;
    grupy.set(klucz, g);
  }
  return [...grupy.values()].flatMap((g) => {
    const opcje = g.floorId === undefined ? {} : { floorId: g.floorId };
    const sciezka = g.floorId === undefined ? [] : [g.floorId];
    const wynik: PozycjaPrzedmiaru[] = [];
    if (g.pole > 0) {
      wynik.push(
        nowa(
          g.obiekt,
          'sciany-dzialowe',
          sciezka,
          { poleMm2: g.pole, dlugoscMm: g.dl },
          `${g.nazwa}: ściany działowe ${mmNaMetry(g.dl)}, pole netto (jedna strona, bez drzwi) ${mm2NaM2(g.pole)}`,
          opcje,
        ),
      );
    }
    if (g.drzwi > 0) {
      wynik.push(
        nowa(
          g.obiekt,
          'drzwi-wewnetrzne',
          sciezka,
          { sztuki: g.drzwi, poleMm2: g.drzwiMm2 },
          `${g.nazwa}: ${g.drzwi} szt. drzwi wewnętrznych, razem ${mm2NaM2(g.drzwiMm2)}`,
          { ...opcje, dopasowanie: { rodzajOtworu: 'door' } },
        ),
      );
    }
    return wynik;
  });
}

/** Schody kondygnacji. */
function schody(dom: Dom): PozycjaPrzedmiaru[] {
  return dom.floors.flatMap((f) =>
    f.stairs.length === 0
      ? []
      : [
          nowa(
            dom,
            'schody',
            [f.id],
            { sztuki: f.stairs.length },
            `${f.name}: ${f.stairs.length} szt. (${f.stairs.map((s) => `${s.risers} podniesień`).join(', ')})`,
            { floorId: f.id },
          ),
        ],
  );
}

/** Posadzki, sufity i ściany wewnętrzne per kondygnacja i wykończenie (`przedmiarKondygnacji`). */
function wykonczenia(projekt: Projekt, dom: Dom): PozycjaPrzedmiaru[] {
  const wynik: PozycjaPrzedmiaru[] = [];
  const powierzchnie = [
    ['floor', 'posadzka', 'posadzkaMm2'],
    ['ceiling', 'sufit', 'sufitMm2'],
    ['wall', 'sciany-wewnetrzne', 'scianyMm2'],
  ] as const;
  for (const f of dom.floors) {
    const przedmiar = przedmiarKondygnacji(projekt, dom.id, f.id);
    for (const [pw, element, pole] of powierzchnie) {
      const grupy = new Map<string, { mm2: number; ostrzezenia: Set<string> }>();
      for (const p of przedmiar.pomieszczenia) {
        const w = p.wykonczenia[pw];
        const id = w.pozycja?.id ?? 'nieznane';
        const g = grupy.get(id) ?? { mm2: 0, ostrzezenia: new Set<string>() };
        g.mm2 += p[pole];
        if (w.ostrzezenie) g.ostrzezenia.add(w.ostrzezenie);
        if (!w.pozycja)
          g.ostrzezenia.add('Nieznany materiał wykończenia — pozycja bez dopasowania');
        grupy.set(id, g);
      }
      for (const [id, g] of grupy) {
        if (g.mm2 <= 0) continue;
        wynik.push(
          nowa(
            dom,
            element,
            [f.id, id],
            { poleMm2: g.mm2 },
            `${f.name}: ${mm2NaM2(g.mm2)} (wykończenie „${id}”)`,
            { floorId: f.id, dopasowanie: { wykonczenie: id }, ostrzezenia: [...g.ostrzezenia] },
          ),
        );
      }
    }
  }
  return wynik;
}

/** Meble domu per `catalogId` (`zestawienieMebli`); bez katalogu albo spoza katalogu — z ostrzeżeniem. */
function meble(projekt: Projekt, dom: Dom, katalog: KatalogMebli | null): PozycjaPrzedmiaru[] {
  const wZakresie: Projekt = {
    ...projekt,
    objects: projekt.objects.filter((o) => o === dom || o.type === 'partition'),
  };
  const puste: KatalogMebli = { opis: '', pozycje: [] };
  return zestawienieMebli(wZakresie, katalog ?? puste).map((m) => {
    const poz = katalog ? pozycjaMebla(katalog, m.catalogId) : undefined;
    const ostrzezenia = katalog
      ? poz
        ? []
        : [`Mebel „${m.catalogId}” spoza katalogu — bez kategorii`]
      : ['Brak katalogu mebli — dopasowanie tylko po identyfikatorze'];
    return nowa(dom, 'mebel', [m.catalogId], { sztuki: m.liczba }, `${m.nazwa}: ${m.liczba} szt.`, {
      dopasowanie: { catalogId: m.catalogId, ...(poz ? { kategoria: poz.kategoria } : {}) },
      ostrzezenia,
    });
  });
}

/** Ogrodzenie (długość bez bram i furtek) i bramy/furtki per rodzaj. */
function ogrodzenie(o: ObiektTypu<'fence'>): PozycjaPrzedmiaru[] {
  const dl = wDol(dlugoscOgrodzenia(o));
  const wynik: PozycjaPrzedmiaru[] = [];
  const przerwy = o.gates.reduce((s, b) => s + b.width, 0);
  const pelne = Math.max(0, dl - przerwy);
  if (pelne > 0) {
    wynik.push(
      nowa(
        o,
        'ogrodzenie',
        [],
        { dlugoscMm: pelne },
        `Linia ${mmNaMetry(dl)} minus bramy i furtki ${mmNaMetry(przerwy)}, wysokość ${mmNaMetry(o.height)}`,
      ),
    );
  }
  for (const rodzaj of ['gate', 'wicket'] as const) {
    const brama = o.gates.filter((b) => b.kind === rodzaj);
    if (brama.length === 0) continue;
    const szer = brama.reduce((s, b) => s + b.width, 0);
    wynik.push(
      nowa(
        o,
        'brama-furtka',
        [rodzaj],
        { sztuki: brama.length, dlugoscMm: szer },
        `${brama.length} szt. (${rodzaj === 'gate' ? 'brama' : 'furtka'}), szerokość razem ${mmNaMetry(szer)}`,
        { dopasowanie: { kategoria: rodzaj } },
      ),
    );
  }
  return wynik;
}

/** Podjazd, taras, miejsce postojowe: pole rzutu. */
function nawierzchnia(o: ObiektTypu<'terrace' | 'driveway' | 'parking'>): PozycjaPrzedmiaru[] {
  const mm2 = wDol(poleRzutu(o));
  return mm2 <= 0
    ? []
    : [
        nowa(o, 'nawierzchnia', [], { poleMm2: mm2 }, `Rzut ${mm2NaM2(mm2)} (${o.type})`, {
          dopasowanie: { kategoria: o.type },
        }),
      ];
}

/** Szambo, studnia, wiata, altana, drzewo, krzew: sztuka. */
function obiekt(o: Obiekt): PozycjaPrzedmiaru[] {
  const kind = 'kind' in o ? `-${o.kind}` : '';
  return [
    nowa(o, 'obiekt', [], { sztuki: 1 }, `1 szt. (${o.type}${kind})`, {
      dopasowanie: { kategoria: `${o.type}${kind}` },
    }),
  ];
}

const BUDYNKI = new Set(['house', 'garage', 'outbuilding']);
const BEZ_ELEMENTU_OBIEKTU = new Set([
  'house',
  'garage',
  'outbuilding',
  'terrace',
  'driveway',
  'parking',
  'fence',
  'partition',
]);

/**
 * Przedmiar projektu z modelu (ADR-042). `katalog` — katalog mebli (`null` — bez niego meble
 * liczone po `catalogId` z ostrzeżeniem); `zalozenia` — wymiary fundamentu i ścian budynków
 * bez pola grubości. Kolejność: obiekty w kolejności projektu, w obiekcie elementy od dołu
 * do góry; ściany działowe i drzwi wewnętrzne na końcu.
 */
export function przedmiar(
  projekt: Projekt,
  katalog: KatalogMebli | null,
  zalozenia: ZalozeniaPrzedmiaru,
): PozycjaPrzedmiaru[] {
  const wynik: PozycjaPrzedmiaru[] = [];
  for (const o of projekt.objects) {
    if (BUDYNKI.has(o.type)) {
      const b = o as Budynek;
      wynik.push(
        ...fundament(b, zalozenia),
        ...scianyZewnetrzne(b, zalozenia),
        ...scianySzczytowe(b, zalozenia),
        ...otworyZewnetrzne(b),
      );
      if (b.type === 'house') {
        wynik.push(
          ...stropy(b),
          ...schody(b),
          ...wykonczenia(projekt, b),
          ...meble(projekt, b, katalog),
        );
      }
    }
    if ('roof' in o) wynik.push(...dach(o));
    if (o.type === 'fence') wynik.push(...ogrodzenie(o));
    if (o.type === 'terrace' || o.type === 'driveway' || o.type === 'parking') {
      wynik.push(...nawierzchnia(o));
    }
    if (!BEZ_ELEMENTU_OBIEKTU.has(o.type)) wynik.push(...obiekt(o));
  }
  wynik.push(...scianyDzialowe(projekt));
  return wynik;
}

/** Suma miary `miara` po pozycjach danego elementu (do testów i podsumowań). */
export function sumaMiary(
  pozycje: readonly PozycjaPrzedmiaru[],
  element: RodzajElementu,
  miara: Miara,
): number {
  return pozycje
    .filter((p) => p.element === element)
    .reduce((s, p) => s + (p.miary[miara] ?? 0), 0);
}

/** Wiersz tabeli: główna miara pozycji w czytelnej postaci (m, m², m³, szt.). */
export function opisIlosci(p: PozycjaPrzedmiaru): string {
  return (Object.keys(p.miary) as Miara[])
    .map((m) => formatujMiare(m, p.miary[m] as number))
    .join(', ');
}
