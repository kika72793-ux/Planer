import { describe, expect, it } from 'vitest';
import { projektDemo } from '@/projekt/demo';
import {
  BudowaSchemat,
  IdZdjeciaSchemat,
  KrokBudowySchemat,
  MAKS_WPISOW_NOTATNIKA,
  MAKS_WYKONAWCOW,
  MAKS_ZDJEC_WPISU,
  opiszBledy,
  ProjektSchemat,
  WpisNotatnikaSchemat,
  WykonawcaSchemat,
  type Budowa,
  type WpisNotatnika,
  type Wykonawca,
} from '@/projekt/schemat';

// E16-01a (ADR-041): stan budowy w projekcie — schemat 15.

type Schemat = { safeParse: (x: unknown) => { success: boolean; error?: unknown } };
const bledy = (schemat: Schemat, x: unknown): string[] => {
  const w = schemat.safeParse(x);
  return w.success ? [] : opiszBledy(w.error as Parameters<typeof opiszBledy>[0]);
};

const wykonawca = (nad: Partial<Wykonawca> = {}): Wykonawca => ({
  id: 'wyk-1',
  name: 'Ekipa murarska',
  trade: 'murarz',
  contact: 'tel. 600 000 000',
  ...nad,
});

const wpis = (nad: Partial<WpisNotatnika> = {}): WpisNotatnika => ({
  id: 'wpis-1',
  date: '2027-05-12',
  stageId: 'stan-zero',
  stepId: 'fundamenty',
  kind: 'note',
  text: 'Wylany chudy beton.',
  photos: ['zdj-abcdef123456'],
  ...nad,
});

const budowa = (nad: Partial<Budowa> = {}): Budowa => ({
  processId: 'dom-jednorodzinny',
  start: '2027-04-01',
  steps: {
    fundamenty: {
      status: 'doing',
      planStart: '2027-05-01',
      planEnd: '2027-05-20',
      start: '2027-05-03',
      contractorId: 'wyk-1',
      notes: 'Beton B20',
      documents: ['projekt-budowlany'],
      remindOn: '2027-05-15',
    },
    'wypis-mpzp-wz': { status: 'done', start: '2026-12-01', end: '2026-12-01' },
  },
  contractors: [wykonawca()],
  journal: [wpis()],
  ...nad,
});

describe('KrokBudowySchemat (ADR-041)', () => {
  it('poprawny krok; sam status wystarcza', () => {
    expect(bledy(KrokBudowySchemat, budowa().steps.fundamenty)).toEqual([]);
    expect(bledy(KrokBudowySchemat, { status: 'todo' })).toEqual([]);
    expect(bledy(KrokBudowySchemat, { status: 'blocked' })).not.toEqual([]);
    expect(bledy(KrokBudowySchemat, { status: 'todo', delayed: true })).not.toEqual([]);
  });

  it('daty RRRR-MM-DD bez czasu i strefy: 2027-02-29 odrzucona, 2028-02-29 przyjęta', () => {
    const z = (start: string) => bledy(KrokBudowySchemat, { status: 'doing', start });
    expect(z('2027-02-29')).not.toEqual([]);
    expect(z('2028-02-29')).toEqual([]);
    for (const zla of [
      '2027-04-31',
      '2027-13-01',
      '2027-5-01',
      '2027-05-01T00:00',
      '2027-05-01Z',
    ]) {
      expect(z(zla), zla).not.toEqual([]);
    }
  });

  it('koniec = początek przyjęty, koniec < początek — błąd (plan i faktyczne)', () => {
    const k = (nad: Record<string, string>) => bledy(KrokBudowySchemat, { status: 'done', ...nad });
    expect(k({ start: '2027-05-01', end: '2027-05-01' })).toEqual([]);
    expect(k({ planStart: '2027-05-01', planEnd: '2027-05-01' })).toEqual([]);
    expect(k({ start: '2027-05-02', end: '2027-05-01' })).toEqual([expect.stringContaining('end')]);
    expect(k({ planStart: '2027-05-02', planEnd: '2027-04-30' })).toEqual([
      expect.stringContaining('planEnd'),
    ]);
    // Sam koniec albo sam początek — bez porównania.
    expect(k({ end: '2020-01-01' })).toEqual([]);
  });

  it('notatki ≤ 1000 znaków, dokumenty bez powtórzeń', () => {
    const k = (nad: Record<string, unknown>) =>
      bledy(KrokBudowySchemat, { status: 'todo', ...nad });
    expect(k({ notes: 'x'.repeat(1000) })).toEqual([]);
    expect(k({ notes: 'x'.repeat(1001) })).not.toEqual([]);
    expect(k({ notes: '' })).toEqual([]);
    expect(k({ documents: ['a', 'b'] })).toEqual([]);
    expect(k({ documents: ['a', 'a'] })).toEqual([expect.stringContaining('Powtórzony dokument')]);
  });
});

describe('WykonawcaSchemat i WpisNotatnikaSchemat (ADR-041)', () => {
  it('wykonawca: nazwa 1…120 znaków (nie same odstępy), kontakt ≤ 200', () => {
    expect(bledy(WykonawcaSchemat, wykonawca())).toEqual([]);
    expect(bledy(WykonawcaSchemat, { id: 'w', name: 'A' })).toEqual([]);
    expect(bledy(WykonawcaSchemat, wykonawca({ name: 'x'.repeat(120) }))).toEqual([]);
    expect(bledy(WykonawcaSchemat, wykonawca({ name: 'x'.repeat(121) }))).not.toEqual([]);
    expect(bledy(WykonawcaSchemat, wykonawca({ name: '   ' }))).not.toEqual([]);
    expect(bledy(WykonawcaSchemat, wykonawca({ contact: 'x'.repeat(200) }))).toEqual([]);
    expect(bledy(WykonawcaSchemat, wykonawca({ contact: 'x'.repeat(201) }))).not.toEqual([]);
  });

  it('wpis: tekst 2000 przyjęty, 2001 i pusty — błąd', () => {
    expect(bledy(WpisNotatnikaSchemat, wpis({ text: 'x'.repeat(2000) }))).toEqual([]);
    expect(bledy(WpisNotatnikaSchemat, wpis({ text: 'x'.repeat(2001) }))).not.toEqual([]);
    expect(bledy(WpisNotatnikaSchemat, wpis({ text: '' }))).not.toEqual([]);
    expect(bledy(WpisNotatnikaSchemat, wpis({ text: ' \n ' }))).not.toEqual([]);
    expect(bledy(WpisNotatnikaSchemat, wpis({ kind: 'warning' as 'note' }))).not.toEqual([]);
    expect(bledy(WpisNotatnikaSchemat, wpis({ date: '2027-02-29' }))).not.toEqual([]);
    const { stepId: _, ...bezKroku } = wpis();
    expect(bledy(WpisNotatnikaSchemat, bezKroku)).toEqual([]);
  });

  it(`wpis: ${MAKS_ZDJEC_WPISU} zdjęć przyjęte, 13 — błąd; id zdjęcia zdj-[a-z0-9]{12,32}, bez powtórzeń`, () => {
    const zdjecia = (n: number) =>
      Array.from({ length: n }, (_, i) => `zdj-${String(i).padStart(12, '0')}`);
    expect(MAKS_ZDJEC_WPISU).toBe(12);
    expect(bledy(WpisNotatnikaSchemat, wpis({ photos: zdjecia(12) }))).toEqual([]);
    expect(bledy(WpisNotatnikaSchemat, wpis({ photos: zdjecia(13) }))).not.toEqual([]);
    expect(bledy(WpisNotatnikaSchemat, wpis({ photos: [] }))).toEqual([]);
    expect(
      bledy(WpisNotatnikaSchemat, wpis({ photos: ['zdj-abcdef123456', 'zdj-abcdef123456'] })),
    ).toEqual([expect.stringContaining('Powtórzone zdjęcie')]);
    for (const ok of ['zdj-abcdef123456', `zdj-${'a'.repeat(32)}`]) {
      expect(IdZdjeciaSchemat.safeParse(ok).success, ok).toBe(true);
    }
    for (const zle of [
      'zdj-abcdef12345',
      `zdj-${'a'.repeat(33)}`,
      'zdj-ABCDEF123456',
      'foto-abcdef123456',
      'data:image/jpeg;base64,AAAA',
    ]) {
      expect(IdZdjeciaSchemat.safeParse(zle).success, zle).toBe(false);
    }
  });
});

describe('BudowaSchemat i construction w projekcie (ADR-041)', () => {
  it('poprawny plan; pusty plan (bez kroków, wykonawców i wpisów); projekt bez planu', () => {
    expect(bledy(BudowaSchemat, budowa())).toEqual([]);
    expect(
      bledy(BudowaSchemat, {
        processId: 'dom-jednorodzinny',
        steps: {},
        contractors: [],
        journal: [],
      }),
    ).toEqual([]);
    expect(bledy(ProjektSchemat, { ...projektDemo(), construction: budowa() })).toEqual([]);
    expect(bledy(ProjektSchemat, projektDemo())).toEqual([]);
    expect(bledy(ProjektSchemat, { ...projektDemo(), construction: null })).not.toEqual([]);
  });

  it('nieznany contractorId — błąd ze ścieżką kroku; znany — poprawne', () => {
    const b = budowa({ contractors: [wykonawca({ id: 'wyk-2' })] });
    expect(bledy(BudowaSchemat, b)).toEqual([
      expect.stringMatching(/steps\.fundamenty\.contractorId.*Nie ma wykonawcy „wyk-1”/),
    ]);
  });

  it('powtórzone id wykonawców i wpisów — błąd', () => {
    expect(bledy(BudowaSchemat, budowa({ contractors: [wykonawca(), wykonawca()] }))).toEqual([
      expect.stringContaining('contractors[1].id'),
    ]);
    expect(bledy(BudowaSchemat, budowa({ journal: [wpis(), wpis()] }))).toEqual([
      expect.stringContaining('journal[1].id'),
    ]);
    // Ten sam identyfikator wykonawcy i wpisu — osobne listy, poprawne.
    expect(bledy(BudowaSchemat, budowa({ journal: [wpis({ id: 'wyk-1' })] }))).toEqual([]);
  });

  it(`limity: ${MAKS_WYKONAWCOW} wykonawców i ${MAKS_WPISOW_NOTATNIKA} wpisów przyjęte, o jeden więcej — błąd`, () => {
    const wykonawcy = (n: number) =>
      Array.from({ length: n }, (_, i) => wykonawca({ id: i === 0 ? 'wyk-1' : `w-${i}` }));
    const wpisy = (n: number) => Array.from({ length: n }, (_, i) => wpis({ id: `wpis-${i}` }));
    expect(bledy(BudowaSchemat, budowa({ contractors: wykonawcy(50) }))).toEqual([]);
    expect(bledy(BudowaSchemat, budowa({ contractors: wykonawcy(51) }))).not.toEqual([]);
    expect(bledy(BudowaSchemat, budowa({ journal: wpisy(1000) }))).toEqual([]);
    expect(bledy(BudowaSchemat, budowa({ journal: wpisy(1001) }))).not.toEqual([]);
  });

  it('nieznany krok, etap i dokument procesu nie są błędem schematu (tylko ostrzeżenia)', () => {
    const b = budowa({
      steps: { 'krok-ktorego-nie-ma': { status: 'done', documents: ['dokument-x'] } },
      journal: [wpis({ stageId: 'etap-ktorego-nie-ma', stepId: 'krok-x' })],
    });
    expect(bledy(BudowaSchemat, b)).toEqual([]);
  });

  it('klucz kroku i id — format identyfikatora; data startu planu', () => {
    expect(bledy(BudowaSchemat, budowa({ steps: { 'Zły Krok': { status: 'todo' } } }))).not.toEqual(
      [],
    );
    expect(bledy(BudowaSchemat, budowa({ start: '2027-02-29' }))).not.toEqual([]);
    expect(bledy(BudowaSchemat, budowa({ processId: 'Dom' }))).not.toEqual([]);
    expect(bledy(BudowaSchemat, { ...budowa(), extra: 1 })).not.toEqual([]);
  });
});
