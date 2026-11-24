import type { Punkt } from '@/geometria/odcinki';
import type { Obiekt } from '@/projekt/schemat';
import { ukladDomu } from '@/projekt/sciany';
import { dodajSciany } from './budynki';
import {
  czyCzescWidoczna,
  dodajFundamenty,
  indeksMurow,
  stropyDoIndeksu,
  zastosujBudowe,
} from './budowa3d';
import { dodajDach } from './dachy';
import { ARCHITEKTURA_BRAK, type ArchitekturaPoziomu } from './jakosc';
import {
  dodajSchody,
  dodajStropy,
  indeksPrzyciecia,
  przytnijDom,
  type OpcjeModelu,
} from './kondygnacje3d';
import { dodajSkrzydlaBudynku } from './skrzydla';
import { dodajWykonczenia } from './wykonczenia3d';
import { dodajStudnie, dodajSzambo } from './instalacje';
import { dodajNawierzchnie } from './nawierzchnie';
import { dodajOgrodzenie } from './ogrodzenia';
import { dodajScianeDzialowa } from './scianyDzialowe';
import { BudowniczySiatki, type Przeksztalcenie, type SiatkaObiektu } from './siatka';
import { dodajSzczegoly, opcjeSzyb } from './szczegoly';
import { punktNaScene } from './uklad';
import { dodajDrzewo, dodajKrzew } from './zielen';
import { dodajZadaszenie } from './zadaszenia';

/** Typ bez modelu to błąd kompilacji (gałąź `never`) i — dla danych spoza schematu — błąd programisty. */
function brakModelu(o: never): never {
  throw new Error(`Brak modelu 3D dla obiektu: ${JSON.stringify(o)}`);
}

/**
 * Siatka obiektu w metrach w układzie sceny względem `srodek` (mm). Każdy typ obiektu ma
 * model (ADR-023); nowy typ bez modelu nie przechodzi kompilacji. Geometria powstaje w mm
 * w układzie lokalnym obiektu, przechodzi przez `ukladDomu` do układu działki i przez
 * `punktNaScene` do sceny (metry tylko tam, ADR-021). Niczego nie zmienia w obiekcie.
 *
 * `architektura` (E9-10): szczegóły budynków (ramy, parapety, rynny, komin, cokół…) w części `szczegoly`;
 * domyślnie bez nich — siatka jak dotąd (poziom jakości 4, testy modeli).
 *
 * `opcje` (E13-01e, ADR-039): stropy domu (domyślnie tak), widok „Pokaż do kondygnacji” (dom bez dachu
 * i wyższych kondygnacji, wierzch ścian na spodzie stropu wybranej) i poziom ściany działowej.
 */
export function siatkaObiektu(
  o: Obiekt,
  srodek: Punkt,
  architektura: ArchitekturaPoziomu = ARCHITEKTURA_BRAK,
  opcje: OpcjeModelu = {},
): SiatkaObiektu {
  if (o.type === 'fence' || o.type === 'partition') {
    const teren = opcje.wysokoscTerenu;
    const bld = new BudowniczySiatki(([x, y, h]) =>
      punktNaScene([x, y], srodek, teren ? h + teren([x, y]) : h),
    );
    if (o.type === 'fence') dodajOgrodzenie(bld, o);
    else dodajScianeDzialowa(bld, o, opcje.poziom ?? 0);
    return bld.zbuduj();
  }
  const { naDzialke } = ukladDomu(o);
  const przeksztalcenie: Przeksztalcenie = ([x, y, h]) =>
    punktNaScene(naDzialke([x, y]), srodek, h);
  const bld = new BudowniczySiatki(przeksztalcenie);
  switch (o.type) {
    case 'house':
    case 'garage':
    case 'outbuilding': {
      const budowa = opcje.budowa ?? null;
      const widok = budowa?.widok;
      const wDomu = o.type === 'house' ? o : null;
      // Przycięcie: „Pokaż do kondygnacji” (E13-01e) i mury budowy (E16-03b) — niższe wygrywa.
      const przyciecieWidoku = wDomu ? indeksPrzyciecia(wDomu, opcje.doKondygnacji) : null;
      const murow = wDomu && widok ? indeksMurow(widok, wDomu.floors) : null;
      const przyciecieMurow =
        wDomu &&
        murow !== null &&
        murow >= 0 &&
        ['ground', 'upper'].includes(wDomu.floors[murow]?.kind ?? '')
          ? murow
          : null;
      const przyciecie =
        przyciecieWidoku === null
          ? przyciecieMurow
          : przyciecieMurow === null
            ? przyciecieWidoku
            : Math.min(przyciecieWidoku, przyciecieMurow);
      // Stropy: w budowie tyle, ile położono (ε kondygnacji od dołu), nie wyżej niż przycięcie widoku.
      const stropyBudowy = widok && wDomu ? (stropyDoIndeksu(widok, wDomu.floors) ?? null) : null;
      const zeStropem =
        przyciecie !== null && przyciecie === przyciecieMurow && stropyBudowy !== null
          ? stropyBudowy > przyciecie
          : false;
      const b = wDomu && przyciecie !== null ? przytnijDom(wDomu, przyciecie, zeStropem) : o;
      const doStropow = ((): number | undefined => {
        if (!widok) return przyciecie ?? undefined;
        const limity = [stropyBudowy, przyciecieWidoku].filter((x): x is number => x !== null);
        return limity.length > 0 ? Math.min(...limity) : undefined;
      })();
      const czesc = (nazwa: string) => !budowa || czyCzescWidoczna(nazwa, budowa);
      const szyby = opcjeSzyb(b, architektura);
      dodajSciany(bld, b, szyby);
      if (wDomu && opcje.stropy !== false) {
        if (czesc('stropy')) dodajStropy(bld, b as typeof wDomu, doStropow);
        if (czesc('schody')) dodajSchody(bld, b as typeof wDomu, przyciecie ?? undefined);
      }
      if (
        wDomu &&
        opcje.wykonczenia &&
        (czesc('posadzki') || czesc('sufity') || czesc('okladziny'))
      ) {
        dodajWykonczenia(bld, b as typeof wDomu, opcje.wykonczenia, przyciecie ?? undefined);
      }
      dodajSkrzydlaBudynku(bld, b);
      if (budowa && czesc('fundamenty')) dodajFundamenty(bld, o, budowa.fundament);
      if (przyciecie === null && czesc('dach')) dodajDach(bld, b, szyby?.kolor);
      const a = przyciecie === null ? architektura : { ...architektura, komin: false };
      const liczby = dodajSzczegoly(bld, b, a);
      let siatka = bld.zbuduj();
      if (budowa) siatka = zastosujBudowe(siatka, budowa);
      return Object.values(architektura).some(Boolean)
        ? { ...siatka, szczegoly: { ...liczby } }
        : siatka;
    }
    case 'carport':
    case 'gazebo':
      dodajZadaszenie(bld, o);
      break;
    case 'terrace':
    case 'driveway':
    case 'parking':
      dodajNawierzchnie(bld, o);
      break;
    case 'septic':
      dodajSzambo(bld, o);
      break;
    case 'well':
      dodajStudnie(bld, o);
      break;
    case 'tree':
      dodajDrzewo(bld, o);
      break;
    case 'shrub':
      dodajKrzew(bld, o);
      break;
    default:
      return brakModelu(o);
  }
  return bld.zbuduj();
}
