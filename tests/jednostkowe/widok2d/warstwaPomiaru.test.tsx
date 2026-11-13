// @vitest-environment jsdom
import { cleanup, fireEvent, render } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Punkt } from '@/geometria/odcinki';
import { pustyPomiar, type RodzajPomiaru, type StanPomiaru } from '@/widok2d/pomiar';
import WarstwaPomiaru from '@/widok2d/WarstwaPomiaru';

afterEach(cleanup);

// kamera: środek (5000, 4000), 0,02 px/mm, ekran 400 × 300 → świat (x, y) ↔ ekran (200 + (x−5000)·0,02, 150 − (y−4000)·0,02)
const kamera = { srodek: [5000, 4000] as [number, number], skala: 0.02 };
const rozmiar = { szerokosc: 400, wysokosc: 300 };
const granica: Punkt[] = [
  [0, 0],
  [10_000, 0],
  [10_000, 8000],
  [0, 8000],
];
const ekran = (x: number, y: number): [number, number] => [
  200 + (x - 5000) * 0.02,
  150 - (y - 4000) * 0.02,
];

function Opakowanie({
  rodzaj,
  przyciaganie = true,
  naStanZ,
  naWyjscie,
  naWynik,
}: {
  rodzaj: RodzajPomiaru;
  przyciaganie?: boolean;
  naStanZ: (s: StanPomiaru) => void;
  naWyjscie: () => void;
  naWynik?: () => void;
}) {
  const [stan, ustaw] = useState(pustyPomiar(rodzaj));
  naStanZ(stan);
  return (
    <svg width={rozmiar.szerokosc} height={rozmiar.wysokosc}>
      <WarstwaPomiaru
        stan={stan}
        naStan={ustaw}
        naWyjscie={naWyjscie}
        przyciaganie={przyciaganie}
        granica={granica}
        kamera={kamera}
        rozmiar={rozmiar}
        {...(naWynik ? { naWynik } : {})}
      />
    </svg>
  );
}

function pokaz(rodzaj: RodzajPomiaru, przyciaganie = true) {
  let stan = pustyPomiar(rodzaj);
  const naWyjscie = vi.fn();
  const w = render(
    <Opakowanie
      rodzaj={rodzaj}
      przyciaganie={przyciaganie}
      naStanZ={(s) => (stan = s)}
      naWyjscie={naWyjscie}
    />,
  );
  const tlo = w.getByTestId('pomiar-tlo');
  const klik = (x: number, y: number) => {
    const [cx, cy] = ekran(x, y);
    const init = { clientX: cx, clientY: cy, button: 0, isPrimary: true };
    // jsdom bez PointerEvent: dane zdarzenia dopisujemy do zdarzenia
    for (const typ of ['pointerDown', 'pointerUp'] as const) {
      const z = new Event(typ.toLowerCase(), { bubbles: true, cancelable: true });
      Object.assign(z, init);
      fireEvent(tlo, z);
    }
  };
  return { ...w, klik, naWyjscie, stan: () => stan };
}

describe('warstwa pomiaru', () => {
  it('klik dodaje punkt w mm świata (bez przyciągania zaokrąglony do mm)', () => {
    const p = pokaz('dlugosc');
    p.klik(3000, 2000);
    expect(p.stan().punkty).toEqual([[3000, 2000]]);
    expect(p.getAllByTestId('pomiar-punkt')).toHaveLength(1);
  });

  it('przyciąga do wierzchołka granicy (dokładnie), a wyłączone — nie', () => {
    const a = pokaz('dlugosc');
    a.klik(10_100, 150); // 12 px / 0,02 = 600 mm promienia
    expect(a.stan().punkty).toEqual([[10_000, 0]]);
    cleanup();
    const b = pokaz('dlugosc', false);
    b.klik(10_100, 150);
    expect(b.stan().punkty).toEqual([[10_100, 150]]);
  });

  it('odcinek: długość 3,00 m w etykiecie i wynik; porównanie z bokiem w tekście wyniku', () => {
    const p = pokaz('dlugosc');
    p.klik(2000, 3000);
    p.klik(5000, 3000);
    expect(p.getByTestId('pomiar-odcinek').textContent).toBe('3,00 m');
    expect(p.getByTestId('pomiar-wynik').textContent).toBe('3,00 m');
  });

  it('pole: wynik w m² po trzech punktach, komunikat dla samoprzecięcia', () => {
    const p = pokaz('pole');
    for (const [x, y] of [
      [0, 0],
      [4000, 0],
      [4000, 3000],
    ] as const)
      p.klik(x, y);
    expect(p.getByTestId('pomiar-wynik').textContent).toBe('6,00 m²');
    cleanup();
    const q = pokaz('pole');
    for (const [x, y] of [
      [1000, 1000],
      [5000, 5000],
      [5000, 1000],
      [1000, 5000],
    ] as const)
      q.klik(x, y);
    expect(q.getByTestId('pomiar-komunikat').textContent).toMatch(/przecina sam siebie/);
    expect(q.queryByTestId('pomiar-wynik')).toBeNull();
  });

  it('przeciągnięcie > 6 px nie dodaje punktu', () => {
    const p = pokaz('dlugosc');
    const tlo = p.getByTestId('pomiar-tlo');
    for (const [typ, x] of [
      ['pointerdown', 100],
      ['pointerup', 120],
    ] as const) {
      const z = new Event(typ, { bubbles: true });
      Object.assign(z, { clientX: x, clientY: 100, button: 0, isPrimary: true });
      fireEvent(tlo, z);
    }
    expect(p.stan().punkty).toEqual([]);
  });

  it('Backspace cofa punkt, Esc kończy, drugi Esc wychodzi z narzędzia', () => {
    const p = pokaz('dlugosc');
    p.klik(1000, 1000);
    p.klik(4000, 1000);
    fireEvent.keyDown(window, { key: 'Backspace' });
    expect(p.stan().punkty).toHaveLength(1);
    p.klik(4000, 1000);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(p.stan().zakonczony).toBe(true);
    expect(p.naWyjscie).not.toHaveBeenCalled();
    p.klik(7000, 1000);
    expect(p.stan().punkty).toHaveLength(2);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(p.naWyjscie).toHaveBeenCalledTimes(1);
  });

  it('klawisze w polu tekstowym są pomijane', () => {
    const p = pokaz('dlugosc');
    p.klik(1000, 1000);
    const pole = document.createElement('input');
    document.body.appendChild(pole);
    fireEvent.keyDown(pole, { key: 'Backspace' });
    expect(p.stan().punkty).toHaveLength(1);
    pole.remove();
  });
});
