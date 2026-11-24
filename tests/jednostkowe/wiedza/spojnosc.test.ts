import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import surowyProces from '@dane/budowa/proces.json';
import indeksSurowy from '@dane/poradniki/indeks.json';
import wt from '@reguly-dane/WT-2024.json';
import pb from '@reguly-dane/PB-procedury.json';
import lista from '@reguly-dane/lista-kontrolna.json';
import warianty from '@dane/ceny/warianty.json';
import { schematProcesu } from '@/budowa/proces';
import { schematIndeksuPoradnikow } from '@/wiedza/poradnik';
import { ostrzezeniaPowiazan, type ZestawyKluczy } from '@/wiedza/powiazania';
import { wczytajPoradnik } from '@/wiedza/wczytaj';
import { hasloPojecia, przeczytajSlownik, type Slownik } from '@/wiedza/slownik';

const proces = schematProcesu.parse(surowyProces);
const indeks = schematIndeksuPoradnikow.parse(indeksSurowy);
const zestawy: ZestawyKluczy = Object.fromEntries(
  [wt, pb, lista].map((z) => [z.id, z as unknown as ZestawyKluczy[string]]),
);
const grupy = (warianty as { grupy: { id: string }[] }).grupy.map((g) => g.id);
const KAT = 'dane/poradniki/';
const pliki = readdirSync(KAT)
  .filter((f) => f.endsWith('.json') && !['indeks.json', 'slownik.json'].includes(f))
  .map((f) => f.replace(/\.json$/, ''));
const zrodla = Object.fromEntries(
  pliki.map((s) => [
    `/${KAT}${s}.json`,
    () => Promise.resolve(JSON.parse(readFileSync(`${KAT}${s}.json`, 'utf8'))),
  ]),
);

const slownikPlik = `${KAT}slownik.json`;
const slownik: Slownik | null = existsSync(slownikPlik)
  ? (() => {
      const w = przeczytajSlownik(JSON.parse(readFileSync(slownikPlik, 'utf8')));
      if (!w.ok) throw new Error(w.blad);
      return w.wartosc;
    })()
  : null;

describe('spójność danych poradników (E19-01b)', () => {
  it('pojęcia poradników i wpisy poradników w słowniku istnieją (brak słownika = brak pojęć)', async () => {
    for (const slug of pliki) {
      const w = await wczytajPoradnik(slug, zrodla);
      if (!w.ok) continue;
      for (const id of w.wartosc.pojecia ?? [])
        expect(slownik !== null && hasloPojecia(slownik, id) !== null, `${slug}/${id}`).toBe(true);
    }
    const slugi = new Set(indeks.poradniki.map((p) => p.slug));
    for (const h of slownik?.hasla ?? [])
      for (const s of h.poradniki ?? []) expect(slugi.has(s), `${h.id}/${s}`).toBe(true);
  });

  it('slugi indeksu ↔ proces: każdy slug procesu ma wpis, brak nadmiarowych', () => {
    const wProcesie = new Set<string>();
    for (const e of proces.etapy) {
      if (e.poradnik) wProcesie.add(e.poradnik);
      for (const k of e.kroki) if (k.poradnik) wProcesie.add(k.poradnik);
    }
    const wIndeksie = new Set(indeks.poradniki.map((p) => p.slug));
    expect([...wProcesie].filter((s) => !wIndeksie.has(s))).toEqual([]);
    expect([...wIndeksie].filter((s) => !wProcesie.has(s))).toEqual([]);
  });

  it('pliki ↔ indeks: plik istnieje ⇔ status ≠ planowany, bez plików-sierot', () => {
    for (const p of indeks.poradniki)
      expect(existsSync(`${KAT}${p.slug}.json`), p.slug).toBe(p.status !== 'planowany');
    const slugi = new Set(indeks.poradniki.map((p) => p.slug));
    expect(pliki.filter((s) => !slugi.has(s))).toEqual([]);
  });

  it('wpisy indeksu: etap istnieje w procesie, grupy wariantów istnieją', () => {
    for (const p of indeks.poradniki) {
      expect(
        proces.etapy.some((e) => e.id === p.etap),
        p.slug,
      ).toBe(true);
      for (const g of p.warianty ?? []) expect(grupy, `${p.slug}/${g}`).toContain(g);
    }
  });

  it.each(pliki)(
    'poradnik %s: wczytuje się, status i etap zgodne z indeksem, powiązania bez ostrzeżeń',
    async (slug) => {
      const w = await wczytajPoradnik(slug, zrodla);
      expect(w.ok, JSON.stringify(w)).toBe(true);
      if (!w.ok) return;
      const wpis = indeks.poradniki.find((p) => p.slug === slug);
      expect(wpis?.status).toBe(w.wartosc.status);
      expect(wpis?.etap).toBe(w.wartosc.etap);
      expect(ostrzezeniaPowiazan(w.wartosc, proces, zestawy, grupy)).toEqual([]);
    },
  );
});
