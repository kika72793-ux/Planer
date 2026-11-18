import { describe, expect, it } from 'vitest';
import { ostrzezenieEksportu } from '@/app/eksportRodo';
import {
  biezacyEtap,
  filtrujWpisy,
  noweIdWpisu,
  PUSTY_FILTR,
  type WpisNotatnika,
} from '@/app/notatnikUi';
import { wczytajProces } from '@/budowa/proces';
import { projektDemo } from '@/projekt/demo';
import type { Projekt } from '@/projekt/schemat';
import procesDane from '../../../dane/budowa/proces.json';

const wpis = (id: string, date: string, kind: WpisNotatnika['kind'] = 'note'): WpisNotatnika => ({
  id,
  date,
  stageId: 'dzialka-formalnosci',
  kind,
  text: `tekst ${id}`,
  photos: [],
});

const zBudowa = (budowa: Partial<NonNullable<Projekt['construction']>>): Projekt => ({
  ...projektDemo(),
  construction: {
    processId: 'dom-jednorodzinny',
    steps: {},
    contractors: [],
    journal: [],
    ...budowa,
  },
});

describe('notatnik budowy — logika (E16-04b/E16-05)', () => {
  it('filtr i kolejność: najnowsze pierwsze, przy tej samej dacie później dodane wyżej', () => {
    const w = [
      wpis('a', '2026-01-01'),
      wpis('b', '2026-02-01', 'problem'),
      wpis('c', '2026-02-01'),
    ];
    expect(filtrujWpisy(w, PUSTY_FILTR).map((x) => x.id)).toEqual(['c', 'b', 'a']);
    expect(filtrujWpisy(w, { ...PUSTY_FILTR, rodzaj: 'problem' }).map((x) => x.id)).toEqual(['b']);
    expect(filtrujWpisy(w, { ...PUSTY_FILTR, od: '2026-02-01' }).map((x) => x.id)).toEqual([
      'c',
      'b',
    ]);
    expect(filtrujWpisy(w, { ...PUSTY_FILTR, doDnia: '2026-01-31' }).map((x) => x.id)).toEqual([
      'a',
    ]);
    expect(filtrujWpisy(w, { ...PUSTY_FILTR, etap: 'inny' })).toEqual([]);
  });

  it('id wpisu jest losowe i nie używa zajętych', () => {
    const id = noweIdWpisu([wpis('wpis-1', '2026-01-01')]);
    expect(id).toMatch(/^wpis-[a-z0-9]{8}$/);
    expect(noweIdWpisu([])).not.toBe(noweIdWpisu([]));
  });

  it('bieżący etap: pierwszy z niezrobionymi krokami', async () => {
    const w = await wczytajProces(async () => procesDane);
    if (!w.ok) throw new Error(w.blad.join('; '));
    expect(biezacyEtap(w.wartosc, projektDemo(), '2026-12-01')).toBe('dzialka-formalnosci');
  });

  it('ostrzeżenie RODO: kontakty, zdjęcia i historia zmian; bez nich null', () => {
    expect(ostrzezenieEksportu(projektDemo())).toBeNull();
    expect(ostrzezenieEksportu(zBudowa({}))).toBeNull();
    expect(
      ostrzezenieEksportu(zBudowa({ contractors: [{ id: 'w-1', name: 'A', contact: 'tel. 1' }] })),
    ).toContain('RODO');
    expect(
      ostrzezenieEksportu(
        zBudowa({ journal: [{ ...wpis('w', '2026-01-01'), photos: ['zdj-aaaaaaaaaaaa'] }] }),
      ),
    ).toContain('1 zdjęcie');
    // Usunięty z planu kontakt zostaje w historii zmian pliku (także w `batch`).
    const zHistoria: Projekt = {
      ...zBudowa({}),
      history: [
        {
          op: {
            type: 'batch',
            ops: [{ type: 'setContractor', contractor: { id: 'w-1', name: 'A', contact: 'x' } }],
          },
          time: '2026-01-01T00:00:00.000Z',
        },
      ],
    };
    expect(ostrzezenieEksportu(zHistoria)).toContain('historii zmian');
    // E23-06a: dane tylko w historii → wskazanie wyjścia (plik bez historii / wyczyszczenie).
    expect(ostrzezenieEksportu(zHistoria)).toContain('wyczyścić w Historii wersji');
    expect(ostrzezenieEksportu({ ...zHistoria, history: [] })).toBeNull();
    // Wydatki (E17-03b): w planie i w historii zmian.
    const wydatek = {
      id: 'wydatek-1',
      date: '2027-01-01',
      stageId: 'stan-zero',
      kind: 'expense' as const,
      amount: 100,
      includesVat: true,
      description: 'Beton',
      photos: ['zdj-aaaaaaaaaaaa'],
    };
    const koszty = {
      priceSetId: 'x',
      region: 'PL' as const,
      prices: {},
      vatRates: {},
      variants: {},
      budget: {},
      items: [],
      expenses: [wydatek],
    };
    expect(ostrzezenieEksportu({ ...projektDemo(), costs: koszty })).toContain('1 skan');
    expect(
      ostrzezenieEksportu({
        ...projektDemo(),
        history: [
          { op: { type: 'setExpense', expense: wydatek }, time: '2026-01-01T00:00:00.000Z' },
        ],
      }),
    ).toContain('wydatki');
    // Baza cen (E18): sklepy, notowania i historia ich zmian.
    const sklep = { id: 'sklep-1', name: 'A', region: 'PL' as const, kind: 'store' as const };
    const zBaza = (shops: (typeof sklep)[], quotes: never[] = []): Projekt => ({
      ...projektDemo(),
      costs: { ...koszty, expenses: [], shops, quotes },
    });
    expect(ostrzezenieEksportu(zBaza([]))).toBeNull();
    expect(ostrzezenieEksportu(zBaza([sklep]))).toContain('bazę cen (sklepy: 1, notowania: 0');
    expect(
      ostrzezenieEksportu({
        ...projektDemo(),
        history: [
          {
            op: { type: 'batch', ops: [{ type: 'removeShop', shopId: 'sklep-1' }] },
            time: '2026-01-01T00:00:00.000Z',
          },
        ],
      }),
    ).toContain('bazę cen');
    const wpisWHistorii: Projekt = {
      ...zBudowa({}),
      history: [
        {
          op: { type: 'setJournalEntry', entry: wpis('w', '2026-01-01') },
          time: '2026-01-01T00:00:00.000Z',
        },
      ],
    };
    expect(ostrzezenieEksportu(wpisWHistorii)).toContain('treść wpisów');
  });
});
