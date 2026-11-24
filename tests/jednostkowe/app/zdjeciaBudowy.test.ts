import 'fake-indexeddb/auto';
import { createStore, set, type UseStore } from 'idb-keyval';
import { describe, expect, it } from 'vitest';
import {
  dodajZdjecie,
  KOMUNIKAT_BRAKU_MIEJSCA,
  KOMUNIKAT_ODCZYTU,
  odczytajNaglowekJpeg,
  opcjeDekodowania,
  sprzatnijZdjecia,
  usunZdjecie,
  wczytajZdjecie,
  wymiaryPoZmniejszeniu,
  zadajTrwalosc,
  zajetosc,
  type Przetwarzacz,
} from '@/app/zdjeciaBudowy';
import { projektDemo } from '@/projekt/demo';
import { nowaHistoria, wykonaj, type StanHistorii } from '@/projekt/historia';
import type { Projekt } from '@/projekt/schemat';
import { utworzMigawke } from '@/zapis/autozapis';

let licznik = 0;
const nowyMagazyn = (): UseStore => createStore(`zdj-test-${++licznik}`, 'zdjecia');
const nowyAutozapis = (): UseStore => createStore(`zdj-autozapis-${++licznik}`, 'autozapis');

const CZAS = new Date('2026-11-10T12:00:00.000Z');
const PLIK = new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'image/jpeg' });

function przetwarzacz(szer: number, wys: number): Przetwarzacz & { wywolania: number[][] } {
  const wywolania: number[][] = [];
  return {
    wywolania,
    wymiary: async () => ({ szerokosc: szer, wysokosc: wys }),
    zmniejsz: async (_z, s, w) => {
      wywolania.push([s, w]);
      return new Blob([new Uint8Array(s % 7 || 1)], { type: 'image/jpeg' });
    },
  };
}

const dodaj = (id: string, sklep: UseStore) =>
  dodajZdjecie(PLIK, { id, sklep, przetwarzacz: przetwarzacz(800, 600), czas: CZAS });

function zWpisem(id: string): StanHistorii {
  let h = nowaHistoria(projektDemo());
  const kroki = [
    { type: 'setConstructionPlan', plan: { processId: 'dom-jednorodzinny' } },
    {
      type: 'setJournalEntry',
      entry: {
        id: 'wpis-1',
        date: '2027-05-12',
        stageId: 'stan-zero',
        kind: 'note',
        text: 'Beton.',
        photos: [id],
      },
    },
  ];
  for (const op of kroki) {
    const w = wykonaj(h, op, CZAS);
    if (!w.ok) throw new Error(w.blad.komunikaty.join('; '));
    h = w.wartosc;
  }
  return h;
}

const IDY = {
  a: 'zdj-aaaaaaaaaaaa',
  b: 'zdj-bbbbbbbbbbbb',
  c: 'zdj-cccccccccccc',
  d: 'zdj-dddddddddddd',
};

describe('zdjeciaBudowy: zapis i odczyt', () => {
  it('zapis → odczyt zwraca metadane, obraz i miniaturę', async () => {
    const sklep = nowyMagazyn();
    const dodane = await dodaj(IDY.a, sklep);
    expect(dodane.ok).toBe(true);
    const odczyt = await wczytajZdjecie(IDY.a, sklep);
    expect(odczyt.ok && odczyt.wartosc?.meta).toMatchObject({
      id: IDY.a,
      szerokoscPx: 800,
      wysokoscPx: 600,
      dodano: CZAS.toISOString(),
    });
    expect(odczyt.ok && odczyt.wartosc?.obraz).toBeInstanceOf(Blob);
    expect(odczyt.ok && odczyt.wartosc?.miniatura).toBeInstanceOf(Blob);
  });

  it('generuje id zgodne ze schematem, gdy nie podano', async () => {
    const w = await dodajZdjecie(PLIK, {
      sklep: nowyMagazyn(),
      przetwarzacz: przetwarzacz(100, 100),
    });
    expect(w.ok && w.wartosc.id).toMatch(/^zdj-[a-z0-9]{12,32}$/);
  });

  it('4000×3000 → 2048×1536, miniatura 320×240; mały obraz nie jest powiększany', async () => {
    const p = przetwarzacz(4000, 3000);
    const w = await dodajZdjecie(PLIK, { sklep: nowyMagazyn(), przetwarzacz: p });
    expect(w.ok && w.wartosc).toMatchObject({
      szerokoscPx: 2048,
      wysokoscPx: 1536,
      miniaturaSzerokoscPx: 320,
      miniaturaWysokoscPx: 240,
    });
    expect(p.wywolania).toEqual([
      [2048, 1536],
      [320, 240],
    ]);
    expect(wymiaryPoZmniejszeniu(200, 100, 2048)).toEqual({ szerokosc: 200, wysokosc: 100 });
    expect(wymiaryPoZmniejszeniu(3000, 4000, 2048)).toEqual({ szerokosc: 1536, wysokosc: 2048 });
  });

  it('brak wpisu i uszkodzony wpis → null zamiast wyjątku', async () => {
    const sklep = nowyMagazyn();
    expect(await wczytajZdjecie(IDY.a, sklep)).toEqual({ ok: true, wartosc: null });
    await set(IDY.b, 'śmieci', sklep);
    await set(IDY.c, { id: IDY.c, szerokoscPx: -1 }, sklep);
    expect(await wczytajZdjecie(IDY.b, sklep)).toEqual({ ok: true, wartosc: null });
    expect(await wczytajZdjecie(IDY.c, sklep)).toEqual({ ok: true, wartosc: null });
    expect(await wczytajZdjecie('nie-id', sklep)).toEqual({ ok: true, wartosc: null });
  });

  it('brak miejsca → błąd Wynik, bez wyjątku', async () => {
    const pelny: UseStore = () => Promise.reject(new Error('QuotaExceededError'));
    const w = await dodajZdjecie(PLIK, { sklep: pelny, przetwarzacz: przetwarzacz(10, 10) });
    expect(!w.ok && w.blad).toBe(KOMUNIKAT_BRAKU_MIEJSCA);
    const o = await wczytajZdjecie(IDY.a, pelny);
    expect(o.ok).toBe(false);
    expect((await usunZdjecie(IDY.a, pelny)).ok).toBe(false);
  });

  it('zły typ pliku i błąd dekodowania → błąd Wynik', async () => {
    const sklep = nowyMagazyn();
    const zly = await dodajZdjecie(new Blob(['x'], { type: 'text/plain' }), { sklep });
    expect(zly.ok).toBe(false);
    const popsuty: Przetwarzacz = {
      wymiary: () => Promise.reject(new Error('nie obraz')),
      zmniejsz: () => Promise.reject(new Error('nie obraz')),
    };
    expect((await dodajZdjecie(PLIK, { sklep, przetwarzacz: popsuty })).ok).toBe(false);
  });

  it('usunZdjecie usuwa wpis', async () => {
    const sklep = nowyMagazyn();
    await dodaj(IDY.a, sklep);
    expect((await usunZdjecie(IDY.a, sklep)).ok).toBe(true);
    expect(await wczytajZdjecie(IDY.a, sklep)).toEqual({ ok: true, wartosc: null });
  });
});

describe('zdjeciaBudowy: trwałość i zajętość', () => {
  it('bez navigator.storage → false / null; z obsługą → wartości przeglądarki', async () => {
    expect(await zadajTrwalosc()).toEqual({ ok: true, wartosc: false });
    expect(await zajetosc()).toEqual({ ok: true, wartosc: null });
    const poprzedni = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: {
        storage: { persist: async () => true, estimate: async () => ({ usage: 5, quota: 50 }) },
      },
    });
    try {
      expect(await zadajTrwalosc()).toEqual({ ok: true, wartosc: true });
      expect(await zajetosc()).toEqual({ ok: true, wartosc: { uzyteBajty: 5, limitBajtow: 50 } });
    } finally {
      if (poprzedni) Object.defineProperty(globalThis, 'navigator', poprzedni);
      else Reflect.deleteProperty(globalThis, 'navigator');
    }
  });
});

describe('zdjeciaBudowy: sprzątanie', () => {
  const sprzatnij = (
    sklep: UseStore,
    sklepAutozapisu: UseStore,
    projekt: Projekt,
    historia?: StanHistorii,
  ) =>
    sprzatnijZdjecia({
      projekt,
      historia,
      sklep,
      sklepAutozapisu,
      teraz: new Date(CZAS.getTime() + 86_400_000),
    });

  const istnieje = async (id: string, sklep: UseStore) => {
    const o = await wczytajZdjecie(id, sklep);
    return o.ok && o.wartosc !== null;
  };

  it('usuwa tylko nieużywane; zostawia zdjęcia projektu, migawki i cofniętego wpisu', async () => {
    const sklep = nowyMagazyn();
    const autozapis = nowyAutozapis();
    for (const id of Object.values(IDY)) await dodaj(id, sklep);

    // a: w bieżącym projekcie
    const h = zWpisem(IDY.a);
    // b: tylko w migawce
    const sMigawki = zWpisem(IDY.b).projekt;
    expect((await utworzMigawke(sMigawki, 'reczna', CZAS, autozapis)).ok).toBe(true);
    // c: wpis usunięty, ale dostępny przez cofnij
    let hc = zWpisem(IDY.c);
    const usun = wykonaj(hc, { type: 'removeJournalEntry', entryId: 'wpis-1' }, CZAS);
    if (!usun.ok) throw new Error('usunięcie');
    hc = usun.wartosc;
    expect(JSON.stringify(hc.projekt.construction)).not.toContain(IDY.c);

    const wynik = await sprzatnij(sklep, autozapis, h.projekt, {
      ...h,
      cofnij: [...h.cofnij, ...hc.cofnij],
    });
    expect(wynik).toEqual({ ok: true, wartosc: { usuniete: 1, zachowane: 3 } });
    expect(await istnieje(IDY.a, sklep)).toBe(true);
    expect(await istnieje(IDY.b, sklep)).toBe(true);
    expect(await istnieje(IDY.c, sklep)).toBe(true);
    expect(await istnieje(IDY.d, sklep)).toBe(false);
  });

  it('zdjęcie po cofnięciu (stos ponów) też jest chronione', async () => {
    const sklep = nowyMagazyn();
    const autozapis = nowyAutozapis();
    await dodaj(IDY.a, sklep);
    const h = zWpisem(IDY.a);
    const ostatni = h.cofnij.at(-1);
    if (!ostatni) throw new Error('brak kroku');
    const bez: StanHistorii = { projekt: projektDemo(), cofnij: [], ponow: [ostatni] };
    const w = await sprzatnij(sklep, autozapis, bez.projekt, bez);
    expect(w).toEqual({ ok: true, wartosc: { usuniete: 0, zachowane: 1 } });
  });

  it('nie rusza świeżych zdjęć (wpis mógł jeszcze nie trafić do projektu)', async () => {
    const sklep = nowyMagazyn();
    await dodaj(IDY.a, sklep);
    const w = await sprzatnijZdjecia({
      projekt: projektDemo(),
      sklep,
      sklepAutozapisu: nowyAutozapis(),
      teraz: new Date(CZAS.getTime() + 60_000),
    });
    expect(w).toEqual({ ok: true, wartosc: { usuniete: 0, zachowane: 1 } });
  });

  it('usuwa uszkodzony wpis niczyj; gdy migawek nie da się odczytać — nic nie usuwa', async () => {
    const sklep = nowyMagazyn();
    await set(IDY.a, 'śmieci', sklep);
    const niedostepny: UseStore = () => Promise.reject(new Error('IndexedDB wyłączone'));
    const nic = await sprzatnij(sklep, niedostepny, projektDemo());
    expect(nic.ok).toBe(false);
    expect(await sprzatnij(sklep, nowyAutozapis(), projektDemo())).toEqual({
      ok: true,
      wartosc: { usuniete: 1, zachowane: 0 },
    });
  });
});

/** Najmniejszy JPEG-owy nagłówek: SOI, APP1 „Exif” z orientacją i SOF0. */
function naglowek(opcje: {
  szer: number;
  wys: number;
  orientacja?: number;
  bigEndian?: boolean;
  bezSof?: boolean;
}): Uint8Array {
  const big = opcje.bigEndian ?? false;
  const l16 = (n: number) => (big ? [n >> 8, n & 255] : [n & 255, n >> 8]);
  const l32 = (n: number) => (big ? [0, 0, n >> 8, n & 255] : [n & 255, n >> 8, 0, 0]);
  const tiff = [
    ...(big ? [0x4d, 0x4d, 0, 42] : [0x49, 0x49, 42, 0]),
    ...l32(8),
    ...l16(2),
    ...[...l16(0x010f), ...l16(2), ...l32(1), 65, 0, 0, 0], // Make (inny znacznik)
    ...[...l16(0x0112), ...l16(3), ...l32(1), ...l16(opcje.orientacja ?? 1), 0, 0],
  ];
  const exif = [0x45, 0x78, 0x69, 0x66, 0, 0, ...tiff];
  const u16 = (n: number) => [n >> 8, n & 255];
  const app1 = opcje.orientacja === undefined ? [] : [0xff, 0xe1, ...u16(exif.length + 2), ...exif];
  const sof = opcje.bezSof
    ? [0xff, 0xda, 0, 2]
    : [0xff, 0xc0, ...u16(11), 8, ...u16(opcje.wys), ...u16(opcje.szer), 1, 1, 0x11, 0];
  return new Uint8Array([0xff, 0xd8, ...app1, ...sof]);
}

describe('zdjeciaBudowy: nagłówek JPEG i opcje dekodowania', () => {
  it('wymiary z SOF i orientacja EXIF (little i big endian)', () => {
    expect(odczytajNaglowekJpeg(naglowek({ szer: 4000, wys: 3000, orientacja: 6 }))).toEqual({
      szerokosc: 4000,
      wysokosc: 3000,
      orientacja: 6,
    });
    expect(
      odczytajNaglowekJpeg(naglowek({ szer: 640, wys: 480, orientacja: 8, bigEndian: true })),
    ).toEqual({ szerokosc: 640, wysokosc: 480, orientacja: 8 });
    expect(odczytajNaglowekJpeg(naglowek({ szer: 640, wys: 480 }))?.orientacja).toBe(1);
  });

  it('orientacja spoza 1–8 → 1; nietypowy lub uszkodzony plik → null, bez wyjątku', () => {
    expect(odczytajNaglowekJpeg(naglowek({ szer: 10, wys: 10, orientacja: 9 }))?.orientacja).toBe(
      1,
    );
    expect(odczytajNaglowekJpeg(new Uint8Array([1, 2, 3, 4]))).toBeNull();
    expect(odczytajNaglowekJpeg(naglowek({ szer: 10, wys: 10, bezSof: true }))).toBeNull();
    expect(odczytajNaglowekJpeg(naglowek({ szer: 0, wys: 10 }))).toBeNull();
    expect(odczytajNaglowekJpeg(new Uint8Array([0xff, 0xd8, 0x12, 0x34, 0x56]))).toBeNull();
    const ucięty = naglowek({ szer: 4000, wys: 3000, orientacja: 6 });
    expect(odczytajNaglowekJpeg(ucięty.slice(0, 20))).toBeNull();
    expect(odczytajNaglowekJpeg(ucięty.slice(0, ucięty.length - 5))).toBeNull();
  });

  it('wypełnienie 0xFF przed znacznikiem jest pomijane', () => {
    const b = naglowek({ szer: 10, wys: 20 });
    const z = new Uint8Array([...b.slice(0, 2), 0xff, ...b.slice(2)]);
    expect(odczytajNaglowekJpeg(z)).toMatchObject({ szerokosc: 10, wysokosc: 20 });
  });

  it('opcje: zawsze orientacja z pliku; zmniejszanie tylko powyżej 2048 px, wymiary po obrocie', () => {
    expect(opcjeDekodowania(null)).toEqual({ imageOrientation: 'from-image' });
    const o = (szerokosc: number, wysokosc: number, orientacja: number) =>
      opcjeDekodowania({ szerokosc, wysokosc, orientacja });
    expect(o(2048, 1000, 1)).toEqual({ imageOrientation: 'from-image' });
    expect(o(4000, 3000, 1)).toMatchObject({ resizeWidth: 2048, resizeHeight: 1536 });
    expect(o(4000, 3000, 6)).toMatchObject({ resizeWidth: 1536, resizeHeight: 2048 });
    expect(o(8000, 6000, 3)).toMatchObject({ resizeWidth: 2048, resizeHeight: 1536 });
    expect(o(3000, 4000, 8)).toMatchObject({ resizeWidth: 2048, resizeHeight: 1536 });
  });
});

describe('zdjeciaBudowy: ścieżki błędów (Wynik, bez wyjątku)', () => {
  const blad = async (o: Parameters<typeof dodajZdjecie>) => {
    const w = await dodajZdjecie(...o);
    return w.ok ? null : w.blad;
  };

  it('niedekodowalny plik (HEIC, uszkodzony) → komunikat o formacie JPEG', async () => {
    const heic = new Blob([new Uint8Array(8)], { type: 'image/heic' });
    const popsuty: Przetwarzacz = {
      wymiary: () => Promise.reject(new Error('Nie da się zdekodować')),
      zmniejsz: () => Promise.reject(new Error('nie powinno być wywołane')),
    };
    expect(await blad([heic, { sklep: nowyMagazyn(), przetwarzacz: popsuty }])).toBe(
      KOMUNIKAT_ODCZYTU,
    );
    expect(KOMUNIKAT_ODCZYTU).toBe(
      'Nie udało się odczytać zdjęcia. Ustaw w aparacie format JPEG albo wybierz inne zdjęcie.',
    );
    // Bez przeglądarki (Node) przetwarzacz domyślny nie ma czym dekodować — też `Wynik`.
    expect(await blad([heic, { sklep: nowyMagazyn() }])).toBe(KOMUNIKAT_ODCZYTU);
  });

  it('plik bez typu obrazu → stary komunikat o obsługiwanych formatach', async () => {
    expect(await blad([new Blob(['x'], { type: '' }), { sklep: nowyMagazyn() }])).toContain(
      'Obsługiwane są zdjęcia',
    );
  });

  it('zerowe wymiary po dekodowaniu → komunikat o odczycie', async () => {
    expect(await blad([PLIK, { sklep: nowyMagazyn(), przetwarzacz: przetwarzacz(0, 0) }])).toBe(
      KOMUNIKAT_ODCZYTU,
    );
  });

  it('QuotaExceededError przy zapisie i przy rysowaniu → komunikat o braku miejsca', async () => {
    const pelny: UseStore = () => Promise.reject(new DOMException('pełno', 'QuotaExceededError'));
    expect(await blad([PLIK, { sklep: pelny, przetwarzacz: przetwarzacz(10, 10) }])).toBe(
      KOMUNIKAT_BRAKU_MIEJSCA,
    );
    expect(KOMUNIKAT_BRAKU_MIEJSCA).toBe(
      'Brak miejsca na zdjęcia w przeglądarce — usuń stare albo zapisz projekt do pliku.',
    );
    const pelnePlotno: Przetwarzacz = {
      wymiary: async () => ({ szerokosc: 10, wysokosc: 10 }),
      zmniejsz: () => Promise.reject(new DOMException('pełno', 'QuotaExceededError')),
    };
    expect(await blad([PLIK, { sklep: nowyMagazyn(), przetwarzacz: pelnePlotno }])).toBe(
      KOMUNIKAT_BRAKU_MIEJSCA,
    );
  });

  it('inny błąd zapisu i rysowania → komunikat z przyczyną, nie o braku miejsca', async () => {
    const zepsuty: UseStore = () => Promise.reject(new Error('uszkodzona baza'));
    expect(await blad([PLIK, { sklep: zepsuty, przetwarzacz: przetwarzacz(10, 10) }])).toBe(
      'Nie udało się zapisać zdjęcia: uszkodzona baza',
    );
    const plotno: Przetwarzacz = {
      wymiary: async () => ({ szerokosc: 10, wysokosc: 10 }),
      zmniejsz: () => Promise.reject(new Error('brak kontekstu')),
    };
    expect(await blad([PLIK, { sklep: nowyMagazyn(), przetwarzacz: plotno }])).toBe(
      'Nie udało się przetworzyć zdjęcia: brak kontekstu',
    );
  });
});
