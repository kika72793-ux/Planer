import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import surowyModel from '@dane/budowa/model-3d.json';
import surowyProces from '@dane/budowa/proces.json';
import { harmonogram, proceduraDomu } from '@/budowa/harmonogram';
import { schematModelu3d } from '@/budowa/model3d';
import { widokBudowyNaDzien, type TrybBudowy } from '@/budowa/model3dWCzasie';
import { operacjeZaplanuj } from '@/budowa/operacje';
import { HORYZONT_PRZYPOMNIEN_DNI, przypomnienia } from '@/budowa/przypomnienia';
import { schematProcesu } from '@/budowa/proces';
import { cofnij, nowaHistoria, wykonaj } from '@/projekt/historia';
import { serializuj, wczytajTekst } from '@/zapis/plik';

/*
 * E16-05 — test akceptacyjny etapu 16: wzorzec `budowa-dom-pietrowy` z ręcznym (niezależnie od kodu,
 * z `dane/budowa`) `.oczekiwane.json`: daty planu, statusy na 2027-09-15, blokery, przypomnienia
 * i widok 3D na 8 dni.
 */

const KATALOG = fileURLToPath(new URL('../../wzorcowe/', import.meta.url));
const tekst = readFileSync(KATALOG + 'budowa-dom-pietrowy.planer.json', 'utf8');
const wczytany = wczytajTekst(tekst);
if (!wczytany.ok) throw new Error(wczytany.blad.komunikat);
const projekt = wczytany.wartosc.projekt;

interface Widok {
  etapId: string;
  czesci: string[];
  kondygnacjeMurow: number;
  kondygnacjeStropow: number;
  wyglad: { elewacja: string; wnetrze: string };
  obiekty: string[];
}
const oczekiwane = JSON.parse(
  readFileSync(KATALOG + 'budowa-dom-pietrowy.oczekiwane.json', 'utf8'),
) as {
  start: string;
  dzis: string;
  horyzontPrzypomnienDni: number;
  pominiety: string;
  plan: Record<string, [string, string]>;
  zPustegoStanu: { plan: Record<string, [string, string]> };
  kroki: Record<
    string,
    { status: string; opoznienieDni: number; blokery: Record<string, string>[] }
  >;
  etapy: {
    id: string;
    zrobione: number;
    obowiazujace: number;
    pominiete: number;
    plan: [string, string];
  }[];
  przypomnienia: Record<string, unknown>[];
  widokiBudowy: {
    dni: ({ dzien: string; opis: string } & Widok)[];
    faktyczny: ({ dzien: string } & Widok)[];
  };
};
const proces = schematProcesu.parse(surowyProces);
const model = schematModelu3d.parse(surowyModel);
const h = harmonogram(proces, projekt, oczekiwane.dzis);

describe('wzorzec budowa-dom-pietrowy: dane wejściowe', () => {
  it('dom piętrowy z meblami, permit, 2 wykonawców, 6 wpisów, 1 krok pominięty', () => {
    const dom = projekt.objects.find((o) => o.type === 'house');
    expect(dom && 'floors' in dom ? dom.floors?.length : 0).toBe(2);
    const meble = dom && 'floors' in dom ? (dom.floors ?? []).flatMap((f) => f.furniture) : [];
    expect(meble).toHaveLength(5);
    expect(proceduraDomu(projekt)).toBe('permit');
    const b = projekt.construction;
    expect(b?.contractors).toHaveLength(2);
    expect(b?.journal).toHaveLength(6);
    expect(b?.start).toBe(oczekiwane.start);
    const pominiete = Object.entries(b?.steps ?? {}).filter(([, s]) => s.status === 'skipped');
    expect(pominiete.map(([id]) => id)).toEqual([oczekiwane.pominiety]);
    expect(h.ostrzezenia).toEqual([]);
  });

  it('zapis i ponowny odczyt nie zmieniają projektu', () => {
    const ponownie = wczytajTekst(serializuj(projekt));
    expect(ponownie.ok && ponownie.wartosc.projekt).toEqual(projekt);
  });
});

describe('wzorzec budowa-dom-pietrowy: harmonogram na 2027-09-15', () => {
  it('daty planu wszystkich kroków = ręczny .oczekiwane.json', () => {
    expect(Object.fromEntries(h.kroki.map((k) => [k.id, [k.plan?.start, k.plan?.koniec]]))).toEqual(
      oczekiwane.plan,
    );
  });

  it('statusy, opóźnienia i blokery każdego kroku = ręczny .oczekiwane.json', () => {
    const rodzajeBlokerow = (k: (typeof h.kroki)[number]) =>
      k.blokery.map((b) => {
        if (b.rodzaj === 'zaleznosc') return { rodzaj: b.rodzaj, krokId: b.krokId };
        if (b.rodzaj === 'dokument')
          return { rodzaj: b.rodzaj, krokId: b.krokId, dokumentId: b.dokumentId };
        if (b.rodzaj === 'termin') return { rodzaj: b.rodzaj, klucz: b.klucz };
        return { rodzaj: b.rodzaj };
      });
    expect(
      Object.fromEntries(
        h.kroki.map((k) => [
          k.id,
          { status: k.status, opoznienieDni: k.opoznienieDni, blokery: rodzajeBlokerow(k) },
        ]),
      ),
    ).toEqual(oczekiwane.kroki);
  });

  it('bloker twardy tylko tam, gdzie oczekiwany; krok pominięty nie blokuje zależnych', () => {
    const k = (id: string) => h.kroki.find((s) => s.id === id);
    expect(k(oczekiwane.pominiety)?.status).toBe('skipped');
    expect(
      k('projekt-budowlany')?.blokery.map((b) => b.rodzaj === 'zaleznosc' && b.krokId),
    ).toEqual(['projekt-koncepcyjny', 'warunki-przylaczenia']);
    expect(k('projekt-budowlany')?.zablokowany).toBe(true);
    expect(k('ocena-dzialki')?.zablokowany).toBe(false);
    for (const [id, o] of Object.entries(oczekiwane.kroki)) {
      const twardy = o.blokery.some((b) => b.rodzaj !== 'termin');
      expect(k(id)?.zablokowany, id).toBe(twardy);
    }
  });

  it('postęp etapów i zakresy dat etapów = ręczny .oczekiwane.json', () => {
    expect(
      h.etapy.map((e) => ({
        id: e.id,
        zrobione: e.zrobione,
        obowiazujace: e.obowiazujace,
        pominiete: e.pominiete,
        plan: [e.plan?.start, e.plan?.koniec],
      })),
    ).toEqual(oczekiwane.etapy);
  });

  it('przypomnienia (własne, start wkrótce, po terminie, brak dokumentu) = ręczny .oczekiwane.json', () => {
    expect(HORYZONT_PRZYPOMNIEN_DNI).toBe(oczekiwane.horyzontPrzypomnienDni);
    expect(przypomnienia(h, oczekiwane.dzis)).toEqual(oczekiwane.przypomnienia);
    // Dzień później: „start wkrótce” skraca się o 1, reszta tylko rośnie.
    const nazajutrz = przypomnienia(harmonogram(proces, projekt, '2027-09-16'), '2027-09-16');
    const wkrotce = oczekiwane.przypomnienia.find((p) => p.rodzaj === 'start-wkrotce');
    expect(nazajutrz.find((p) => p.rodzaj === 'start-wkrotce')?.dni).toBe(
      (wkrotce?.dni as number) - 1,
    );
  });

  it('„Zaplanuj od daty” na wzorcu: zrobione wg faktycznych dat, pominięty = 0 dni; z pustego stanu — plan max', () => {
    const op = operacjeZaplanuj(proces, projekt, oczekiwane.start);
    expect(op.ok).toBe(true);
    if (!op.ok) return;
    const w = wykonaj(nowaHistoria(projekt), op.wartosc);
    expect(w.ok).toBe(true);
    if (!w.ok) return;
    for (const [id, [start, koniec]] of Object.entries(oczekiwane.plan)) {
      if (id === oczekiwane.pominiety) continue;
      const krok = w.wartosc.projekt.construction?.steps[id];
      expect([krok?.planStart, krok?.planEnd], id).toEqual([start, koniec]);
    }
    expect(w.wartosc.projekt.construction?.steps[oczekiwane.pominiety]?.planStart).toBeUndefined();
    expect(cofnij(w.wartosc).projekt).toEqual(projekt);
  });
});

describe('wzorzec budowa-dom-pietrowy: „Zaplanuj od daty” z pustego stanu', () => {
  it('nic niezrobione ani pominięte: plan max od początku = ręczny .oczekiwane.json', () => {
    const pusty = {
      ...projekt,
      checklist: [],
      construction: {
        ...(projekt.construction as NonNullable<typeof projekt.construction>),
        steps: {},
      },
    };
    const op = operacjeZaplanuj(proces, pusty, oczekiwane.start);
    expect(op.ok).toBe(true);
    if (!op.ok) return;
    const w = wykonaj(nowaHistoria(pusty), op.wartosc);
    expect(w.ok).toBe(true);
    if (!w.ok) return;
    const plan = Object.fromEntries(
      Object.entries(w.wartosc.projekt.construction?.steps ?? {}).map(([id, s]) => [
        id,
        [s.planStart, s.planEnd],
      ]),
    );
    expect(plan).toEqual(oczekiwane.zPustegoStanu.plan);
  });
});

describe('wzorzec budowa-dom-pietrowy: widok 3D na 8 dni', () => {
  const widok = (dzien: string, tryb: TrybBudowy) =>
    widokBudowyNaDzien(proces, model, projekt, dzien, tryb);

  it.each(oczekiwane.widokiBudowy.dni.map((d) => [d.opis, d] as const))('plan: %s', (_, d) => {
    const { dzien, opis: _opis, ...reszta } = d;
    void _opis;
    expect(widok(dzien, 'plan'), dzien).toEqual(reszta);
  });

  it.each(oczekiwane.widokiBudowy.faktyczny.map((d) => [d.dzien, d] as const))(
    'faktycznie: %s',
    (_, d) => {
      const { dzien, ...reszta } = d;
      expect(widok(dzien, 'faktyczny'), dzien).toEqual(reszta);
    },
  );

  it('meble i obiekty działowe pojawiają się dopiero po swoich krokach; kolejne dni nie odbierają części', () => {
    const dni = oczekiwane.widokiBudowy.dni;
    expect(dni.filter((d) => d.czesci.includes('meble')).map((d) => d.dzien)).toEqual([
      '2030-02-13',
    ]);
    for (let i = 1; i < dni.length; i++) {
      const a = widok((dni[i - 1] as { dzien: string }).dzien, 'plan');
      const b = widok((dni[i] as { dzien: string }).dzien, 'plan');
      for (const c of a?.czesci ?? []) expect(b?.czesci).toContain(c);
    }
  });
});
