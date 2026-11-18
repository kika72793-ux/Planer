import { describe, expect, it } from 'vitest';
import {
  opisZmianTekstem,
  postep,
  stanPoczatkowy,
  tekstPostepu,
  wDalej,
  wstecz,
} from '@/app/asystentUi';
import { odczytajScenariusz } from '@/asystent/scenariusz';
import scenariuszDane from '@dane/scenariusze/asystent.json';
import kreatorDane from '@dane/scenariusze/kreator-domu.json';

const OPCJE = { pytaniaKreatora: kreatorDane.pytania.length };
const sc = odczytajScenariusz(scenariuszDane, OPCJE);
if (!sc.ok) throw new Error(sc.blad.join('; '));
const S = sc.wartosc;

describe('stan rozmowy asystenta (E12-01d)', () => {
  it('ścieżka „od zera”: numer pytania rośnie o 1, a razem jest ≤ 10', () => {
    const kroki = ['dzialka', 'droga', 'plan', 'dom', 'uklad', 'ustawienie'];
    let stan = stanPoczatkowy('dzialka');
    const numery: number[] = [];
    for (const id of kroki) {
      if (id !== 'dzialka') stan = wDalej(stan, id);
      if (id === 'dom') {
        for (let k = 0; k < kreatorDane.pytania.length; k++) {
          const p = postep(S, { ...stan, kreator: { ...stan.kreator, krok: k } }, OPCJE, true);
          numery.push(p?.numer ?? -1);
        }
      } else numery.push(postep(S, stan, OPCJE, false)?.numer ?? -1);
    }
    expect(numery).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(postep(S, stan, OPCJE, false)?.zostalo).toBe(0);
  });

  it('„zostało najwyżej” maleje razem z numerem; napis jak w interfejsie', () => {
    const p = postep(S, stanPoczatkowy('dzialka'), OPCJE, false);
    expect(p).toEqual({ numer: 1, zostalo: 9 });
    expect(tekstPostepu(p as NonNullable<typeof p>)).toBe('Pytanie 1 — zostało najwyżej 9');
  });

  it('ostatnie pytanie: „Ostatnie pytanie” zamiast „zostało najwyżej 0”', () => {
    expect(tekstPostepu({ numer: 10, zostalo: 0 })).toBe('Ostatnie pytanie');
  });

  it('krok „koniec” nie ma numeru pytania', () => {
    expect(postep(S, wDalej(stanPoczatkowy('dzialka'), 'koniec'), OPCJE, false)).toBeNull();
  });

  it('„Wstecz” cofa tylko pytanie; na pierwszym kroku nie ma dokąd', () => {
    const s0 = stanPoczatkowy('dzialka');
    expect(wstecz(s0, 5)).toBeNull();
    const s1 = wDalej(wDalej(s0, 'droga'), 'plan');
    const w = wstecz(s1, 5);
    expect(w?.krokId).toBe('droga');
    expect(w?.sciezka).toEqual(['dzialka', 'droga']);
    // powrót do kreatora ląduje na jego ostatnim pytaniu, odpowiedzi zostają
    const k = { ...wDalej(s1, 'dom'), wybory: { plan: 'plan-miejscowy' } };
    const wk = wstecz(wDalej(k, 'uklad'), 5);
    expect(wk?.krokId).toBe('dom');
    expect(wk?.kreator.krok).toBe(4);
    expect(wk?.wybory).toEqual({ plan: 'plan-miejscowy' });
  });

  it('opis zmian słowami: działka, droga, plan, obiekty (liczba mnoga po polsku)', () => {
    const o = (n: number) =>
      Array.from({ length: n }, (_, i) => ({ id: `o${String(i)}`, typ: 'tree' }));
    expect(
      opisZmianTekstem({
        dodane: o(1),
        usuniete: o(3),
        zmienione: o(5),
        dzialka: true,
        droga: true,
        plan: true,
        inne: true,
      }),
    ).toEqual([
      'Działka: ustawiona nowa granica.',
      'Droga: ustawiony bok przy drodze.',
      'Plan miejscowy: ustawiony rodzaj ustaleń (wskaźniki wpiszesz z wypisu).',
      'Dodane obiekty: 1 obiekt.',
      'Usunięte obiekty (przykładowy projekt): 3 obiekty.',
      'Zmienione obiekty: 5 obiektów.',
      'Zmienią się też inne dane projektu.',
    ]);
    expect(
      opisZmianTekstem({
        dodane: [],
        usuniete: [],
        zmienione: [],
        dzialka: false,
        droga: false,
        plan: false,
        inne: false,
      }),
    ).toEqual([]);
  });
});
