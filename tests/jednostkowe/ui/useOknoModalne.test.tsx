// @vitest-environment jsdom
import { useRef, useState, type ReactNode } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useOknoModalne, type OpcjeOknaModalnego } from '@/ui/useOknoModalne';

afterEach(cleanup);

type Opcje = Partial<Omit<OpcjeOknaModalnego, 'okno'>>;

function Okno({
  naZamknij,
  opcje,
  dzieci,
  tlo = false,
}: {
  naZamknij: () => void;
  opcje?: Opcje;
  dzieci: ReactNode;
  tlo?: boolean;
}) {
  const okno = useRef<HTMLDivElement>(null);
  const { naKlawisz, naKlikTla } = useOknoModalne({ okno, naZamknij, ...opcje });
  return (
    <div data-testid="tlo" onClick={tlo ? naKlikTla : undefined}>
      <div ref={okno} role="dialog" aria-label="Okno" tabIndex={-1} onKeyDown={naKlawisz}>
        {dzieci}
      </div>
    </div>
  );
}

const okno = () => screen.getByRole('dialog');

describe('useOknoModalne — pułapka Tab', () => {
  const dzieci = (
    <>
      <button>Pierwszy</button>
      <button>Środkowy</button>
      <button>Ostatni</button>
    </>
  );

  it('Tab z ostatniego elementu przenosi na pierwszy', () => {
    render(<Okno naZamknij={vi.fn()} dzieci={dzieci} />);
    screen.getByText('Ostatni').focus();
    expect(fireEvent.keyDown(screen.getByText('Ostatni'), { key: 'Tab' })).toBe(false);
    expect(document.activeElement).toBe(screen.getByText('Pierwszy'));
  });

  it('Shift+Tab z pierwszego elementu przenosi na ostatni', () => {
    render(<Okno naZamknij={vi.fn()} dzieci={dzieci} />);
    screen.getByText('Pierwszy').focus();
    expect(fireEvent.keyDown(screen.getByText('Pierwszy'), { key: 'Tab', shiftKey: true })).toBe(
      false,
    );
    expect(document.activeElement).toBe(screen.getByText('Ostatni'));
  });

  it('Shift+Tab z samego okna przenosi na ostatni element', () => {
    render(<Okno naZamknij={vi.fn()} dzieci={dzieci} />);
    okno().focus();
    fireEvent.keyDown(okno(), { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(screen.getByText('Ostatni'));
  });

  it('Tab w środku okna nie jest przechwytywany', () => {
    render(<Okno naZamknij={vi.fn()} dzieci={dzieci} />);
    screen.getByText('Środkowy').focus();
    expect(fireEvent.keyDown(screen.getByText('Środkowy'), { key: 'Tab' })).toBe(true);
    expect(document.activeElement).toBe(screen.getByText('Środkowy'));
  });

  it('okno bez elementów fokusowalnych trzyma fokus na sobie', () => {
    render(<Okno naZamknij={vi.fn()} dzieci={<p>Tylko tekst</p>} />);
    document.body.focus();
    expect(fireEvent.keyDown(okno(), { key: 'Tab' })).toBe(false);
    expect(document.activeElement).toBe(okno());
  });

  it('pomija elementy disabled i ukryte (hidden, także przez przodka)', () => {
    render(
      <Okno
        naZamknij={vi.fn()}
        dzieci={
          <>
            <button disabled>Wyłączony pierwszy</button>
            <button>Pierwszy</button>
            <button>Ostatni</button>
            <button disabled>Wyłączony ostatni</button>
            <div hidden>
              <button>Ukryty</button>
            </div>
          </>
        }
      />,
    );
    screen.getByText('Ostatni').focus();
    fireEvent.keyDown(screen.getByText('Ostatni'), { key: 'Tab' });
    expect(document.activeElement).toBe(screen.getByText('Pierwszy'));
    fireEvent.keyDown(screen.getByText('Pierwszy'), { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(screen.getByText('Ostatni'));
  });

  it('bez okna w ref nic nie robi (np. zamontowanie w toku)', () => {
    function Bez() {
      const ref = useRef<HTMLDivElement>(null);
      const { naKlawisz } = useOknoModalne({ okno: ref, naZamknij: vi.fn() });
      return <div data-testid="x" onKeyDown={naKlawisz} />;
    }
    render(<Bez />);
    expect(fireEvent.keyDown(screen.getByTestId('x'), { key: 'Tab' })).toBe(true);
  });
});

describe('useOknoModalne — Esc, tło, klawisze', () => {
  it('Esc wywołuje zamknięcie, inne klawisze nie', () => {
    const zamknij = vi.fn();
    render(<Okno naZamknij={zamknij} dzieci={<button>A</button>} />);
    fireEvent.keyDown(screen.getByText('A'), { key: 'a' });
    expect(zamknij).not.toHaveBeenCalled();
    fireEvent.keyDown(screen.getByText('A'), { key: 'Escape' });
    expect(zamknij).toHaveBeenCalledTimes(1);
  });

  it('Esc przy fokusie w <body> zamyka tylko z opcją escGdyFokusWBody', () => {
    const bez = vi.fn();
    const z = vi.fn();
    const { unmount } = render(<Okno naZamknij={bez} dzieci={<button>A</button>} />);
    (document.activeElement as HTMLElement | null)?.blur();
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(bez).not.toHaveBeenCalled();
    unmount();

    render(<Okno naZamknij={z} opcje={{ escGdyFokusWBody: true }} dzieci={<button>A</button>} />);
    (document.activeElement as HTMLElement | null)?.blur();
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(z).toHaveBeenCalledTimes(1);
    // Fokus w oknie: Esc obsługuje okno (jedno wywołanie, nie dwa).
    screen.getByText('A').focus();
    fireEvent.keyDown(screen.getByText('A'), { key: 'Escape' });
    expect(z).toHaveBeenCalledTimes(2);
  });

  it('po odmontowaniu nasłuch Esc w <body> znika', () => {
    const zamknij = vi.fn();
    const { unmount } = render(
      <Okno naZamknij={zamknij} opcje={{ escGdyFokusWBody: true }} dzieci={<p>x</p>} />,
    );
    unmount();
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(zamknij).not.toHaveBeenCalled();
  });

  it('kliknięcie tła zamyka, kliknięcie w okno nie', () => {
    const zamknij = vi.fn();
    render(<Okno naZamknij={zamknij} tlo dzieci={<button>A</button>} />);
    fireEvent.click(screen.getByText('A'));
    fireEvent.click(okno());
    expect(zamknij).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('tlo'));
    expect(zamknij).toHaveBeenCalledTimes(1);
  });

  it('zatrzymajKlawisze nie wypuszcza zdarzenia poza okno', () => {
    const zewnatrz = vi.fn();
    const { rerender } = render(
      <div onKeyDown={zewnatrz}>
        <Okno naZamknij={vi.fn()} opcje={{ zatrzymajKlawisze: true }} dzieci={<button>A</button>} />
      </div>,
    );
    fireEvent.keyDown(screen.getByText('A'), { key: 'Delete' });
    expect(zewnatrz).not.toHaveBeenCalled();
    rerender(
      <div onKeyDown={zewnatrz}>
        <Okno naZamknij={vi.fn()} dzieci={<button>A</button>} />
      </div>,
    );
    fireEvent.keyDown(screen.getByText('A'), { key: 'Delete' });
    expect(zewnatrz).toHaveBeenCalledTimes(1);
  });
});

describe('useOknoModalne — fokus startowy i zwrot', () => {
  it('fokusStartowy "okno" i wskazany element', () => {
    const { unmount } = render(
      <Okno naZamknij={vi.fn()} opcje={{ fokusStartowy: 'okno' }} dzieci={<button>A</button>} />,
    );
    expect(document.activeElement).toBe(okno());
    unmount();

    function Z() {
      const ref = useRef<HTMLButtonElement>(null);
      const okno = useRef<HTMLDivElement>(null);
      useOknoModalne({ okno, naZamknij: vi.fn(), fokusStartowy: ref });
      return (
        <div ref={okno}>
          <button>A</button>
          <button ref={ref}>B</button>
        </div>
      );
    }
    render(<Z />);
    expect(document.activeElement).toBe(screen.getByText('B'));
  });

  it('bez fokusStartowy fokus się nie zmienia', () => {
    render(
      <>
        <button>Poza</button>
        <Okno naZamknij={vi.fn()} dzieci={<button>A</button>} />
      </>,
    );
    expect(document.activeElement).toBe(document.body);
  });

  function Otwieranie({ opcje }: { opcje: Opcje }) {
    const [otwarte, ustaw] = useState(false);
    return (
      <>
        <button onClick={() => ustaw(true)}>Wyzwalacz</button>
        <button>Zastępnik</button>
        {otwarte && (
          <Okno
            naZamknij={() => ustaw(false)}
            opcje={{ fokusStartowy: 'okno', ...opcje }}
            dzieci={<button onClick={() => ustaw(false)}>Zamknij</button>}
          />
        )}
      </>
    );
  }

  it('po zamknięciu fokus wraca na wyzwalacz', () => {
    render(<Otwieranie opcje={{ zwrocFokus: true }} />);
    screen.getByText('Wyzwalacz').focus();
    fireEvent.click(screen.getByText('Wyzwalacz'));
    expect(document.activeElement).toBe(okno());
    fireEvent.keyDown(okno(), { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(screen.getByText('Wyzwalacz'));
  });

  it('bez zwrocFokus fokus nie wraca', () => {
    render(<Otwieranie opcje={{}} />);
    screen.getByText('Wyzwalacz').focus();
    fireEvent.click(screen.getByText('Wyzwalacz'));
    fireEvent.keyDown(okno(), { key: 'Escape' });
    expect(document.activeElement).not.toBe(screen.getByText('Wyzwalacz'));
  });

  it('wyzwalacz usunięty z DOM — fokus na zastępniku', () => {
    function Zniknie() {
      const [otwarte, ustaw] = useState(false);
      const [jest, ustawJest] = useState(true);
      return (
        <>
          {jest && <button onClick={() => ustaw(true)}>Wyzwalacz</button>}
          <button>Zastępnik</button>
          {otwarte && (
            <Okno
              naZamknij={() => ustaw(false)}
              opcje={{ zwrocFokus: () => screen.getByText('Zastępnik') }}
              dzieci={
                <button
                  onClick={() => {
                    ustawJest(false);
                    ustaw(false);
                  }}
                >
                  Usuń i zamknij
                </button>
              }
            />
          )}
        </>
      );
    }
    render(<Zniknie />);
    screen.getByText('Wyzwalacz').focus();
    fireEvent.click(screen.getByText('Wyzwalacz'));
    fireEvent.click(screen.getByText('Usuń i zamknij'));
    expect(screen.queryByText('Wyzwalacz')).toBeNull();
    expect(document.activeElement).toBe(screen.getByText('Zastępnik'));
  });

  it('wyzwalacz usunięty, zwrocFokus: true i brak zastępnika — nie rzuca', () => {
    function Zniknie() {
      const [otwarte, ustaw] = useState(false);
      const [jest, ustawJest] = useState(true);
      return (
        <>
          {jest && <button onClick={() => ustaw(true)}>Wyzwalacz</button>}
          {otwarte && (
            <Okno
              naZamknij={() => ustaw(false)}
              opcje={{ zwrocFokus: true }}
              dzieci={
                <button
                  onClick={() => {
                    ustawJest(false);
                    ustaw(false);
                  }}
                >
                  X
                </button>
              }
            />
          )}
        </>
      );
    }
    render(<Zniknie />);
    screen.getByText('Wyzwalacz').focus();
    fireEvent.click(screen.getByText('Wyzwalacz'));
    expect(() => fireEvent.click(screen.getByText('X'))).not.toThrow();
  });
});
