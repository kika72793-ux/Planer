import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { cofnij, nowaHistoria, wykonaj } from '@/projekt/historia';
import type { Dom, Mebel, Projekt } from '@/projekt/schemat';
import { przedmiarKondygnacji } from '@/wnetrza/powierzchnie';
import {
  KATALOG_STYLOW,
  KatalogStylowSchemat,
  kolorMebla,
  KOLOR_NIEZNANEGO_MEBLA,
  materialStylu,
  operacjeStylu,
  stylPoId,
} from '@/wnetrza/style';
import { pozycjaKatalogu, rozstrzygnijWykonczenie } from '@/wnetrza/wykonczenia';
import { wczytajTekst } from '@/zapis/plik';

const WZORCE = fileURLToPath(new URL('../../wzorcowe/', import.meta.url));
const ROLE = ['korpus', 'front', 'blat', 'tapicerka', 'rama'] as const;

describe('dane stylów', () => {
  it('5–6 stylów z unikalnymi id', () => {
    const { style } = KATALOG_STYLOW;
    expect(style.length).toBeGreaterThanOrEqual(5);
    expect(style.length).toBeLessThanOrEqual(6);
    expect(new Set(style.map((s) => s.id)).size).toBe(style.length);
  });

  it('wszystkie materiały istnieją w katalogu wykończeń i pasują do powierzchni', () => {
    for (const s of KATALOG_STYLOW.style) {
      const wpisy: [string, string, 'floor' | 'wall' | 'ceiling'][] = [];
      for (const pw of ['floor', 'wall', 'ceiling'] as const) {
        wpisy.push([`${s.id}/domyslne`, s.wykonczenia.domyslne[pw], pw]);
      }
      for (const [funkcja, czesc] of Object.entries(s.wykonczenia.wgFunkcji ?? {})) {
        for (const [pw, id] of Object.entries(czesc ?? {})) {
          wpisy.push([`${s.id}/${funkcja}`, id, pw as 'floor' | 'wall' | 'ceiling']);
        }
      }
      for (const [gdzie, id, pw] of wpisy) {
        expect(pozycjaKatalogu(id)?.powierzchnia, `${gdzie}: ${id}`).toBe(pw);
      }
    }
  });

  it('kolory #rrggbb i każda rola koloru', () => {
    for (const s of KATALOG_STYLOW.style) {
      expect(Object.keys(s.kolory).sort()).toEqual([...ROLE].sort());
      for (const k of Object.values(s.kolory)) expect(k).toMatch(/^#[0-9a-f]{6}$/);
    }
  });

  it('schemat odrzuca duplikat id, zły kolor i brak roli', () => {
    const [s] = KATALOG_STYLOW.style;
    if (!s) throw new Error('brak stylu');
    expect(KatalogStylowSchemat.safeParse({ opis: '', style: [s, s] }).success).toBe(false);
    const zlyKolor = { ...s, kolory: { ...s.kolory, front: '#FFF' } };
    expect(KatalogStylowSchemat.safeParse({ opis: '', style: [zlyKolor] }).success).toBe(false);
    const { rama: _r, ...bezRamy } = s.kolory;
    expect(
      KatalogStylowSchemat.safeParse({ opis: '', style: [{ ...s, kolory: bezRamy }] }).success,
    ).toBe(false);
  });
});

describe('rozstrzyganie wykończeń: nadpisanie → styl → domyślne (tabela ręczna)', () => {
  const nad = {
    floor: { material: 'deska-ciemna' },
    wall: { material: 'farba-biala', color: '#112233' },
    ceiling: { material: 'sufit-drewniany' },
  };
  const wynik = (
    w: typeof nad.floor | undefined,
    pw: 'floor' | 'wall' | 'ceiling',
    stylId?: string,
  ) => {
    const r = rozstrzygnijWykonczenie(w, pw, 'living', stylId);
    return [r.pozycja?.id, r.rodzaj, r.kolor];
  };

  it.each([
    // [powierzchnia, nadpisanie, bez stylu (domyślne living), styl „loft”]
    [
      'floor',
      nad.floor,
      ['deska-ciemna', 'drewno', '#5a3e2b'],
      ['deska-ciemna', 'drewno', '#5a3e2b'],
    ],
    ['wall', nad.wall, ['farba-biala', 'tynk', '#112233'], ['farba-biala', 'tynk', '#112233']],
    [
      'ceiling',
      nad.ceiling,
      ['sufit-drewniany', 'drewno', '#c9a574'],
      ['sufit-drewniany', 'drewno', '#c9a574'],
    ],
  ] as const)('%s z nadpisaniem: nadpisanie wygrywa ze stylem', (pw, w, bez, zeStylem) => {
    expect(wynik(w, pw)).toEqual(bez);
    expect(wynik(w, pw, 'loft')).toEqual(zeStylem);
  });

  it.each([
    ['floor', ['deska-dab', 'drewno', '#b98c55'], ['wylewka-cementowa', 'beton', '#a3a3a0']],
    ['wall', ['farba-biala', 'tynk', '#f4f2ec'], ['tynk-gipsowy', 'tynk', '#e8e4dc']],
    ['ceiling', ['plyta-gk-malowana', 'tynk', '#f7f6f2'], ['tynk-sufitowy', 'tynk', '#efede8']],
  ] as const)('%s bez nadpisania: styl nad domyślnym', (pw, domyslne, loft) => {
    expect(wynik(undefined, pw)).toEqual(domyslne);
    expect(wynik(undefined, pw, 'loft')).toEqual(loft);
  });

  it('styl wg funkcji pokoju (łazienka w stylu loft)', () => {
    const f = rozstrzygnijWykonczenie(undefined, 'floor', 'bathroom', 'loft');
    const s = rozstrzygnijWykonczenie(undefined, 'wall', 'bathroom', 'loft');
    expect([f.pozycja?.id, f.kolor]).toEqual(['plytki-gres-grafit', '#55595e']);
    expect([s.pozycja?.id, s.kolor]).toEqual(['plytki-scienne-biale', '#f0f0ee']);
    // Pokój bez funkcji używa domyślnych materiałów stylu.
    expect(rozstrzygnijWykonczenie(undefined, 'floor', undefined, 'loft').pozycja?.id).toBe(
      'wylewka-cementowa',
    );
  });

  it('nieznany styl → jak bez stylu + ostrzeżenie; błędne nadpisanie wraca do stylu', () => {
    const bez = rozstrzygnijWykonczenie(undefined, 'floor', 'living');
    const nieznany = rozstrzygnijWykonczenie(undefined, 'floor', 'living', 'nie-ma');
    expect({ ...nieznany, ostrzezenie: undefined }).toEqual({ ...bez, ostrzezenie: undefined });
    expect(nieznany.ostrzezenie).toContain('Nieznany styl');
    expect(bez.ostrzezenie).toBeUndefined();
    const zle = rozstrzygnijWykonczenie({ material: 'nie-ma' }, 'floor', 'living', 'loft');
    expect(zle.pozycja).toBeUndefined();
    expect(zle.kolor).toBe('#a3a3a0');
    expect(zle.ostrzezenie).toContain('Nieznany materiał');
  });

  it('materialStylu i stylPoId', () => {
    const loft = stylPoId('loft');
    if (!loft) throw new Error('brak stylu');
    expect(materialStylu(loft, 'floor', 'garage')).toBe('wylewka-cementowa');
    expect(materialStylu(loft, 'wall', 'bedroom')).toBe('tynk-gipsowy');
    expect(stylPoId(undefined)).toBeUndefined();
    expect(stylPoId('nie-ma')).toBeUndefined();
  });
});

describe('kolor mebla: color → styl → katalog', () => {
  const front = { rolaKoloru: 'front', kolorDomyslny: '#f2f2ee' } as const;
  const tapicerka = { rolaKoloru: 'tapicerka', kolorDomyslny: '#7b8794' } as const;

  it('trzy poziomy dla dwóch ról (ręcznie z style.json)', () => {
    expect(kolorMebla({ color: '#123456' }, front, 'loft')).toEqual({
      kolor: '#123456',
      zrodlo: 'mebel',
    });
    expect(kolorMebla({}, front, 'loft')).toEqual({ kolor: '#3f4348', zrodlo: 'styl' });
    expect(kolorMebla({}, tapicerka, 'loft')).toEqual({ kolor: '#6b4f33', zrodlo: 'styl' });
    expect(kolorMebla({}, front)).toEqual({ kolor: '#f2f2ee', zrodlo: 'katalog' });
  });

  it('nieznany styl → kolor katalogu + ostrzeżenie; nieznana pozycja → neutralny', () => {
    const r = kolorMebla({}, front, 'nie-ma');
    expect(r).toMatchObject({ kolor: '#f2f2ee', zrodlo: 'katalog' });
    expect(r.ostrzezenie).toContain('Nieznany styl');
    expect(kolorMebla({}, undefined, 'loft')).toEqual({
      kolor: KOLOR_NIEZNANEGO_MEBLA,
      zrodlo: 'katalog',
    });
    expect(kolorMebla({}, undefined, 'nie-ma').ostrzezenie).toContain('Nieznany styl');
  });
});

describe('przedmiar ze stylem', () => {
  function wzorzec(): Projekt {
    const w = wczytajTekst(readFileSync(`${WZORCE}meble-kolizje.planer.json`, 'utf8'));
    if (!w.ok) throw new Error('wzorzec się nie wczytał');
    return w.wartosc.projekt;
  }
  const salon = (p: Projekt, floor = 'dom-1-parter') =>
    przedmiarKondygnacji(p, 'dom-1', floor).pomieszczenia[0];

  it('bez stylu — materiały domyślne (wynik jak dotąd); ze stylem — materiał stylu', () => {
    const p = wzorzec();
    expect(salon(p)?.wykonczenia.floor.pozycja?.id).toBe('panele-laminowane');
    const zeStylem = structuredClone(p);
    (zeStylem.objects[0] as Dom).interiorStyle = 'loft';
    const s = salon(zeStylem);
    expect(s?.wykonczenia.floor.pozycja?.id).toBe('wylewka-cementowa');
    expect(s?.wykonczenia.wall.pozycja?.id).toBe('tynk-gipsowy');
    expect(s?.wykonczenia.ceiling.pozycja?.id).toBe('tynk-sufitowy');
    expect(s?.ostrzezenia).toEqual([]);
  });

  it('nadpisanie pokoju wygrywa ze stylem; nieznany styl daje ostrzeżenie i wygląd bez stylu', () => {
    const p = wzorzec();
    const dom = p.objects[0] as Dom;
    const parter = dom.floors[0] as Dom['floors'][number];
    parter.rooms[0] = {
      ...(parter.rooms[0] as (typeof parter.rooms)[number]),
      floorFinish: { material: 'deska-ciemna' },
    };
    dom.interiorStyle = 'loft';
    expect(salon(p)?.wykonczenia.floor.pozycja?.id).toBe('deska-ciemna');
    expect(salon(p)?.wykonczenia.wall.pozycja?.id).toBe('tynk-gipsowy');
    dom.interiorStyle = 'nie-ma';
    const s = salon(p);
    expect(s?.wykonczenia.wall.pozycja?.id).toBe('farba-biala');
    expect(s?.ostrzezenia.some((o) => o.includes('Nieznany styl'))).toBe(true);
  });
});

describe('operacjeStylu', () => {
  const mebel = (i: number, color?: string): Mebel => ({
    id: `m-${i}`,
    catalogId: 'szafka-dolna-60',
    pos: [100 + (i % 20) * 10, 100],
    rot: 0,
    size: [600, 630, 850],
    ...(color ? { color } : {}),
  });

  function projektZNadpisaniami(): Projekt {
    const w = wczytajTekst(readFileSync(`${WZORCE}meble-kolizje.planer.json`, 'utf8'));
    if (!w.ok) throw new Error('wzorzec się nie wczytał');
    const p = structuredClone(w.wartosc.projekt);
    const dom = p.objects[0] as Dom;
    const parter = dom.floors[0] as Dom['floors'][number];
    parter.rooms[0] = {
      ...(parter.rooms[0] as NonNullable<(typeof parter.rooms)[0]>),
      floorFinish: { material: 'deska-ciemna' },
      wallFinish: { material: 'farba-biala', color: '#112233' },
    };
    parter.furniture = [mebel(1, '#aa0000'), mebel(2), mebel(3, '#00aa00')];
    return p;
  }

  it('bez czyszczenia — jedna setInteriorStyle; null = bez stylu', () => {
    const dom = projektZNadpisaniami().objects[0] as Dom;
    expect(operacjeStylu(dom, 'loft')).toEqual([
      { type: 'setInteriorStyle', objectId: 'dom-1', style: 'loft' },
    ]);
    expect(operacjeStylu(dom, null)).toEqual([
      { type: 'setInteriorStyle', objectId: 'dom-1', style: null },
    ]);
  });

  it('z czyszczeniem — batch: styl, pokój bez wykończeń, meble bez koloru; jedno cofnięcie', () => {
    const p = projektZNadpisaniami();
    const dom = p.objects[0] as Dom;
    const ops = operacjeStylu(dom, 'loft', { wyczyscNadpisania: true });
    expect(ops).toHaveLength(1);
    const batch = ops[0];
    if (batch?.type !== 'batch') throw new Error('oczekiwano batch');
    // 1 styl + 1 pokój z wykończeniami + 2 meble z kolorem.
    expect(batch.ops.map((o) => o.type)).toEqual([
      'setInteriorStyle',
      'setRoom',
      'setFurniture',
      'setFurniture',
    ]);
    const start = nowaHistoria(p);
    const w = wykonaj(start, batch, new Date('2026-11-09T10:00:00Z'));
    if (!w.ok) throw new Error(w.blad.komunikaty.join('\n'));
    const po = w.wartosc.projekt.objects[0] as Dom;
    expect(po.interiorStyle).toBe('loft');
    const parter = po.floors[0] as Dom['floors'][number];
    expect(parter.rooms[0]?.floorFinish).toBeUndefined();
    expect(parter.rooms[0]?.wallFinish).toBeUndefined();
    expect(parter.furniture.map((m) => m.color)).toEqual([undefined, undefined, undefined]);
    expect(cofnij(w.wartosc).projekt).toEqual(p);
  });

  it('z czyszczeniem, ale bez nadpisań — tylko setInteriorStyle', () => {
    const p = projektZNadpisaniami();
    const dom = structuredClone(p.objects[0] as Dom);
    for (const k of dom.floors) {
      k.furniture = k.furniture.map(({ color: _c, ...m }) => m);
      k.rooms = k.rooms.map(({ floorFinish: _f, wallFinish: _w, ceilingFinish: _s, ...r }) => r);
    }
    expect(operacjeStylu(dom, 'loft', { wyczyscNadpisania: true })).toEqual([
      { type: 'setInteriorStyle', objectId: 'dom-1', style: 'loft' },
    ]);
  });

  /** Dom z `n` kondygnacjami po 150 mebli z kolorem (id kondygnacji `k-i`). */
  function duzyDom(n: number): Dom {
    const p = projektZNadpisaniami();
    const dom = p.objects[0] as Dom;
    const wzor = dom.floors[1] as Dom['floors'][number];
    dom.floors = Array.from({ length: n }, (_, f) => ({
      ...wzor,
      id: f === 0 ? 'dom-1-parter' : `k-${f}`,
      name: `K${f}`,
      kind: f === 0 ? ('ground' as const) : ('upper' as const),
      rooms: [],
      stairs: [],
      furniture: Array.from({ length: 150 }, (_, i) => mebel(f * 1000 + i, '#abcdef')),
    }));
    dom.walls = [];
    return dom;
  }

  it('największy poprawny dom (6 × 150 mebli): jedna paczka 901 operacji', () => {
    const ops = operacjeStylu(duzyDom(6), 'loft', { wyczyscNadpisania: true });
    expect(ops).toHaveLength(1);
    expect(ops[0]?.type === 'batch' && ops[0].ops.length).toBe(1 + 6 * 150);
  });

  it('duży dom (2 × 150 mebli): batch wykonuje się i cofa jednym krokiem', () => {
    const dom = duzyDom(2);
    const p = projektZNadpisaniami();
    p.objects[0] = dom;
    const ops = operacjeStylu(dom, 'loft', { wyczyscNadpisania: true });
    expect(ops).toHaveLength(1);
    const batch = ops[0];
    if (batch?.type !== 'batch') throw new Error('oczekiwano batch');
    expect(batch.ops).toHaveLength(1 + 2 * 150);
    const start = nowaHistoria(p);
    const w = wykonaj(start, batch, new Date('2026-11-09T10:00:00Z'));
    if (!w.ok) throw new Error(w.blad.komunikaty.join('\n'));
    const po = w.wartosc.projekt.objects[0] as Dom;
    expect(po.interiorStyle).toBe('loft');
    expect(po.floors.every((k) => k.furniture.every((m) => m.color === undefined))).toBe(true);
    expect(cofnij(w.wartosc).projekt).toEqual(p);
  });

  it('powyżej limitu batch (1000): dzieli na paczki ≤ 1000, styl w pierwszej', () => {
    const dom = duzyDom(8); // poza schematem — sprawdzamy tylko podział
    const ops = operacjeStylu(dom, 'loft', { wyczyscNadpisania: true });
    expect(ops).toHaveLength(2);
    const rozmiary = ops.map((o) => (o.type === 'batch' ? o.ops.length : -1));
    expect(rozmiary).toEqual([1000, 201]);
    const pierwsza = ops[0];
    expect(pierwsza?.type === 'batch' && pierwsza.ops[0]).toEqual({
      type: 'setInteriorStyle',
      objectId: 'dom-1',
      style: 'loft',
    });
  });
});
