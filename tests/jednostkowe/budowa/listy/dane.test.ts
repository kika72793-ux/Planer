import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import lista from '@reguly-dane/lista-kontrolna.json';
import kc from '@reguly-dane/KC.json';
import pb from '@reguly-dane/PB-procedury.json';
import pit from '@reguly-dane/PIT-ulgi.json';
import wt from '@reguly-dane/WT-2024.json';
import surowyProces from '@dane/budowa/proces.json';
import {
  bledyIndeksu,
  bledyListy,
  bledyZbioruList,
  schematIndeksuList,
  schematListyEtapu,
  schematPunktu,
  wczytajIndeksList,
  wczytajListeEtapu,
  wczytajWszystkieListy,
  type IndeksList,
  type ZrodlaList,
  type ListaEtapu,
  type PunktListy,
} from '@/budowa/listy';
import { schematProcesu } from '@/budowa/proces';

const KAT = 'dane/budowa/listy/';
const json = (sciezka: string): unknown =>
  JSON.parse(readFileSync(new URL(`../../../../${sciezka}`, import.meta.url), 'utf8'));

const proces = schematProcesu.parse(surowyProces);
const indeks: IndeksList = schematIndeksuList.parse(json(`${KAT}indeks.json`));
const listy: ListaEtapu[] = indeks.etapy.map((e) =>
  schematListyEtapu.parse(json(`${KAT}${e.id}.json`)),
);
const punkty: PunktListy[] = listy.flatMap((l) => l.punkty);
/** Źródła jak w aplikacji: osobny import na plik etapu (wstrzykiwane do warstwy czystej). */
const zrodla: ZrodlaList = Object.fromEntries(
  indeks.etapy.map((e) => [e.id, () => import(`../../../../dane/budowa/listy/${e.id}.json`)]),
);
const lista_ = (etap: string): ListaEtapu => listy.find((l) => l.etap === etap) as ListaEtapu;

/** Kontrakt: id punktów są trwałe (stan użytkownika odwołuje się do nich) — nie usuwamy, najwyżej `wycofany`. */
const ID_KONTRAKT = [
  'fin-budzet-calkowity',
  'fin-rezerwa',
  'fin-zdolnosc-kredytowa',
  'fin-wklad-wlasny',
  'fin-decyzja-kredyt',
  'fin-kosztorys-przed-startem',
  'fin-oplaty-dokumenty',
  'fin-kosztorys-bankowy',
  'fin-transze-etapy',
  'fin-dowody-transzy',
  'fin-inspekcja-banku',
  'fin-rata-od-pierwszej-transzy',
  'fin-operat',
  'fin-ubezpieczenie-budowy',
  'fin-ulgi-dotacje',
  'fin-dotacje-programy',
  'dz-ocena-dzialki',
  'dz-ksiega-wieczysta',
  'dz-wypis-wyrys-mpzp',
  'dz-odleglosci',
  'dz-mapa-projektowa',
  'dz-geotechnika',
  'dz-warunki-przylaczenia',
  'dz-uzgodnienia-sasiedzi',
  'pr-projekt-budowlany',
  'pr-wybor-projektanta',
  'pr-koncepcja',
  'pr-uzgodnienia',
  'pr-projekt-wykonawczy',
  'pr-kosztorys-budzet',
  'pr-wyk-rejestry',
  'pr-wyk-oc',
  'pr-wyk-referencje',
  'pr-wyk-oferty',
  'pr-umowa-zakres',
  'pr-umowa-terminy-harmonogram',
  'pr-umowa-platnosci',
  'pr-umowa-odbiory-wady',
  'pr-umowa-kary',
  'pr-umowa-podwykonawcy',
  'pr-umowa-aneksy',
  'pz-prawo-do-rozpoczecia',
  'pz-kierownik-wybor',
  'pz-oswiadczenie-prawo-nieruchomosc',
  'pz-zgloszenie',
  'pz-wniosek-pozwolenie',
  'pz-procedura-dom',
  'pz-dostepnosc-do-odbioru-urzedu',
  'pz-zmiany-projektu',
  'pl-zawiadomienie-rozpoczecie',
  'pl-dziennik-zalozenie',
  'pl-wytyczenie',
  'pl-ogrodzenie-tablica',
  'pl-zasilanie-budowy',
  'pl-humus-niwelacja',
  'pl-woda-kanalizacja',
  'pl-prad',
  'pl-gaz',
  'pl-rozbudowa-sieci',
  'sz-podloze-gruntowe',
  'sz-wytyczenie-zgodnosc',
  'sz-szalunki',
  'sz-zbrojenie-uklad',
  'sz-zbrojenie-stal-dostawa',
  'sz-zbrojenie-otulina',
  'sz-zbrojenie-startery',
  'sz-zbrojenie-czystosc',
  'sz-uziom-polaczenie',
  'sz-uziom-protokol',
  'sz-sciany-fundamentowe-wymiary',
  'sz-izolacja-przeciwwilgociowa',
  'sz-kanalizacja-spadki',
  'sz-wloty-zabezpieczone',
  'sz-decyzja-przepusty',
  'sz-peszle-przepusty',
  'sz-beton-dokumenty-dostawy',
  'sz-zasypka-po-odbiorze',
  'sz-odbior-wpis-dziennik',
  'sso-mury-parteru-pion',
  'sso-mury-materialy-dostawa',
  'sso-murowanie-pogoda-przerwy',
  'sso-nadproza-odbior',
  'sso-mury-pietra-wiazanie',
  'sso-strop-podpory-szalunek',
  'sso-strop-zbrojenie-odbior',
  'sso-wieniec-zbrojenie-odbior',
  'sso-strop-instalacje-przed-betonem',
  'sso-decyzja-przepusty-strop',
  'sso-pielegnacja-betonu-przerwy',
  'sso-decyzja-schody',
  'sso-schody-zbrojenie-odbior',
  'sso-decyzja-wentylacja-kominy',
  'sso-decyzja-kominek',
  'sso-kominy-odbior',
  'sso-dostep-do-kominow',
  'sso-strop-nad-pietrem-odbior',
  'sso-wpisy-dziennik',
  'da-decyzja-stolarka',
  'da-stolarka-pomiar-otworow',
  'da-wiezba-odbior',
  'da-wiezba-dokumenty-drewna',
  'da-decyzja-pokrycie',
  'da-decyzja-okna-dachowe',
  'da-decyzja-ocieplenie-poddasza',
  'da-membrana-odbior',
  'da-latowanie-odbior',
  'da-wymiany-okna-kominy',
  'da-odbior-pokrycia',
  'da-obrobki-przed-pokryciem',
  'da-pokrycie-pogoda-przerwy',
  'da-rynny-spadek-odplyw',
  'da-decyzja-deszczowka',
  'da-okna-dachowe-montaz',
  'da-wpisy-dziennik',
  'ssz-okna-dostawa',
  'ssz-okna-w-warstwie-izolacji',
  'ssz-okna-pion-poziom',
  'ssz-decyzja-rolety',
  'ssz-drzwi-prog-izolacja',
  'ssz-decyzja-drzwi-zamki',
  'ssz-decyzja-brama-garazowa',
  'ssz-brama-garazowa-montaz',
  'ssz-zabezpieczenie-otworow',
  'ssz-wentylacja-budowy-schniecie',
  'ssz-odbior-przeglad',
  'ssz-wpis-odbior',
  'in-decyzja-gniazda-laczniki',
  'in-decyzja-oswietlenie',
  'in-decyzja-punkty-wody',
  'in-decyzja-odplywy',
  'in-decyzja-lan-tv-alarm',
  'in-decyzja-podlogowka',
  'in-decyzja-zrodlo-ciepla',
  'in-decyzja-rekuperacja-trasy',
  'in-kanalizacja-odbior',
  'in-woda-proba',
  'in-woda-izolacja-rur',
  'in-elektryka-trasy',
  'in-wyrownanie-ochrona',
  'in-elektryka-pomiary',
  'in-co-proba',
  'in-podlogowka-odbior',
  'in-zrodlo-ciepla-montaz',
  'in-przewody-spalinowe-odbior',
  'in-gaz-proba',
  'in-wentylacja-kanaly-odbior',
  'in-wentylacja-regulacja',
  'in-kominek-a-rekuperacja',
  'in-teletechnika-odbior',
  'in-protokoly-prob',
  'in-plan-tras-zdjecia',
  'tw-wilgotnosc-wylewki',
  'tw-sciany-dzialowe-odbior',
  'tw-sciany-dzialowe-akustyka',
  'tw-tynki-przygotowanie',
  'tw-tynki-instalacje-przed',
  'tw-tynki-odbior',
  'tw-tynki-schniecie',
  'tw-decyzja-posadzki-grubosc',
  'tw-wylewki-izolacje-przed',
  'tw-wylewki-wykonanie',
  'tw-wylewki-wygrzewanie',
  'tw-docieplenie-poddasza-odbior',
  'el-odbior-ocieplenia',
  'el-system-dokumenty',
  'el-cokol-izolacja',
  'el-decyzja-kolor-tynk',
  'el-tynk-warunki',
  'el-tynk-odbior',
  'el-obrobki-okna-ocieplenie',
  'el-parapety-montaz',
  'el-cokol-wykonczenie',
  'el-rusztowanie-zdjecia',
  'wy-odbior-lazienki',
  'wy-decyzja-plytki-uklad',
  'wy-plytki-odbior',
  'wy-gladzie-przygotowanie',
  'wy-gladzie-odbior',
  'wy-malowanie-odbior',
  'wy-posadzki-warunki',
  'wy-posadzki-odbior',
  'wy-drzwi-wew-montaz',
  'wy-armatura-odbior',
  'wy-osprzet-test',
  'wy-rozdzielnica-opis',
  'wy-schody-balustrady',
  'wy-decyzja-armatura-wybor',
  'wy-protokol-usterki-wykonczenie',
  'za-odwodnienie',
  'za-drenaz-odbior',
  'za-poziomy-terenu',
  'za-podjazd-podbudowa',
  'za-podjazd-wjazd-zjazd',
  'za-taras-hydroizolacja',
  'za-taras-formalnosci',
  'za-ogrodzenie-granica',
  'za-ogrodzenie-brama',
  'za-zielen-humus',
  'za-zielen-podlewanie',
  'za-zdjecia-zagospodarowania',
  'od-zakonczenie-budowy',
  'od-zawiadomienie-zakonczenie',
  'od-wniosek-pozwolenie-uzytkowanie',
  'od-dziennik-oryginal',
  'od-oswiadczenie-kierownika',
  'od-inwentaryzacja-geodezyjna',
  'od-inwentaryzacja-odchylki',
  'od-protokoly-prob',
  'od-protokol-kominiarski',
  'od-protokol-gazowy',
  'od-swiadectwo-energetyczne',
  'od-dokumentacja-komplet',
  'od-odbior-od-wykonawcy',
  'od-lista-usterek-odbior',
  'od-ewidencja-nieruchomosc',
  'od-ulgi-rozliczenie',
  'od-dostep-do-przegladow',
  'pm-gwarancje-instrukcje',
  'pm-decyzja-meble-kuchnia',
  'pm-meble-zamowienie-umowa',
  'pm-montaz-kuchni-odbior',
  'pm-okap-wentylacja-kuchni',
  'pm-umowy-media',
  'pm-liczniki-odczyt',
  'pm-wprowadzenie-warunki',
  'pm-bezpieczenstwo-zamki',
  'pm-przeprowadzka-sprzatanie',
  'pm-pierwsze-ogrzewanie',
  'pm-regulacje-serwis',
  'pb-lista-usterek',
  'pb-rekojmia-a-gwarancja',
  'pb-kalendarz-rekojmi',
  'pb-reklamacja-pismo',
  'pb-przeglad-roczny-budynku',
  'pb-przeglad-kominy',
  'pb-przeglad-gaz-elektryka',
  'pb-przeglad-elektryka',
  'pb-dokumentacja-powykonawcza-teczka',
  'pb-serwis-urzadzen',
  'pb-sezon-kontrola-domu',
  'pb-pierwsze-pekniecia-osiadanie',
  'pb-ubezpieczenie-domu',
  'pb-wady-po-przeglad-gwarancyjny',
  'pb-zmiany-w-domu-dokument',
];

const zestawy = new Map(
  [pb, wt, kc, pit].map((z) => [
    z.id,
    new Set([
      ...(z.reguly as { klucz: string }[]).map((r) => r.klucz),
      ...z.doUzupelnienia.map((d) => d.klucz),
    ]),
  ]),
);
const slownik = new Set(
  (json('dane/poradniki/slownik.json') as { hasla: { id: string }[] }).hasla.map((h) => h.id),
);
const cennik = new Set(
  (json('dane/ceny/cennik.json') as { pozycje: { id: string }[] }).pozycje.map((p) => p.id),
);
const zrodlaPoradnikow = (slug: string): Set<string> =>
  new Set(
    (json(`dane/poradniki/${slug}.json`) as { zrodla: { id: string }[] }).zrodla.map((z) => z.id),
  );

describe('dane list kontrolnych — indeks (E21-03a)', () => {
  it('17 etapów: finanse, 15 etapów procesu, po-budowie', () => {
    expect(indeks.etapy).toHaveLength(17);
    expect(indeks.etapy[0]?.id).toBe('finanse');
    expect(indeks.etapy.at(-1)?.id).toBe('po-budowie');
    expect(indeks.etapy.filter((e) => e.rodzaj === 'lista').map((e) => e.id)).toEqual([
      'finanse',
      'po-budowie',
    ]);
  });

  it('etapy typu proces = niewycofane etapy proces.json w tej samej kolejności', () => {
    expect(bledyIndeksu(indeks, proces)).toEqual([]);
    expect(indeks.etapy.filter((e) => e.rodzaj === 'proces').map((e) => e.id)).toEqual(
      proces.etapy.filter((e) => e.wycofany !== true).map((e) => e.id),
    );
  });

  it('jeden plik na etap, bez plików obcych', () => {
    const pliki = readdirSync(KAT)
      .filter((f) => f !== 'indeks.json')
      .map((f) => f.replace(/\.json$/, ''))
      .sort();
    expect(pliki).toEqual(indeks.etapy.map((e) => e.id).sort());
  });

  it('wykrywa błędy: kolejność, kolizja id etapu listy z procesem, powtórzenie', () => {
    const odwrocony = { ...indeks, etapy: [...indeks.etapy].reverse() };
    expect(bledyIndeksu(odwrocony, proces)).not.toEqual([]);
    const kolizja = {
      ...indeks,
      etapy: [...indeks.etapy, { id: 'dach', nazwa: 'x', opis: 'x', rodzaj: 'lista' as const }],
    };
    expect(bledyIndeksu(kolizja, proces).join()).toContain('koliduje');
    expect(schematIndeksuList.safeParse(kolizja).success).toBe(false);
  });

  it('proces.json bez zmian (suma kontrolna)', () => {
    const suma = createHash('sha256')
      .update(readFileSync(new URL('../../../../dane/budowa/proces.json', import.meta.url)))
      .digest('hex');
    expect(suma).toBe('fdf8521b954ef4b247f8f4fa570fa66506c18e92bb32fdd4946e778ef140c254');
  });
});

describe('dane list kontrolnych — punkty (E21-03a)', () => {
  it('każdy plik: schemat, etap zgodny z nazwą pliku, status „wersja robocza” do recenzji', () => {
    for (const [i, l] of listy.entries()) {
      expect(l.etap).toBe(indeks.etapy[i]?.id);
      expect(bledyListy(l, indeks, proces)).toEqual([]);
      expect(l.status).toBe('do-recenzji');
      expect(l.punkty.length).toBeGreaterThanOrEqual(1);
    }
  });

  it('id unikalne globalnie, bez prefiksu „moj-”; migawka listy id (kontrakt)', () => {
    expect(bledyZbioruList(listy)).toEqual([]);
    expect(new Set(punkty.map((p) => p.id)).size).toBe(punkty.length);
    for (const p of punkty) expect(p.id.startsWith('moj-')).toBe(false);
    expect(punkty.map((p) => p.id)).toEqual(ID_KONTRAKT);
  });

  it('każdy punkt ma źródło albo plakietkę „do potwierdzenia”; źródło to poradnik z istniejącym wpisem albo https z datą dostępu', () => {
    for (const p of punkty) {
      if (p.zrodla === undefined) expect(p.doPotwierdzenia, p.id).toBeTruthy();
      for (const z of p.zrodla ?? []) {
        if ('poradnik' in z) expect(zrodlaPoradnikow(z.poradnik).has(z.zrodlo), p.id).toBe(true);
        else {
          expect(z.url.startsWith('https://'), p.id).toBe(true);
          expect(z.dostep, p.id).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        }
      }
    }
  });

  it('krok istnieje i należy do etapu pliku; listaKontrolna — każdy krok E4-09 w najwyżej jednym punkcie', () => {
    for (const l of listy) {
      const etap = proces.etapy.find((e) => e.id === l.etap);
      for (const p of l.punkty.filter((x) => x.krok !== undefined)) {
        expect(
          etap?.kroki.map((k) => k.id),
          p.id,
        ).toContain(p.krok);
      }
    }
    const kroki = new Set(lista.kroki.map((k) => k.id));
    const uzyte = punkty.flatMap((p) => (p.listaKontrolna === undefined ? [] : [p.listaKontrolna]));
    for (const k of uzyte) expect(kroki.has(k), k).toBe(true);
    expect(new Set(uzyte).size).toBe(uzyte.length);
  });

  it('odwołania wskazują klucze reguły albo „doUzupelnienia”; pojęcia w słowniku; ceny w cenniku', () => {
    for (const p of punkty) {
      for (const o of p.odwolania ?? []) {
        expect(zestawy.get(o.zestaw)?.has(o.klucz), `${p.id}: ${o.zestaw}/${o.klucz}`).toBe(true);
      }
      for (const s of p.pojecia ?? []) expect(slownik.has(s), `${p.id}: ${s}`).toBe(true);
      for (const c of p.pozycjeCennika ?? []) expect(cennik.has(c), `${p.id}: ${c}`).toBe(true);
    }
  });

  it('teksty: „Po co?” 1…300 zn., liczby tylko przy źródle, brak terminów prawnych i marek', () => {
    const marki =
      /\b(ytong|velux|fakro|roto|leroy|castorama|bricoman|allegro|knauf|baumit|rockwool|wienerberger|solbet|ikea|bosch|schuco|drutex|weber|braas|creaton|ruukki|budmat|tondach|santander|pko|mbank)\b/i;
    for (const p of punkty) {
      expect(p.poCo.length, p.id).toBeGreaterThanOrEqual(1);
      expect(p.poCo.length, p.id).toBeLessThanOrEqual(300);
      const teksty = [p.tytul, p.poCo, p.szczegol ?? '', p.doPotwierdzenia ?? ''];
      for (const t of teksty) {
        expect(t, p.id).not.toMatch(/\d+\s*(dni|lat|miesi|%|zł|mm|cm|m\b)/i);
        expect(t, p.id).not.toMatch(marki);
      }
      if (/\d/.test(p.szczegol ?? '')) expect(p.zrodla?.length ?? 0, p.id).toBeGreaterThan(0);
    }
  });

  it('pola szczególne: „przedZakryciem” tylko przy odbiorze; „najpozniejPrzed” to krok procesu', () => {
    for (const p of punkty) {
      if (p.przedZakryciem === true) expect(p.rodzaj, p.id).toBe('odbior');
      if (p.najpozniejPrzed !== undefined) {
        const wszystkie = proces.etapy.flatMap((e) => e.kroki.map((k) => k.id));
        expect(wszystkie, p.id).toContain(p.najpozniejPrzed);
      }
    }
  });
});

describe('stan-zero — treść wzorcowa (E21-03a)', () => {
  const sz = lista_('stan-zero');
  const etap = proces.etapy.find((e) => e.id === 'stan-zero');

  it('każdy krok procesu ma ≥ 1 punkt, ≥ 8 punktów, ≥ 3 podstawowe, ≥ 1 krytyczny odbiór zanikowy', () => {
    for (const k of etap?.kroki ?? []) {
      expect(
        sz.punkty.some((p) => p.krok === k.id),
        k.id,
      ).toBe(true);
    }
    expect(sz.punkty.length).toBeGreaterThanOrEqual(8);
    expect(sz.punkty.filter((p) => p.poziom === 'podstawowy').length).toBeGreaterThanOrEqual(3);
    expect(
      sz.punkty.filter((p) => p.krytyczny === true && p.przedZakryciem === true).length,
    ).toBeGreaterThanOrEqual(1);
  });

  it('pokrywa odbiory przed zakryciem: podłoże, szalunki, zbrojenie, uziom, kanalizacja, izolacja', () => {
    const id = new Set(sz.punkty.filter((p) => p.przedZakryciem === true).map((p) => p.id));
    for (const w of [
      'sz-podloze-gruntowe',
      'sz-szalunki',
      'sz-zbrojenie-uklad',
      'sz-zbrojenie-otulina',
      'sz-zbrojenie-startery',
      'sz-uziom-polaczenie',
      'sz-peszle-przepusty',
      'sz-kanalizacja-spadki',
      'sz-izolacja-przeciwwilgociowa',
    ]) {
      expect(id.has(w), w).toBe(true);
    }
    expect(sz.punkty.some((p) => p.rodzaj === 'decyzja' && p.najpozniejPrzed !== undefined)).toBe(
      true,
    );
  });

  it('punkty ze źródłem tylko pośrednim mają plakietkę „do potwierdzenia”', () => {
    for (const id of ['sz-szalunki', 'sz-kanalizacja-spadki', 'sz-peszle-przepusty']) {
      expect(sz.punkty.find((p) => p.id === id)?.doPotwierdzenia, id).toBeTruthy();
    }
  });
});

describe('finanse i formalności — treść (E21-04a)', () => {
  const ETAPY = ['finanse', 'dzialka-formalnosci', 'projekt', 'pozwolenie-zgloszenie', 'przylacza'];

  it('każdy etap: ≥ 5 punktów, ≥ 3 podstawowe, każdy krok procesu ma ≥ 1 punkt, brak notek zalążkowych', () => {
    for (const id of ETAPY) {
      const l = lista_(id);
      expect(l.punkty.length, id).toBeGreaterThanOrEqual(5);
      expect(l.punkty.filter((p) => p.poziom === 'podstawowy').length, id).toBeGreaterThanOrEqual(
        3,
      );
      for (const k of proces.etapy.find((e) => e.id === id)?.kroki ?? []) {
        expect(
          l.punkty.some((p) => p.krok === k.id),
          `${id}/${k.id}`,
        ).toBe(true);
      }
      for (const p of l.punkty) expect(p.doPotwierdzenia ?? '', p.id).not.toMatch(/zalążkow/);
    }
  });

  it('finanse: rezerwa, transze i dowody, ulgi z datą ważności i odwołaniem do PIT-ULGI', () => {
    const f = lista_('finanse');
    for (const id of ['fin-rezerwa', 'fin-transze-etapy', 'fin-dowody-transzy', 'fin-operat']) {
      expect(
        f.punkty.some((p) => p.id === id),
        id,
      ).toBe(true);
    }
    const ulgi = f.punkty.find((p) => p.id === 'fin-ulgi-dotacje');
    expect(ulgi?.wazneDo).toBeTruthy();
    expect(ulgi?.odwolania?.every((o) => o.zestaw === 'PIT-ULGI')).toBe(true);
  });

  it('projekt: grupy „Sprawdź wykonawcę” i „Co musi być w umowie” z odwołaniami do KC', () => {
    const p = lista_('projekt').punkty;
    expect(p.filter((x) => x.grupa === 'Sprawdź wykonawcę').length).toBeGreaterThanOrEqual(3);
    const umowa = p.filter((x) => x.grupa === 'Co musi być w umowie');
    expect(umowa.length).toBeGreaterThanOrEqual(6);
    for (const x of umowa)
      expect(
        x.odwolania?.some((o) => o.zestaw === 'KC'),
        x.id,
      ).toBe(true);
  });
});

describe('od stanu surowego do instalacji — treść (E21-04b)', () => {
  const ETAPY = ['stan-surowy-otwarty', 'dach', 'stan-surowy-zamkniety', 'instalacje'];

  it('każdy etap: ≥ 5 punktów, ≥ 3 podstawowe, każdy krok ≥ 1 punkt, brak notek zalążkowych, status do-recenzji', () => {
    for (const id of ETAPY) {
      const l = lista_(id);
      expect(l.status, id).toBe('do-recenzji');
      expect(l.punkty.length, id).toBeGreaterThanOrEqual(5);
      expect(l.punkty.filter((p) => p.poziom === 'podstawowy').length, id).toBeGreaterThanOrEqual(
        3,
      );
      for (const k of proces.etapy.find((e) => e.id === id)?.kroki ?? []) {
        expect(
          l.punkty.some((p) => p.krok === k.id),
          `${id}/${k.id}`,
        ).toBe(true);
      }
      for (const p of l.punkty) {
        expect(p.doPotwierdzenia ?? '', p.id).not.toMatch(/zalążkow/);
        expect(p.szczegol, p.id).toBeTruthy();
      }
    }
  });

  it('każdy etap ma krytyczny odbiór przed zakryciem i decyzję „najpóźniej do”', () => {
    for (const id of ETAPY) {
      const l = lista_(id);
      expect(
        l.punkty.some((p) => p.krytyczny === true && p.przedZakryciem === true),
        id,
      ).toBe(true);
      expect(
        l.punkty.some((p) => p.rodzaj === 'decyzja' && p.najpozniejPrzed !== undefined),
        id,
      ).toBe(true);
    }
  });

  it('pokrywa odbiory zanikowe: nadproża, strop, wieniec, kominy, więźba, membrana, okna, próby, trasy', () => {
    const zakryte = new Set(punkty.filter((p) => p.przedZakryciem === true).map((p) => p.id));
    for (const w of [
      'sso-nadproza-odbior',
      'sso-strop-zbrojenie-odbior',
      'sso-wieniec-zbrojenie-odbior',
      'sso-kominy-odbior',
      'da-wiezba-odbior',
      'da-membrana-odbior',
      'da-obrobki-przed-pokryciem',
      'ssz-okna-w-warstwie-izolacji',
      'in-kanalizacja-odbior',
      'in-woda-proba',
      'in-co-proba',
      'in-elektryka-trasy',
      'in-wentylacja-kanaly-odbior',
    ]) {
      expect(zakryte.has(w), w).toBe(true);
    }
  });

  it('decyzje przed tynkami i wylewkami: gniazda, światło, woda, LAN, podłogówka', () => {
    const ins = lista_('instalacje').punkty;
    const naj = (id: string) => ins.find((p) => p.id === id)?.najpozniejPrzed;
    for (const id of [
      'in-decyzja-gniazda-laczniki',
      'in-decyzja-oswietlenie',
      'in-decyzja-punkty-wody',
      'in-decyzja-lan-tv-alarm',
    ]) {
      expect(naj(id), id).toBe('tynki-wewnetrzne');
    }
    expect(naj('in-decyzja-podlogowka')).toBe('wylewki');
  });

  it('próby szczelności i pomiary: odbiór z odpowiedzialnym wykonawcą lub kierownikiem i odwołaniem do protokołów', () => {
    for (const id of ['in-woda-proba', 'in-co-proba', 'in-elektryka-pomiary']) {
      const p = punkty.find((x) => x.id === id);
      expect(p?.rodzaj, id).toBe('odbior');
      expect(['wykonawca', 'kierownik-budowy'], id).toContain(p?.odpowiada);
      expect(
        p?.odwolania?.some((o) => o.klucz.startsWith('pb-dok-protokol')),
        id,
      ).toBe(true);
    }
  });

  it('przerwy technologiczne bez liczb: notka „sprawdź kartę techniczną” i plakietka', () => {
    for (const p of punkty.filter((x) => x.grupa === 'Przerwy technologiczne')) {
      expect(p.szczegol, p.id).toMatch(/kart/i);
      expect(p.doPotwierdzenia, p.id).toBeTruthy();
    }
  });
});

describe('od tynków do życia w domu — treść (E21-04c)', () => {
  const ETAPY = [
    'tynki-wylewki',
    'elewacja',
    'wykonczenie',
    'zagospodarowanie',
    'odbior',
    'przeprowadzka-meble',
    'po-budowie',
  ];

  it('każdy etap: ≥ 5 punktów, ≥ 3 podstawowe, szczegół, krok ≥ 1 punkt, brak notek zalążkowych, do-recenzji', () => {
    for (const id of ETAPY) {
      const l = lista_(id);
      expect(l.status, id).toBe('do-recenzji');
      expect(l.punkty.length, id).toBeGreaterThanOrEqual(5);
      expect(l.punkty.filter((p) => p.poziom === 'podstawowy').length, id).toBeGreaterThanOrEqual(
        3,
      );
      for (const p of l.punkty) {
        expect(p.doPotwierdzenia ?? '', p.id).not.toMatch(/zalążkow/);
        expect(p.szczegol, p.id).toBeTruthy();
      }
    }
  });

  it('odbiór: dokumenty zakończenia wg procedury, oświadczenie, inwentaryzacja, protokoły, kominiarski, świadectwo', () => {
    const o = lista_('odbior').punkty;
    const dok = o.filter((p) => p.rodzaj === 'dokument');
    expect(dok.length).toBeGreaterThanOrEqual(8);
    const proc = (n: string) => o.some((p) => p.procedura?.includes(n as 'permit') === true);
    expect(proc('notification') && proc('permit')).toBe(true);
    for (const id of [
      'od-dziennik-oryginal',
      'od-oswiadczenie-kierownika',
      'od-inwentaryzacja-geodezyjna',
      'od-protokoly-prob',
      'od-protokol-kominiarski',
      'od-swiadectwo-energetyczne',
      'od-odbior-od-wykonawcy',
    ]) {
      expect(
        o.some((p) => p.id === id),
        id,
      ).toBe(true);
    }
    expect(o.find((p) => p.id === 'od-zakonczenie-budowy')?.doPotwierdzenia).toBeTruthy();
    expect(o.find((p) => p.id === 'od-dziennik-oryginal')?.doPotwierdzenia).toBeTruthy();
  });

  it('po budowie: rękojmia i gwarancja wyłącznie jako odwołania do KC, przeglądy do PB', () => {
    const p = lista_('po-budowie').punkty;
    const kc = p.find((x) => x.id === 'pb-rekojmia-a-gwarancja');
    expect(kc?.odwolania?.every((o) => o.zestaw === 'KC')).toBe(true);
    expect(kc?.odwolania?.length).toBeGreaterThanOrEqual(3);
    expect(
      p.filter((x) => x.odwolania?.some((o) => o.klucz.startsWith('pb-przeglad-'))).length,
    ).toBeGreaterThanOrEqual(3);
  });

  it('przerwy technologiczne bez liczb: notka „karta techniczna” i plakietka', () => {
    for (const id of ETAPY) {
      for (const p of lista_(id).punkty.filter((x) => x.grupa === 'Przerwy technologiczne')) {
        expect(p.szczegol, p.id).toMatch(/kart/i);
        expect(p.doPotwierdzenia, p.id).toBeTruthy();
      }
    }
  });
});

describe('wszystkie 17 etapów — pełne wymagania (E21-04c)', () => {
  it('każdy etap ≥ 5 punktów i ≥ 3 podstawowe; każdy niewycofany krok procesu ≥ 1 punkt', () => {
    expect(listy).toHaveLength(17);
    for (const l of listy) {
      const aktywne = l.punkty.filter((p) => p.wycofany !== true);
      expect(aktywne.length, l.etap).toBeGreaterThanOrEqual(5);
      expect(
        aktywne.filter((p) => p.poziom === 'podstawowy').length,
        l.etap,
      ).toBeGreaterThanOrEqual(3);
      const etap = proces.etapy.find((e) => e.id === l.etap);
      for (const k of (etap?.kroki ?? []).filter((x) => x.wycofany !== true)) {
        expect(
          aktywne.some((p) => p.krok === k.id),
          `${l.etap}/${k.id}`,
        ).toBe(true);
      }
    }
  });

  it('łącznie ≥ 150 punktów; wszystkie 7 kroków E4-09 w najwyżej jednym punkcie', () => {
    expect(punkty.length).toBeGreaterThanOrEqual(150);
    const uzyte = punkty.flatMap((p) => (p.listaKontrolna === undefined ? [] : [p.listaKontrolna]));
    expect(new Set(uzyte).size).toBe(uzyte.length);
  });
});

describe('źródła i prosty język — treść (E21-04d)', () => {
  /** Żargon w „Po co?” albo tytule wymaga pojęcia ze słownika (wzorzec → id hasła). */
  const ZARGON: ReadonlyArray<readonly [RegExp, string]> = [
    [/transz/i, 'transza'],
    [/operat/i, 'operat-szacunkowy'],
    [/rękojmi/i, 'rekojmia'],
    [/gwarancj/i, 'gwarancja'],
    [/nadproż/i, 'nadproze'],
    [/otulin/i, 'otulina'],
    [/uziom/i, 'uziom'],
    [/szalun/i, 'szalunek'],
    [/peszl/i, 'peszel'],
    [/rekuperac/i, 'rekuperacja'],
    [/paroizol/i, 'paroizolacja'],
    [/wieńc|wieniec/i, 'wieniec'],
    [/dziennik\w* budowy/i, 'dziennik-budowy'],
    [/inwentaryz/i, 'inwentaryzacja-powykonawcza'],
    [/kierownik\w* budowy/i, 'kierownik-budowy'],
    [/przyłącz/i, 'przylacze'],
    [/wyrob\w* budowlan|wyrób budowlany/i, 'wyrob-budowlany'],
    [/ETICS/, 'etics'],
    [/MPZP|miejscowy plan/, 'mpzp'],
    [/DWU\b|deklaracj\w+ właściwości użytkowych/, 'dwu'],
  ];

  it('„Po co?”: zdania najwyżej 25 słów', () => {
    for (const p of punkty) {
      for (const zdanie of p.poCo.split(/(?<=[.!?])\s+/)) {
        expect(zdanie.split(/\s+/).length, `${p.id}: ${zdanie}`).toBeLessThanOrEqual(25);
      }
    }
  });

  it('żargon w „Po co?” i tytule ma pojęcie ze słownika', () => {
    for (const p of punkty) {
      for (const [wzorzec, haslo] of ZARGON) {
        if (wzorzec.test(`${p.tytul} ${p.poCo}`))
          expect(p.pojecia ?? [], `${p.id}: ${haslo}`).toContain(haslo);
      }
    }
  });

  it('co najmniej 80 % punktów ma źródło albo odwołanie (reszta: plakietka z przyczyną)', () => {
    const zeZrodlem = punkty.filter(
      (p) => (p.zrodla?.length ?? 0) > 0 || (p.odwolania?.length ?? 0) > 0,
    );
    expect(zeZrodlem.length / punkty.length).toBeGreaterThanOrEqual(0.8);
  });

  it('punkt bez źródła i bez odwołania ma plakietkę „do potwierdzenia”', () => {
    for (const p of punkty) {
      if ((p.zrodla?.length ?? 0) === 0 && (p.odwolania?.length ?? 0) === 0)
        expect(p.doPotwierdzenia, p.id).toBeTruthy();
    }
  });
});

describe('schemat punktu i ładowanie', () => {
  const baza = {
    id: 'x-punkt',
    tytul: 'Tytuł',
    poCo: 'Po co',
    poziom: 'podstawowy',
    odpowiada: 'inwestor',
  };

  it('odrzuca: prefiks moj-, za długie pola, nieznane pole, przedZakryciem bez odbioru, zły adres', () => {
    expect(schematPunktu.safeParse(baza).success).toBe(true);
    expect(schematPunktu.safeParse({ ...baza, id: 'moj-abc123' }).success).toBe(false);
    expect(schematPunktu.safeParse({ ...baza, poCo: 'a'.repeat(301) }).success).toBe(false);
    expect(schematPunktu.safeParse({ ...baza, poCo: 'a'.repeat(300) }).success).toBe(true);
    expect(schematPunktu.safeParse({ ...baza, szczegol: 'a'.repeat(601) }).success).toBe(false);
    expect(schematPunktu.safeParse({ ...baza, tytul: 'a'.repeat(121) }).success).toBe(false);
    expect(schematPunktu.safeParse({ ...baza, inne: 1 }).success).toBe(false);
    expect(schematPunktu.safeParse({ ...baza, przedZakryciem: true }).success).toBe(false);
    expect(
      schematPunktu.safeParse({ ...baza, przedZakryciem: true, rodzaj: 'odbior' }).success,
    ).toBe(true);
    expect(schematPunktu.safeParse({ ...baza, wazneDo: '2027-02-29' }).success).toBe(false);
    expect(
      schematPunktu.safeParse({
        ...baza,
        zrodla: [{ opis: 'x', url: 'http://x.pl', dostep: '2026-11-22' }],
      }).success,
    ).toBe(false);
  });

  it('status „gotowy” wymaga recenzji; lista bez punktów odrzucona', () => {
    const l = { etap: 'dach', wersja: '0.1.0', data: '2026-11-22', punkty: [baza] };
    expect(schematListyEtapu.safeParse({ ...l, status: 'gotowy' }).success).toBe(false);
    expect(
      schematListyEtapu.safeParse({
        ...l,
        status: 'gotowy',
        recenzja: { kto: 'osoba z uprawnieniami', data: '2026-12-01' },
      }).success,
    ).toBe(true);
    expect(schematListyEtapu.safeParse({ ...l, status: 'do-recenzji', punkty: [] }).success).toBe(
      false,
    );
  });

  it('bledyListy: krok spoza etapu, nieznane najpozniejPrzed, powtórzony punkt', () => {
    const l: ListaEtapu = {
      etap: 'stan-zero',
      wersja: '0.1.0',
      data: '2026-11-22',
      status: 'do-recenzji',
      punkty: [
        { ...baza, krok: 'dachowka' } as PunktListy,
        { ...baza, najpozniejPrzed: 'nie-ma' } as PunktListy,
      ],
    };
    const bledy = bledyListy(l, indeks, proces).join('\n');
    expect(bledy).toContain('nie należy do etapu');
    expect(bledy).toContain('nieznany krok');
    expect(bledy).toContain('Powtórzony punkt');
  });

  it('bledyListy: etap spoza indeksu; krok przy etapie typu „lista”; bledyZbioruList: id w dwóch plikach', () => {
    const pusta = (etap: string): ListaEtapu => ({
      etap,
      wersja: '0.1.0',
      data: '2026-11-22',
      status: 'do-recenzji',
      punkty: [{ ...baza } as PunktListy],
    });
    expect(bledyListy(pusta('nie-ma-takiego'), indeks, proces).join('\n')).toContain(
      'nie występuje w indeksie',
    );
    const zKrokiem: ListaEtapu = {
      ...pusta('finanse'),
      punkty: [{ ...baza, krok: 'dachowka' } as PunktListy],
    };
    expect(bledyListy(zKrokiem, indeks, proces).join('\n')).toContain('etap list nie ma kroków');
    expect(bledyZbioruList([pusta('stan-zero'), pusta('dach')]).join('\n')).toContain(
      'powtórzony w',
    );
    expect(bledyZbioruList([pusta('stan-zero')])).toEqual([]);
  });

  it('wczytuje indeks i listy z plików (dynamiczne import) oraz zwraca błędy bez wyjątków', async () => {
    const i = await wczytajIndeksList(() => import('@dane/budowa/listy/indeks.json'));
    expect(i.ok && i.wartosc.etapy.length).toBe(17);
    const sz = await wczytajListeEtapu('stan-zero', zrodla);
    expect(sz.ok && sz.wartosc.punkty.length).toBe(lista_('stan-zero').punkty.length);
    const wszystkie = await wczytajWszystkieListy(indeks, zrodla);
    expect(wszystkie.ok && wszystkie.wartosc.length).toBe(17);

    expect((await wczytajListeEtapu('nie-ma', zrodla)).ok).toBe(false);
    const z = (f: () => Promise<unknown>): ZrodlaList => ({ dach: f });
    expect(
      (
        await wczytajListeEtapu(
          'dach',
          z(() => Promise.reject(new Error('x'))),
        )
      ).ok,
    ).toBe(false);
    const cudza = () => Promise.resolve({ default: lista_('elewacja') });
    expect((await wczytajListeEtapu('dach', z(cudza))).ok).toBe(false);
    expect(
      (
        await wczytajListeEtapu(
          'dach',
          z(() => Promise.resolve({ etap: 'dach' })),
        )
      ).ok,
    ).toBe(false);
    expect((await wczytajIndeksList(() => Promise.reject(new Error('x')))).ok).toBe(false);
    expect((await wczytajIndeksList(() => Promise.resolve({}))).ok).toBe(false);
    const dublet = await wczytajWszystkieListy(indeks, {
      ...Object.fromEntries(listy.map((l) => [l.etap, () => Promise.resolve(lista_('stan-zero'))])),
    });
    expect(dublet.ok).toBe(false);
  });
});
