import { describe, expect, it } from 'vitest';
import { RODZAJE } from '@/scena3d/grafika/powierzchnie';
import { PomieszczenieSchemat } from '@/projekt/schemat';
import {
  domyslneWykonczenie,
  KATALOG_WYKONCZEN,
  KatalogWykonczenSchemat,
  pozycjaKatalogu,
  pozycjePowierzchni,
  rozstrzygnijWykonczenie,
  type Powierzchnia,
} from '@/wnetrza/wykonczenia';

const POWIERZCHNIE: Powierzchnia[] = ['floor', 'wall', 'ceiling'];
const FUNKCJE = PomieszczenieSchemat.shape.use.unwrap().options;

describe('katalog wykończeń — dane', () => {
  it('ma około 15 pozycji z unikalnymi id i każdą powierzchnią', () => {
    const { pozycje } = KATALOG_WYKONCZEN;
    expect(pozycje.length).toBeGreaterThanOrEqual(12);
    expect(new Set(pozycje.map((p) => p.id)).size).toBe(pozycje.length);
    for (const pw of POWIERZCHNIE) expect(pozycjePowierzchni(pw).length).toBeGreaterThanOrEqual(3);
  });

  it('każdy rodzaj PBR istnieje w scenie', () => {
    const rodzaje = new Set<string>(RODZAJE.map((r) => r.nazwa));
    for (const p of KATALOG_WYKONCZEN.pozycje) {
      expect(rodzaje.has(p.rodzaj), `${p.id}: ${p.rodzaj}`).toBe(true);
    }
  });

  it('brak nazw producentów', () => {
    const producenci =
      /tarkett|quick-?step|pergo|cersanit|opoczno|paradyz|tubadzin|dulux|tikkurila|śnieżka|sniezka|knauf|rigips|ceresit|baumit|atlas|kronospan|egger|barlinek|classen|panele? (?:dom|pro)/i;
    for (const p of KATALOG_WYKONCZEN.pozycje) {
      expect(`${p.id} ${p.nazwa}`).not.toMatch(producenci);
    }
  });

  it('każda funkcja pokoju ma domyślne wykończenie podłogi, ścian i sufitu, bez nadmiarowych', () => {
    expect(Object.keys(KATALOG_WYKONCZEN.domyslne).sort()).toEqual([...FUNKCJE].sort());
    for (const f of FUNKCJE) {
      for (const pw of POWIERZCHNIE) {
        expect(domyslneWykonczenie(f, pw).powierzchnia).toBe(pw);
      }
    }
    expect(domyslneWykonczenie(undefined, 'floor')).toBe(domyslneWykonczenie('other', 'floor'));
  });
});

describe('schemat katalogu', () => {
  const kopia = () => structuredClone(KATALOG_WYKONCZEN);

  it('przyjmuje katalog z pliku', () => {
    expect(KatalogWykonczenSchemat.safeParse(kopia()).success).toBe(true);
  });

  it('odrzuca powtórzone id, zły kolor i nadmiarowe pola', () => {
    const a = kopia();
    a.pozycje.push({ ...(a.pozycje[0] as (typeof a.pozycje)[number]) });
    expect(KatalogWykonczenSchemat.safeParse(a).success).toBe(false);
    const b = kopia();
    (b.pozycje[0] as { kolor: string }).kolor = 'czerwony';
    expect(KatalogWykonczenSchemat.safeParse(b).success).toBe(false);
    expect(KatalogWykonczenSchemat.safeParse({ ...kopia(), x: 1 }).success).toBe(false);
  });

  it('odrzuca domyślne wskazujące nieistniejącą pozycję albo złą powierzchnię', () => {
    const a = kopia();
    a.domyslne.living.floor = 'nie-ma';
    expect(KatalogWykonczenSchemat.safeParse(a).success).toBe(false);
    const b = kopia();
    b.domyslne.living.wall = b.domyslne.living.floor;
    expect(KatalogWykonczenSchemat.safeParse(b).success).toBe(false);
  });
});

describe('rozstrzygnijWykonczenie', () => {
  it('brak wykończenia → domyślne dla funkcji, bez ostrzeżenia', () => {
    const w = rozstrzygnijWykonczenie(undefined, 'floor', 'bathroom');
    expect(w.pozycja).toBe(domyslneWykonczenie('bathroom', 'floor'));
    expect(w.ostrzezenie).toBeUndefined();
  });

  it('znany materiał: rodzaj z katalogu, kolor z projektu ma pierwszeństwo', () => {
    const id = pozycjePowierzchni('floor')[0]?.id ?? '';
    const bez = rozstrzygnijWykonczenie({ material: id }, 'floor', 'living');
    expect(bez.kolor).toBe(pozycjaKatalogu(id)?.kolor);
    const z = rozstrzygnijWykonczenie({ material: id, color: '#123456' }, 'floor', 'living');
    expect(z).toMatchObject({ kolor: '#123456', rodzaj: pozycjaKatalogu(id)?.rodzaj });
    expect(z.ostrzezenie).toBeUndefined();
  });

  it('nieznany materiał i materiał na złą powierzchnię → wygląd domyślny + ostrzeżenie', () => {
    const nieznany = rozstrzygnijWykonczenie({ material: 'nie-ma' }, 'wall', 'kitchen');
    expect(nieznany.ostrzezenie).toMatch(/Nieznany materiał/);
    expect(nieznany.pozycja).toBeUndefined();
    expect(nieznany.kolor).toBe(domyslneWykonczenie('kitchen', 'wall').kolor);
    const zly = rozstrzygnijWykonczenie({ material: 'deska-dab' }, 'ceiling', undefined);
    expect(zly.ostrzezenie).toMatch(/nie jest przeznaczony na powierzchnię sufitu/);
  });

  it('brak rozjazdu: id w przykładzie istnieje', () => {
    expect(pozycjaKatalogu('deska-dab')?.powierzchnia).toBe('floor');
    expect(pozycjaKatalogu('nie-ma')).toBeUndefined();
  });
});
