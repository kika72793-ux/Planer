// @vitest-environment jsdom
import { cleanup, fireEvent, render } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ocenUstawienie } from '@/gotowce/dopasowanie';
import { obiektyUkladu } from '@/gotowce/katalog';
import { operacjaWstawUklad } from '@/projekt/przeksztalcenia';
import type { Projekt } from '@/projekt/schemat';
import { wczytajTekst } from '@/zapis/plik';
import WarstwaGotowca from '@/widok2d/WarstwaGotowca';
import { MIN_CEL_DOTYKU_PX, STAN_PODGLADU_POCZATKOWY } from '@/widok2d/podgladGotowca';

afterEach(cleanup);

const wczytaj = (sciezka: string): Projekt => {
  const w = wczytajTekst(readFileSync(new URL(sciezka, import.meta.url), 'utf8'));
  if (!w.ok) throw new Error(sciezka);
  return w.wartosc.projekt;
};
const uklad = wczytaj('../../../dane/gotowce/uklady/parterowy-3-sypialnie-dwuspadowy.planer.json');
const dzialka = wczytaj('../../wzorcowe/demo-20x48.planer.json');
const kamera = { srodek: [10000, 24000] as [number, number], skala: 0.02 };
const rozmiar = { szerokosc: 390, wysokosc: 800 };

function pokaz(przesuniecie: [number, number], naStan = vi.fn()) {
  const stan = { ...STAN_PODGLADU_POCZATKOWY, przesuniecie };
  const w = operacjaWstawUklad(obiektyUkladu(uklad), dzialka.objects, {
    odbicie: false,
    obrot: 0,
    przesuniecie,
  });
  if (!w) throw new Error('wstawienie');
  const o = ocenUstawienie(dzialka, w.op, null, '2026-11-11');
  if (!o.ok) throw new Error(o.blad);
  const wynik = render(
    <svg width={rozmiar.szerokosc} height={rozmiar.wysokosc}>
      <WarstwaGotowca
        uklad={uklad}
        stan={stan}
        naStan={naStan}
        ocena={o.wartosc}
        granica={dzialka.site.boundary}
        kondygnacja={null}
        kamera={kamera}
        rozmiar={rozmiar}
      />
    </svg>,
  );
  return { ...wynik, naStan };
}

describe('WarstwaGotowca', () => {
  it('rysuje obrys, pokoje z nazwami i odległości od boków granicy', () => {
    const { getAllByTestId, getByTestId } = pokaz([0, 20000]);
    expect(getAllByTestId('gotowiec-budynek')).toHaveLength(1);
    expect(getAllByTestId('gotowiec-pokoj').length).toBeGreaterThan(3);
    expect(getAllByTestId('gotowiec-nazwa-pokoju').length).toBeGreaterThan(3);
    expect(getAllByTestId('gotowiec-odleglosc').length).toBeGreaterThan(0);
    expect(getByTestId('gotowiec-duch').getAttribute('data-blad')).toBeNull();
  });

  it('kolizja: czerwony obrys ORAZ napis (nie sam kolor)', () => {
    const { getByTestId, getAllByTestId } = pokaz([5000, 11000]);
    expect(getByTestId('gotowiec-duch').getAttribute('data-blad')).toBe('true');
    expect(getAllByTestId('gotowiec-budynek')[0]?.getAttribute('class')).toContain('stroke-blad');
    expect(getAllByTestId('gotowiec-etykieta-oceny')[0]?.textContent).toMatch(/Kolizja/);
  });

  it('klawisz R obraca o 90° (jeden stan, bez operacji), w polu tekstowym nie', () => {
    const { naStan } = pokaz([0, 20000]);
    fireEvent.keyDown(window, { key: 'r' });
    expect(naStan).toHaveBeenCalledTimes(1);
    expect(naStan.mock.calls[0]?.[0]).toMatchObject({ obrot: 9000, odbicie: false });
    const pole = document.createElement('input');
    document.body.appendChild(pole);
    fireEvent.keyDown(pole, { key: 'R' });
    fireEvent.keyDown(window, { key: 'r', ctrlKey: true });
    expect(naStan).toHaveBeenCalledTimes(1);
    pole.remove();
  });

  it('uchwyt obrotu ma obszar trafienia o średnicy ≥ 44 px', () => {
    const { getByTestId } = pokaz([0, 20000]);
    const r = Number(getByTestId('gotowiec-cel-uchwytu').getAttribute('r'));
    expect(r * 2).toBeGreaterThanOrEqual(44);
    expect(r * 2).toBe(MIN_CEL_DOTYKU_PX);
    expect(getByTestId('gotowiec-uchwyt-obrotu').getAttribute('aria-label')).toBe('Obrót układu');
  });
});
