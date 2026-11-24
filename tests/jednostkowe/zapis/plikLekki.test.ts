import { afterEach, describe, expect, it } from 'vitest';
import { projektDemo } from '@/projekt/demo';
import { serializuj, wczytajTekst } from '@/zapis/plik';
import { ustawZrodloMigracji, wczytajTekstLeniwie } from '@/zapis/plikLekki';

const STARY = JSON.stringify({ ...projektDemo(), schemaVersion: 13 });

describe('wczytajTekstLeniwie (E15-06)', () => {
  afterEach(() => {
    ustawZrodloMigracji(() => import('@/zapis/migracje'));
  });

  it('daje to samo co wczytajTekst: aktualny, stary, uszkodzony, za duży i nowszy zapis', async () => {
    const teksty = [
      serializuj(projektDemo()),
      STARY,
      '{"schemaVersion": 1, "site": ',
      JSON.stringify({ ...projektDemo(), schemaVersion: 99 }),
      JSON.stringify({ ...projektDemo(), schemaVersion: 'x' }),
      '[]',
      '{}',
    ];
    for (const t of teksty) expect(await wczytajTekstLeniwie(t)).toEqual(wczytajTekst(t));
  });

  it('aktualny zapis wczytuje się bez źródła migracji, stary go wymaga', async () => {
    ustawZrodloMigracji(null);
    expect((await wczytajTekstLeniwie(serializuj(projektDemo()))).ok).toBe(true);
    await expect(wczytajTekstLeniwie(STARY)).rejects.toThrow('Źródło migracji');
  });

  it('nieudane doczytanie migracji → porażka „niedostepne”, bez wyjątku (recenzja etapu 15)', async () => {
    ustawZrodloMigracji(() => Promise.reject(new Error('chunk 404')));
    const w = await wczytajTekstLeniwie(STARY);
    expect(w.ok).toBe(false);
    if (!w.ok) expect(w.blad.rodzaj).toBe('niedostepne');
  });
});
