import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import surowyProces from '@dane/budowa/proces.json';
import surowePrzerwy from '@dane/budowa/przerwy.json';
import { harmonogramZOpcjami, operacjeZaplanuj } from '@/budowa/operacje';
import { harmonogram } from '@/budowa/harmonogram';
import { schematProcesu, type Proces } from '@/budowa/proces';
import { przerwyObowiazujace, schematDanychPrzerw } from '@/budowa/przerwy';
import { operacjeZaplanujZPrzerwami } from '@/app/przerwyDane';
import type { Projekt } from '@/projekt/schemat';
import { wczytajTekst } from '@/zapis/plik';

const KATALOG = fileURLToPath(new URL('../../wzorcowe/', import.meta.url));
const w = wczytajTekst(readFileSync(KATALOG + 'budowa-plan.planer.json', 'utf8'));
if (!w.ok) throw new Error(w.blad.komunikat);
const wzorzec: Projekt = w.wartosc.projekt;
const proces: Proces = schematProcesu.parse(surowyProces);
const dane = schematDanychPrzerw.parse(surowePrzerwy);
const projekt: Projekt = {
  ...wzorzec,
  construction: {
    ...(wzorzec.construction as NonNullable<Projekt['construction']>),
    gaps: {
      'lawy-przed-scianami-fundamentowymi': { days: 10, sheet: { url: 'https://example.org/a' } },
      'plyta-przed-murami': { days: 14 },
      'strop-przed-murami-pietra': { days: 7 },
    },
    weatherReserve: 14,
  },
};

describe('operacjeZaplanuj z opcjami (E22-01d)', () => {
  const przerwy = przerwyObowiazujace(dane, projekt);
  it('z przerwami = wynik opakowania z przerwyDane (rezerwa nie zapisana w planEnd)', () => {
    expect(przerwy.size).toBe(3);
    const a = operacjeZaplanuj(proces, projekt, '2027-03-01', { przerwy, rezerwaDni: 14 });
    const b = operacjeZaplanujZPrzerwami(proces, projekt, '2027-03-01', przerwy);
    expect(a).toEqual(b);
    expect(a).not.toEqual(operacjeZaplanuj(proces, projekt, '2027-03-01'));
  });
  it('bez opcji, z pustymi opcjami i z pustą mapą — jak dotychczas', () => {
    const bazowa = operacjeZaplanuj(proces, projekt, '2027-03-01');
    expect(operacjeZaplanuj(proces, projekt, '2027-03-01', {})).toEqual(bazowa);
    expect(operacjeZaplanuj(proces, projekt, '2027-03-01', { przerwy: new Map() })).toEqual(bazowa);
    expect(operacjeZaplanuj(proces, projekt, '2027-03-01', { rezerwaDni: 5 })).toEqual(bazowa);
  });
  it('niepoprawna data z opcjami — porażka', () => {
    expect(operacjeZaplanuj(proces, projekt, 'x', { przerwy }).ok).toBe(false);
  });
  it('harmonogramZOpcjami: bez opcji = harmonogram, z opcjami = harmonogram z opcjami', () => {
    expect(harmonogramZOpcjami(proces, projekt, '2027-03-01')).toEqual(
      harmonogram(proces, projekt, '2027-03-01'),
    );
    expect(harmonogramZOpcjami(proces, projekt, '2027-03-01', { przerwy })).toEqual(
      harmonogram(proces, projekt, '2027-03-01', { przerwy }),
    );
  });
});
