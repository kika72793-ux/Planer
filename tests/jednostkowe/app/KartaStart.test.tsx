// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DostawcaMagazynu } from '@/app/kontekst';
import { KartaStart, useStart } from '@/app/KartaStart';
import { doSekcji } from '@/app/KartyPanelu';
import { utworzMagazyn } from '@/projekt/magazyn';
import { projektDemo } from '@/projekt/demo';

const KLUCZ = 'planer-dzialki:start-zamkniety';

function Probnik({
  magazyn,
  przyklad,
}: {
  magazyn: ReturnType<typeof utworzMagazyn>;
  przyklad?: boolean;
}) {
  return (
    <DostawcaMagazynu magazyn={magazyn}>
      <Karta przyklad={przyklad} />
    </DostawcaMagazynu>
  );
}
function Karta({ przyklad }: { przyklad?: boolean }) {
  const [widoczna, zamknij] = useStart(przyklad);
  return widoczna ? (
    <KartaStart
      akcje={{ naZamknij: zamknij, naAsystenta: () => {}, naNumer: () => {}, naPlik: () => {} }}
    />
  ) : (
    <p>ukryta</p>
  );
}

beforeEach(() => localStorage.clear());
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('karta „Zacznij tutaj” (E23-01a)', () => {
  it('projekt przykładowy: zdanie i trzy przyciski wejścia', () => {
    render(<Probnik magazyn={utworzMagazyn(projektDemo())} />);
    expect(screen.getByText('To przykład — możesz go obejrzeć w 3D.')).toBeTruthy();
    for (const n of ['Poprowadź mnie (10 pytań)', 'Mam numer działki', 'Otwórz plik projektu']) {
      expect(screen.getByRole('button', { name: n })).toBeTruthy();
    }
  });

  it('znika po pierwszej zmianie i nie wraca po „Cofnij” do stanu przykładu', () => {
    const magazyn = utworzMagazyn(projektDemo());
    render(<Probnik magazyn={magazyn} />);
    act(() => {
      expect(magazyn.getState().wykonaj({ type: 'setRoad', edge: 1 })).toBe(true);
    });
    expect(screen.getByText('ukryta')).toBeTruthy();
    act(() => magazyn.getState().cofnij());
    expect(magazyn.getState().historia.projekt.history).toHaveLength(0);
    expect(screen.getByText('ukryta')).toBeTruthy();
  });

  it('projekt użytkownika z pustą historią (nie przykład) — karty nie ma', () => {
    render(<Probnik magazyn={utworzMagazyn(projektDemo())} przyklad={false} />);
    expect(screen.getByText('ukryta')).toBeTruthy();
  });

  it('„Zamknij” zapamiętuje wybór na urządzeniu', () => {
    const { unmount } = render(<Probnik magazyn={utworzMagazyn(projektDemo())} />);
    fireEvent.click(screen.getByRole('button', { name: 'Zamknij kartę startową' }));
    expect(localStorage.getItem(KLUCZ)).toBe('1');
    unmount();
    render(<Probnik magazyn={utworzMagazyn(projektDemo())} />);
    expect(screen.getByText('ukryta')).toBeTruthy();
  });

  it('pamięć niedostępna: odczyt i zapis nie rzucają, karta zamyka się w tej sesji', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('x', 'SecurityError');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('x', 'QuotaExceededError');
    });
    render(<Probnik magazyn={utworzMagazyn(projektDemo())} />);
    fireEvent.click(screen.getByRole('button', { name: 'Zamknij kartę startową' }));
    expect(screen.getByText('ukryta')).toBeTruthy();
  });
});

describe('spis sekcji: doSekcji', () => {
  it('sekcja jeszcze nie istnieje: czeka na nią i dopiero wtedy daje fokus nagłówkowi', () => {
    vi.useFakeTimers();
    document.body.innerHTML = '';
    doSekcji('zgodnosc');
    vi.advanceTimersByTime(300);
    expect(document.activeElement).toBe(document.body);
    document.body.innerHTML =
      '<div data-testid="panel-zgodnosci"><h2>Zgodność z przepisami</h2></div>';
    vi.advanceTimersByTime(200);
    expect(document.activeElement?.textContent).toBe('Zgodność z przepisami');
  });

  it('„Budowa i koszty” bez planu budowy prowadzi do kosztorysu', () => {
    document.body.innerHTML = '<section data-testid="kosztorys"><h2>Kosztorys</h2></section>';
    doSekcji('plan-budowy');
    expect(document.activeElement?.textContent).toBe('Kosztorys');
  });

  it('brak sekcji: po ~4 s przestaje próbować (bez wyjątku)', () => {
    vi.useFakeTimers();
    document.body.innerHTML = '';
    doSekcji('zgodnosc');
    vi.advanceTimersByTime(10_000);
    expect(vi.getTimerCount()).toBe(0);
  });
});
