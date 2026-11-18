import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import indeksSurowy from '@dane/poradniki/indeks.json';
import slownikSurowy from '@dane/poradniki/slownik.json';
import { bledyTresci, prawdziwyScenariusz } from './wspolne';

const { s } = prawdziwyScenariusz();
const hasla = new Set((slownikSurowy as { hasla: { id: string }[] }).hasla.map((h) => h.id));
const widoczne = new Set(
  (indeksSurowy as { poradniki: { slug: string; status: string }[] }).poradniki
    .filter((p) => p.status === 'do-recenzji' || p.status === 'gotowy')
    .map((p) => p.slug),
);

describe('test treści asystenta', () => {
  const teksty: [string, string][] = s.kroki.flatMap((k) => [
    [`${k.id}/tresc`, k.tresc] as [string, string],
    ...(k.pomoc === undefined ? [] : [[`${k.id}/pomoc`, k.pomoc] as [string, string]]),
    ...(k.opcje ?? []).flatMap((o) => [
      [`${k.id}/${o.id}/etykieta`, o.etykieta] as [string, string],
      ...(o.opis === undefined ? [] : [[`${k.id}/${o.id}/opis`, o.opis] as [string, string]]),
    ]),
  ]);
  it('wszystkie teksty: reguły treści, brak cyfr, krótkie zdania', () => {
    expect(teksty.length).toBeGreaterThan(15);
    for (const [gdzie, t] of teksty) expect(bledyTresci(gdzie, t), gdzie).toEqual([]);
  });
  it('język: bez „najwyżej 0”, bez powtórzonych zdań w pomocy i ramce, bez żargonu', () => {
    for (const [gdzie, t] of teksty) {
      expect(t, gdzie).not.toMatch(/najwyżej 0|siatce 100 mm|WWPPGG/);
      const zdania = t.split(/(?<=[.!?])\s+/).map((z) => z.trim().toLowerCase());
      expect(new Set(zdania).size, `${gdzie}: powtórzone zdanie`).toBe(zdania.length);
    }
    const koniec = s.kroki.find((k) => k.rodzaj === 'koniec');
    expect(koniec?.tresc).not.toMatch(/^Gotowe/); // „Gotowe.” pokazuje interfejs, raz
    const dzialka = s.kroki.find((k) => k.id === 'dzialka');
    expect(dzialka?.pomoc).not.toMatch(/przykładowy projekt/); // to zdanie stoi w ramce kroku
  });
  it('pojęcia należą do słownika, poradniki są widoczne', () => {
    for (const k of s.kroki) {
      for (const p of k.pojecia ?? []) expect(hasla.has(p), `${k.id}: ${p}`).toBe(true);
      if (k.poradnik !== undefined) expect(widoczne.has(k.poradnik), k.poradnik).toBe(true);
    }
  });
  it('odwołania (ZESTAW/klucz) wskazują regułę albo wpis doUzupelnienia w reguly/', () => {
    const zestawy = new Map<string, Set<string>>();
    for (const f of readdirSync('reguly').filter((x) => x.endsWith('.json'))) {
      const j = JSON.parse(readFileSync(`reguly/${f}`, 'utf8')) as {
        id?: string;
        reguly?: { klucz: string }[];
        doUzupelnienia?: { klucz: string }[];
      };
      if (j.id !== undefined && Array.isArray(j.reguly)) {
        zestawy.set(j.id, new Set([...j.reguly, ...(j.doUzupelnienia ?? [])].map((r) => r.klucz)));
      }
    }
    for (const k of s.kroki) {
      for (const o of k.odwolania ?? []) {
        const [zestaw = '', klucz = ''] = o.split('/');
        expect(zestawy.get(zestaw)?.has(klucz), `${k.id}: ${o}`).toBe(true);
      }
    }
  });
  it('wykrywa złą treść (kontrola samego testu)', () => {
    expect(bledyTresci('x', 'Zapłać 5000 zł.').length).toBeGreaterThan(0);
    expect(bledyTresci('x', 'Dom ma trzy pokoje 2D i 3D.')).toEqual([]);
    expect(bledyTresci('x', 'Masz 3 pokoje.')).toContain('x: cyfra w tekście');
    expect(bledyTresci('x', `${'słowo '.repeat(30)}.`)).toContain('x: zdanie za długie');
  });
});
