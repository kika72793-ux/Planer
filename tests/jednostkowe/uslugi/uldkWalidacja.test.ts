import { describe, expect, it } from 'vitest';
import { waliduj } from '../../../api/_uldk/walidacja';
import { walidujFormularz } from '@/uslugi/uldkWalidacja';

describe('walidacja formularza „Znajdź działkę”', () => {
  it('przyjmuje poprawne identyfikatory i numery', () => {
    expect(walidujFormularz({ tryb: 'id', id: ' 146501_8.0101.12 ' })).toEqual({});
    expect(walidujFormularz({ tryb: 'nr', obreb: '146501_8.0101', nr: '12/3' })).toEqual({});
  });
  it('odrzuca błędne dane z podpowiedzią formatu', () => {
    const b = walidujFormularz({ tryb: 'id', id: '12' });
    expect(b.id).toContain('Numer działki z wypisu, np. 146501_8.0101.12');
    const c = walidujFormularz({ tryb: 'nr', obreb: 'x', nr: '' });
    expect(Object.keys(c).sort()).toEqual(['nr', 'obreb']);
  });
  it('zgodna z walidacją proxy (api/_uldk)', () => {
    const idy = [
      '146501_8.0101.12',
      '141201_1.0001.123/4',
      '1.2',
      '141201_0.0001.1',
      '',
      '141201_1.0001.AR_5.7A',
    ];
    for (const id of idy) {
      const proxy = waliduj(new URLSearchParams({ zapytanie: 'id', id })).ok;
      expect(walidujFormularz({ tryb: 'id', id }).id === undefined).toBe(proxy);
    }
    for (const { obreb, nr } of (
      [
        ['146501_8.0101', '12A'],
        ['146501_8.01', '12'],
        ['146501_8.0101', 'x'],
      ] as [string, string][]
    ).map(([obreb, nr]) => ({ obreb, nr }))) {
      const proxy = waliduj(new URLSearchParams({ zapytanie: 'nr', obreb: obreb, nr: nr })).ok;
      expect(Object.keys(walidujFormularz({ tryb: 'nr', obreb: obreb, nr: nr })).length === 0).toBe(
        proxy,
      );
    }
  });
});
