import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CELE_PANELI, przejdzDoPanelu } from '@/app/pomocPaneli';
import { PANELE, odczytajPomoc } from '@/asystent/pomoc';
import pomocDane from '@dane/scenariusze/pomoc-paneli.json';

/** Tymczasowy wyjątek (E22-14e): panele bez przycisku „?” do czasu dodania go w panelach — usunąć wtedy. */
const DO_PRZYCISKOW: readonly string[] = [
  'eksport',
  'finanse',
  'energia',
  'warianty',
  'protokoly',
  'przerwy',
];

/** Przyciski pomocy wstawione w kodzie `src/app` (`<PrzyciskPomocy panel="…" tytul="…" />`). */
function przyciskiWKodzie(): { panel: string; tytul: string; plik: string }[] {
  const wynik: { panel: string; tytul: string; plik: string }[] = [];
  for (const plik of readdirSync('src/app').filter((f) => f.endsWith('.tsx'))) {
    const tekst = readFileSync(`src/app/${plik}`, 'utf8');
    for (const m of tekst.matchAll(/<PrzyciskPomocy\s+panel="([^"]+)"\s+tytul="([^"]+)"/g)) {
      wynik.push({ panel: m[1] as string, tytul: m[2] as string, plik });
    }
  }
  return wynik;
}

describe('pomoc paneli: mapowanie na interfejs (E12-03c)', () => {
  it('każdy panel z PANELE ma cel w interfejsie i żaden wpis nie dotyczy panelu spoza listy', () => {
    expect(Object.keys(CELE_PANELI).sort()).toEqual([...PANELE].sort());
    for (const cel of Object.values(CELE_PANELI)) expect(cel.region.length).toBeGreaterThan(0);
  });

  it('każdy panel z PANELE ma dokładnie jeden przycisk pomocy w kodzie, bez obcych slugów', () => {
    const przyciski = przyciskiWKodzie();
    expect(przyciski.map((p) => p.panel).sort()).toEqual(
      PANELE.filter((p) => !DO_PRZYCISKOW.includes(p)).sort(),
    );
  });

  it('tytuł przycisku = tytuł z danych pomocy (jedna prawda dla etykiety i treści)', () => {
    const dane = odczytajPomoc(pomocDane);
    if (!dane.ok) throw new Error(dane.blad.join('; '));
    const tytuly = new Map(dane.wartosc.panele.map((p) => [p.panel as string, p.tytul] as const));
    for (const p of przyciskiWKodzie()) expect(p.tytul, p.panel).toBe(tytuly.get(p.panel));
  });

  it('przejdzDoPanelu: gdy panelu nie ma, fokus trafia na kolumnę paneli, a wynik to false', () => {
    const panel = { focus: () => undefined } as unknown as HTMLElement;
    let fokus = 0;
    panel.focus = () => void (fokus += 1);
    const dok = {
      querySelector: () => null,
      querySelectorAll: () => [],
      getElementById: (id: string) => (id === 'panel' ? panel : null),
    } as unknown as Document;
    expect(przejdzDoPanelu('wymiary', dok)).toBe(false);
    expect(fokus).toBe(1);
  });

  /** Atrapa dokumentu: selektor → element (albo `null`). */
  const dokument = (elementy: Record<string, unknown>): Document =>
    ({
      querySelector: (sel: string) => elementy[sel] ?? null,
      querySelectorAll: () => [],
      getElementById: () => null,
    }) as unknown as Document;

  it('przejdzDoPanelu(listy): wybiera zakładkę „Listy kontrolne”, gdy nie jest wybrana (E21-08e)', () => {
    let klikniec = 0;
    const zakladka = {
      getAttribute: (n: string) => (n === 'aria-selected' ? 'false' : null),
      click: () => void (klikniec += 1),
    };
    przejdzDoPanelu('listy', dokument({ '[role="tab"][id$="-zakladka-listy"]': zakladka }));
    expect(klikniec).toBe(1);
  });

  it('przejdzDoPanelu(ustawienia): otwiera okno przyciskiem paska, o ile nie jest otwarte', () => {
    let klikniec = 0;
    const wejscie = { click: () => void (klikniec += 1) };
    przejdzDoPanelu('ustawienia', dokument({ '[data-wejscie-ustawien]': wejscie }));
    expect(klikniec).toBe(1);
    przejdzDoPanelu(
      'ustawienia',
      dokument({ '[data-wejscie-ustawien]': wejscie, '[data-testid="ustawienia-funkcji"]': {} }),
    );
    expect(klikniec).toBe(1);
  });
});
