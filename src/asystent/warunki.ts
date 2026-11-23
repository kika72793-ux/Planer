/**
 * Warunki z zamkniętej listy (ADR-046): czyste predykaty na projekcie. Silnika reguł nie uruchamiamy —
 * liczbę ostrzeżeń podaje `app` w kontekście.
 */
import { projektDemo } from '@/projekt/demo';
import type { Projekt } from '@/projekt/schemat';
import { wartoscRekordu } from '@/wspolne/rekord';
import type { Warunek } from './scenariusz';

export interface KontekstWarunkow {
  /** Liczba ostrzeżeń reguł z bieżącej oceny projektu (od `app`). */
  readonly ostrzezeniaRegul: number;
  /** Zestaw funkcji z preferencji urządzenia (E21-05c); brak = nieznany, warunki zestawu fałszywe. */
  readonly zestaw?: 'prosty' | 'pelny' | 'ekspert' | 'wlasny';
  /**
   * Czy zestaw pochodzi z zapisanej preferencji (`true`) czy jest domyślny, bo nic nie zapisano (`false`).
   * Brak pola = nieznane, warunek `zestaw-niewybrany` fałszywy. Podaje `app` (wczytajPreferencje bez zapisu zwraca „pelny”).
   */
  readonly zestawZapisany?: boolean;
}
export const BEZ_KONTEKSTU: KontekstWarunkow = { ostrzezeniaRegul: 0 };

type Predykat = (p: Projekt, k: KontekstWarunkow) => boolean;

const ID_PRZYKLADU: ReadonlySet<string> = new Set(projektDemo().objects.map((o) => o.id));
const GRANICA_PRZYKLADU = JSON.stringify(projektDemo().site.boundary);

const przyklad = (p: Projekt): boolean =>
  p.site.source === 'demo' &&
  p.objects.length > 0 &&
  p.objects.every((o) => ID_PRZYKLADU.has(o.id));

/** Predykat o własnej pracy użytkownika: w przykładzie zawsze fałsz (droga i dom przykładu nie są jego). */
const wlasny =
  (f: Predykat): Predykat =>
  (p, k) =>
    !przyklad(p) && f(p, k);

const PREDYKATY: Readonly<Record<Warunek, Predykat>> = {
  // Przykład: działka demo i same obiekty z `projektDemo()`; pusta działka demo to już nie przykład.
  'jest-przykladem': przyklad,
  'ma-dzialke-z-ewidencji': (p) => p.site.source === 'uldk',
  // Własna granica: z ewidencji lub narysowana, albo działka przykładu z innym obrysem (np. z wymiarów w asystencie).
  'ma-wlasna-granice': (p) =>
    p.site.source !== 'demo' || JSON.stringify(p.site.boundary) !== GRANICA_PRZYKLADU,
  'ma-droge': wlasny((p) => p.site.road !== undefined),
  'ma-plan-miejscowy': wlasny((p) => p.site.rules.local !== undefined),
  'ma-dom': wlasny((p) => p.objects.some((o) => o.type === 'house')),
  // Pokoje: nadpisane pomieszczenia domu albo ściany działowe, z których pokoje powstają.
  'ma-pokoje': wlasny((p) =>
    p.objects.some(
      (o) =>
        o.type === 'partition' || (o.type === 'house' && o.floors.some((f) => f.rooms.length > 0)),
    ),
  ),
  'ma-plan-budowy': (p) => p.construction !== undefined,
  'ma-kosztorys': (p) => p.costs !== undefined,
  'ma-ostrzezenia-regul': (_p, k) => k.ostrzezeniaRegul > 0,
  // Stan list kontrolnych (`checks`) powstaje przy pierwszym odhaczeniu lub punkcie własnym.
  'ma-stan-list': (p) => p.checks !== undefined,
  'zestaw-prosty': (_p, k) => k.zestaw === 'prosty',
  'zestaw-pelny': (_p, k) => k.zestaw === 'pelny',
  // Użytkownik jeszcze nie wybierał zestawu: preferencji nie zapisano (pole podaje `app`).
  'zestaw-niewybrany': (_p, k) => k.zestawZapisany === false,
  // Zestaw w kontekście podaje `app` (E21-05d); bez niego wskazówka o ustawieniach się nie pojawia.
  'zestaw-znany': (_p, k) => k.zestaw !== undefined,
};

/** Czy warunek jest spełniony; nieznany warunek (dane spoza typu) → `false`, nie wyjątek. */
export function spelniony(
  warunek: Warunek,
  projekt: Projekt,
  kontekst: KontekstWarunkow = BEZ_KONTEKSTU,
): boolean {
  const f = wartoscRekordu<Predykat>(PREDYKATY, warunek);
  return f !== undefined && f(projekt, kontekst);
}
