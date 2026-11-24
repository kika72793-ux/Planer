import { describe, expect, it } from 'vitest';
import { PomieszczenieSchemat } from '@/projekt/schemat';
import { FunkcjeSchemat, NAZWY_FUNKCJI } from '@/wnetrza/funkcje';

describe('funkcje pomieszczeń', () => {
  it('każda funkcja ze schematu projektu ma nazwę, bez nadmiarowych', () => {
    const funkcje = [...PomieszczenieSchemat.shape.use.unwrap().options].sort();
    expect(Object.keys(NAZWY_FUNKCJI).sort()).toEqual(funkcje);
    for (const f of funkcje) expect(NAZWY_FUNKCJI[f].length).toBeGreaterThan(0);
  });

  it('schemat odrzuca brakujące i nadmiarowe klucze', () => {
    expect(FunkcjeSchemat.safeParse({ ...NAZWY_FUNKCJI, nowa: 'x' }).success).toBe(false);
    const { wc: _wc, ...bez } = NAZWY_FUNKCJI;
    expect(FunkcjeSchemat.safeParse(bez).success).toBe(false);
    expect(FunkcjeSchemat.safeParse(NAZWY_FUNKCJI).success).toBe(true);
  });
});
