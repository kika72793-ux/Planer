import { describe, expect, it } from 'vitest';
import { wartoscRekordu } from '@/wspolne/rekord';

describe('wartoscRekordu', () => {
  it('zwraca własną wartość rekordu', () => {
    expect(wartoscRekordu({ a: 1 }, 'a')).toBe(1);
  });

  it('nie sięga do prototypu ani do brakującego rekordu', () => {
    const r: Record<string, number> = { a: 1 };
    for (const k of ['constructor', 'toString', '__proto__', 'hasOwnProperty', 'b']) {
      expect(wartoscRekordu(r, k)).toBeUndefined();
    }
    expect(wartoscRekordu(undefined, 'a')).toBeUndefined();
  });

  it('zwraca własny klucz o nazwie z prototypu', () => {
    const r = JSON.parse('{"constructor": 5}') as Record<string, number>;
    expect(wartoscRekordu(r, 'constructor')).toBe(5);
  });
});
