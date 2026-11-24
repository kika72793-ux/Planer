/**
 * Pomoc paneli (ADR-046, E12-03): zamknięta lista paneli i format danych `pomoc-paneli.json`.
 * Treść to dane; tu tylko schemat, kompletność i bezpieczny dostęp (`Map`, brak kluczy z prototypu).
 */
import { z } from 'zod';
import { porazka, sukces, type Wynik } from '@/wspolne/wynik';
import { WZORZEC_ID } from './scenariusz';

/** Id paneli interfejsu (spis regionów aria-label z `src/app`; mapowanie na regiony robi `app`). */
export const PANELE = [
  'dzialka',
  'paleta',
  'schowek',
  'na-start',
  'wymiary',
  'lista-obiektow',
  'plan-miejscowy',
  'podklad-i-geoportal',
  'zgodnosc',
  'procedury',
  'kondygnacje',
  'pomieszczenia',
  'obiekt',
  'plan-budowy',
  'notatnik',
  'kosztorys',
  'ceny-sklepy',
  'lista-zakupow',
  'eksport-pdf',
  'historia-wersji',
  'widok-3d',
  'listy',
  'ustawienia',
  'eksport',
  'finanse',
  'energia',
  'warianty',
  'protokoly',
  'przerwy',
] as const;
export const PanelSchemat = z.enum(PANELE);
export type Panel = z.infer<typeof PanelSchemat>;

const Id = z.string().regex(WZORZEC_ID);

export const PomocPaneliSchemat = z.strictObject({
  panel: PanelSchemat,
  tytul: z.string().min(1).max(60),
  krotko: z.string().min(1).max(300),
  jak: z.array(z.string().min(1).max(160)).max(5).optional(),
  pojecia: z.array(Id).max(5).optional(),
  poradnik: Id.optional(),
  odwolania: z.array(z.string().min(1)).optional(),
});
export type PomocPaneli = z.infer<typeof PomocPaneliSchemat>;

export const PlikPomocySchemat = z.strictObject({
  id: Id,
  wersja: z.string().regex(/^\d+\.\d+\.\d+$/),
  zweryfikowane: z.literal(false),
  panele: z.array(PomocPaneliSchemat),
});
export type PlikPomocy = z.infer<typeof PlikPomocySchemat>;

/** Panele bez wpisu (do testu kompletności prawdziwej pomocy, E12-03b). */
export function brakujacePanele(dane: PlikPomocy): Panel[] {
  const ma = new Set(dane.panele.map((p) => p.panel));
  return PANELE.filter((p) => !ma.has(p));
}

/** Schemat + unikalność paneli. Błędy po polsku. */
export function odczytajPomoc(wejscie: unknown): Wynik<PlikPomocy, string[]> {
  const p = PlikPomocySchemat.safeParse(wejscie);
  if (!p.success) {
    return porazka(
      p.error.issues.map((i) => `${i.path.map(String).join('.') || 'pomoc'}: ${i.message}`),
    );
  }
  const widziane = new Set<string>();
  const bledy: string[] = [];
  for (const w of p.data.panele) {
    if (widziane.has(w.panel)) bledy.push(`duplikat pomocy panelu: ${w.panel}`);
    widziane.add(w.panel);
  }
  return bledy.length > 0 ? porazka(bledy) : sukces(p.data);
}

/** Pomoc panelu o danym id; id spoza `PANELE` (także `constructor`, `__proto__`) → `null`. */
export function pomocPanelu(dane: PlikPomocy, id: string): PomocPaneli | null {
  const m = new Map(dane.panele.map((p) => [p.panel as string, p] as const));
  return m.get(id) ?? null;
}
