import type { Punkt } from '@/geometria/odcinki';
import { jestBudynkiem, KATEGORIA } from '@/projekt/obiekty';
import type { Obiekt } from '@/projekt/schemat';
import { ukladDomu } from '@/projekt/sciany';
import { dodajSciany } from './budynki';
import { dodajDach } from './dachy';
import { dodajOgrodzenie } from './ogrodzenia';
import { BudowniczySiatki, type Przeksztalcenie, type SiatkaObiektu } from './siatka';
import { punktNaScene } from './uklad';
import { dodajZadaszenie } from './zadaszenia';

/**
 * Modele proceduralne obiektów (ADR-022): budynki, zadaszenia i ogrodzenia. Taras, podjazd,
 * miejsce postojowe, szambo i studnia zostają bryłami zastępczymi (ADR-021).
 */
export function maModel(o: Obiekt): boolean {
  const kategoria = KATEGORIA[o.type];
  return kategoria === 'budynek' || kategoria === 'zadaszenie' || kategoria === 'ogrodzenie';
}

/**
 * Siatka obiektu w metrach w układzie sceny względem `srodek` (mm); null — obiekt bez modelu.
 * Geometria powstaje w mm w układzie lokalnym obiektu, przechodzi przez `ukladDomu` do układu
 * działki i przez `punktNaScene` do sceny (metry tylko tam, ADR-021). Niczego nie zmienia
 * w obiekcie.
 */
export function siatkaObiektu(o: Obiekt, srodek: Punkt): SiatkaObiektu | null {
  if (!maModel(o)) return null;
  if (o.type === 'fence') {
    const bld = new BudowniczySiatki(([x, y, h]) => punktNaScene([x, y], srodek, h));
    dodajOgrodzenie(bld, o);
    return bld.zbuduj();
  }
  if (!('roof' in o)) return null;
  const { naDzialke } = ukladDomu(o);
  const przeksztalcenie: Przeksztalcenie = ([x, y, h]) =>
    punktNaScene(naDzialke([x, y]), srodek, h);
  const bld = new BudowniczySiatki(przeksztalcenie);
  if (jestBudynkiem(o)) {
    dodajSciany(bld, o);
    dodajDach(bld, o);
  } else if (o.type === 'carport' || o.type === 'gazebo') {
    dodajZadaszenie(bld, o);
  }
  return bld.zbuduj();
}
