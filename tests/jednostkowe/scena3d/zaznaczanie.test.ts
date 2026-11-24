import { describe, expect, it } from 'vitest';
import { idTrafienia, PROG_KLIKU_PX, RozpoznawanieKlikniecia } from '@/scena3d/zaznaczanie';

const w = (pointerId: number, x: number, y: number, pointerType = 'mouse', button = 0) => ({
  pointerId,
  pointerType,
  button,
  clientX: x,
  clientY: y,
});

describe('idTrafienia', () => {
  it('zwraca id węzła obiektu', () => {
    expect(idTrafienia({ idObiektu: 'a' })).toBe('a');
  });
  it('zwraca id instancji po instanceId', () => {
    expect(idTrafienia({ idObiektow: ['a', 'b'] }, 1)).toBe('b');
  });
  it('null dla braku id i instanceId poza zakresem', () => {
    expect(idTrafienia({})).toBeNull();
    expect(idTrafienia({ idObiektow: ['a'] }, 1)).toBeNull();
    expect(idTrafienia({ idObiektow: ['a'] }, -1)).toBeNull();
    expect(idTrafienia({ idObiektow: ['a'] })).toBeNull();
  });
});

describe('RozpoznawanieKlikniecia', () => {
  it('krótki ruch myszą to kliknięcie, dłuższy nie', () => {
    const r = new RozpoznawanieKlikniecia();
    r.dol(w(1, 0, 0));
    expect(r.gora(w(1, PROG_KLIKU_PX.mysz, 0))).toBe(true);
    r.dol(w(1, 0, 0));
    expect(r.gora(w(1, PROG_KLIKU_PX.mysz + 1, 0))).toBe(false);
  });
  it('dotyk ma większy próg: ruch < 8 px to stuknięcie, ≥ 8 px już nie (E20-01d)', () => {
    const r = new RozpoznawanieKlikniecia();
    r.dol(w(1, 0, 0, 'touch'));
    expect(r.gora(w(1, 7, 0, 'touch'))).toBe(true);
    r.dol(w(1, 0, 0, 'touch'));
    expect(r.gora(w(1, 7.5, 0, 'touch'))).toBe(true);
    r.dol(w(1, 0, 0, 'touch'));
    expect(r.gora(w(1, 8, 0, 'touch'))).toBe(false);
    expect(PROG_KLIKU_PX.dotyk).toBeGreaterThan(PROG_KLIKU_PX.mysz);
  });
  it('ruch daleko od startu i powrót w okolice startu to nie kliknięcie', () => {
    for (const typ of ['touch', 'mouse']) {
      const r = new RozpoznawanieKlikniecia();
      r.dol(w(1, 0, 0, typ));
      r.ruch(w(1, 100, 0, typ));
      r.ruch(w(1, 2, 0, typ));
      expect(r.gora(w(1, 2, 0, typ))).toBe(false);
    }
  });
  it('ruch innego wskaźnika albo bez wciśnięcia nie psuje kliknięcia', () => {
    const r = new RozpoznawanieKlikniecia();
    r.ruch(w(1, 100, 0));
    r.dol(w(1, 0, 0));
    r.ruch(w(2, 100, 0));
    r.ruch(w(1, 3, 0));
    expect(r.gora(w(1, 3, 0))).toBe(true);
  });
  it('tylko przycisk główny', () => {
    const r = new RozpoznawanieKlikniecia();
    r.dol(w(1, 0, 0, 'mouse', 2));
    expect(r.gora(w(1, 0, 0, 'mouse', 2))).toBe(false);
  });
  it('dwa wskaźniki to nie kliknięcie, także po puszczeniu pierwszego', () => {
    const r = new RozpoznawanieKlikniecia();
    r.dol(w(1, 0, 0, 'touch'));
    r.dol(w(2, 50, 0, 'touch'));
    expect(r.gora(w(1, 0, 0, 'touch'))).toBe(false);
    expect(r.gora(w(2, 50, 0, 'touch'))).toBe(false);
    r.dol(w(1, 0, 0, 'touch'));
    expect(r.gora(w(1, 0, 0, 'touch'))).toBe(true);
  });
  it('puszczenie bez wciśnięcia i anulowanie nie są kliknięciem', () => {
    const r = new RozpoznawanieKlikniecia();
    expect(r.gora(w(1, 0, 0))).toBe(false);
    r.dol(w(1, 0, 0));
    r.anuluj(1);
    expect(r.gora(w(1, 0, 0))).toBe(false);
  });
});
