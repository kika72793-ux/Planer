import { readFileSync } from 'node:fs';
import { bledyOpisu } from '@/wiedza/poradnik';
import { ProjektSchemat, type Projekt } from '@/projekt/schemat';
import { ScenariuszSchemat, type Scenariusz } from '@/asystent/scenariusz';

const W = 'tests/wzorcowe/';
const KAT = `${W}scenariusze-fikcyjne/`;
export const OPC = { pytaniaKreatora: 6 };

export const PROJEKTY: Record<string, string> = {
  demo: `${KAT}projekt-demo.planer.json`,
  pusty: `${KAT}projekt-pusty.planer.json`,
  'uldk-bez-domu': `${KAT}projekt-uldk-bez-domu.planer.json`,
  'dom-bez-planu': `${KAT}projekt-dom-bez-planu.planer.json`,
  'kosztorys-dom': `${W}kosztorys-dom.planer.json`,
  'budowa-dom-pietrowy': `${W}budowa-dom-pietrowy.planer.json`,
  'geoportal-dzialka': `${W}geoportal-dzialka.planer.json`,
  constructor: `${KAT}projekt-constructor.planer.json`,
};

export function projekt(nazwa: string): Projekt {
  const sciezka = Object.entries(PROJEKTY).find(([n]) => n === nazwa)?.[1];
  if (sciezka === undefined) throw new Error(`brak projektu ${nazwa}`);
  return ProjektSchemat.parse(JSON.parse(readFileSync(sciezka, 'utf8')));
}

export function scenariusz(nazwa: string): Scenariusz {
  return ScenariuszSchemat.parse(JSON.parse(readFileSync(`${KAT}${nazwa}.json`, 'utf8')));
}

export interface Wzorzec {
  dlugosci: Record<string, number | null>;
  warunki: Record<string, Record<string, Record<string, boolean>>>;
  przejscia: Record<string, { sciezka: string[]; numery: (number | null)[]; zostalo: number[] }>;
}
export const wzorzec: Wzorzec = JSON.parse(
  readFileSync(`${W}asystent.sciezki.json`, 'utf8'),
) as Wzorzec;

export function glebokoZamroz<T>(o: T): T {
  if (typeof o === 'object' && o !== null && !Object.isFrozen(o)) {
    Object.freeze(o);
    for (const v of Object.values(o)) glebokoZamroz(v);
  }
  return o;
}

/** Odczyt prawdziwego scenariusza i liczby pytań kreatora (źródło: `kreator-domu.json`). */
export function prawdziwyScenariusz(): { s: Scenariusz; opcje: { pytaniaKreatora: number } } {
  const kreator = JSON.parse(readFileSync('dane/scenariusze/kreator-domu.json', 'utf8')) as {
    pytania: unknown[];
  };
  const surowy: unknown = JSON.parse(readFileSync('dane/scenariusze/asystent.json', 'utf8'));
  return {
    s: ScenariuszSchemat.parse(surowy),
    opcje: { pytaniaKreatora: kreator.pytania.length },
  };
}

const NAJDLUZSZE_ZDANIE = 110;

/** Reguły treści asystenta: reguły z `src/wiedza`, brak cyfr (wyjątki 2D, 3D) i krótkie zdania. */
export function bledyTresci(gdzie: string, tekst: string): string[] {
  const bledy = bledyOpisu(gdzie, tekst);
  if (/\d/.test(tekst.replace(/\b[23]D\b/g, ''))) bledy.push(`${gdzie}: cyfra w tekście`);
  for (const zdanie of tekst.split(/[.!?]+/)) {
    if (zdanie.trim().length > NAJDLUZSZE_ZDANIE) bledy.push(`${gdzie}: zdanie za długie`);
  }
  return bledy;
}
