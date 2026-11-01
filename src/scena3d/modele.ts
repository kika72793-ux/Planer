import type { Punkt } from '@/geometria/odcinki';
import type { Obiekt } from '@/projekt/schemat';
import { ukladDomu } from '@/projekt/sciany';
import { dodajSciany } from './budynki';
import { dodajDach } from './dachy';
import { dodajStudnie, dodajSzambo } from './instalacje';
import { dodajNawierzchnie } from './nawierzchnie';
import { dodajOgrodzenie } from './ogrodzenia';
import { dodajScianeDzialowa } from './scianyDzialowe';
import { BudowniczySiatki, type Przeksztalcenie, type SiatkaObiektu } from './siatka';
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
 */
export function siatkaObiektu(o: Obiekt, srodek: Punkt): SiatkaObiektu {
  if (o.type === 'fence' || o.type === 'partition') {
    const bld = new BudowniczySiatki(([x, y, h]) => punktNaScene([x, y], srodek, h));
    if (o.type === 'fence') dodajOgrodzenie(bld, o);
    else dodajScianeDzialowa(bld, o);
    return bld.zbuduj();
  }
  const { naDzialke } = ukladDomu(o);
  const przeksztalcenie: Przeksztalcenie = ([x, y, h]) =>
    punktNaScene(naDzialke([x, y]), srodek, h);
  const bld = new BudowniczySiatki(przeksztalcenie);
  switch (o.type) {
    case 'house':
    case 'garage':
    case 'outbuilding':
      dodajSciany(bld, o);
      dodajDach(bld, o);
      break;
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
