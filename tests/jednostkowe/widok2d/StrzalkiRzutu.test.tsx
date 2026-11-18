// @vitest-environment jsdom
import { cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import type { Punkt } from '@/geometria/odcinki';
import { projektDemo } from '@/projekt/demo';
import type { Obiekt, Operacja } from '@/projekt/schemat';
import StrzalkiRzutu, { czyKlawiszKonczySerie } from '@/widok2d/StrzalkiRzutu';

afterEach(cleanup);

const granica: Punkt[] = [
  [0, 0],
  [10_000, 0],
  [10_000, 8000],
  [0, 8000],
];

describe('czyKlawiszKonczySerie', () => {
  it.each(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Shift', 'Alt', 'Control', 'Meta'])(
    '%s nie kończy serii strzałek',
    (klawisz) => {
      expect(czyKlawiszKonczySerie(klawisz)).toBe(false);
    },
  );

  it.each(['z', 'y', 'Z', 'Delete', 'Backspace', 'F10', 'ContextMenu', 'toString'])(
    '%s kończy serię (zatwierdza zaległe przesunięcie)',
    (klawisz) => {
      expect(czyKlawiszKonczySerie(klawisz)).toBe(true);
    },
  );
});

describe('StrzalkiRzutu: zaległe przesunięcie przed skrótem klawiszowym', () => {
  const demo = projektDemo();
  const dom = demo.objects[0] as Obiekt & { pos: [number, number] };
  let naOperacje: Mock<(op: Operacja) => void>;
  let naPodglad: Mock<(o: Obiekt | null) => void>;

  beforeEach(() => {
    vi.useFakeTimers();
    naOperacje = vi.fn<(op: Operacja) => void>();
    naPodglad = vi.fn<(o: Obiekt | null) => void>();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  function montuj() {
    const w = render(
      <StrzalkiRzutu
        obiekt={dom}
        obiekty={[dom]}
        granica={granica}
        aktywna
        naOperacje={naOperacje}
        naPodglad={naPodglad}
        naMenu={vi.fn()}
      />,
    );
    return w.container;
  }

  it('Ctrl+Z zatwierdza trzy strzałki jako jedną operację, zanim cofnięcie zadziała', () => {
    const kontener = montuj();
    for (let i = 0; i < 3; i++) fireEvent.keyDown(kontener, { key: 'ArrowRight' });
    expect(naOperacje).not.toHaveBeenCalled();

    fireEvent.keyDown(kontener, { key: 'z', ctrlKey: true });
    expect(naOperacje).toHaveBeenCalledTimes(1);
    expect(naOperacje).toHaveBeenCalledWith({
      type: 'move',
      id: dom.id,
      to: [dom.pos[0] + 30, dom.pos[1]],
    });
    expect(naPodglad).toHaveBeenLastCalledWith(null);

    // Odłożony timer nie może wykonać drugiego przesunięcia po cofnięciu.
    vi.advanceTimersByTime(1000);
    expect(naOperacje).toHaveBeenCalledTimes(1);
  });

  it('Cmd+Z (metaKey) i Ctrl+Y też zatwierdzają przed obsługą', () => {
    const kontener = montuj();
    fireEvent.keyDown(kontener, { key: 'ArrowUp' });
    fireEvent.keyDown(kontener, { key: 'z', metaKey: true });
    expect(naOperacje).toHaveBeenCalledWith({
      type: 'move',
      id: dom.id,
      to: [dom.pos[0], dom.pos[1] + 10],
    });
    fireEvent.keyDown(kontener, { key: 'ArrowLeft' });
    fireEvent.keyDown(kontener, { key: 'y', ctrlKey: true });
    expect(naOperacje).toHaveBeenCalledTimes(2);
  });

  it('modyfikator między strzałkami nie dzieli serii', () => {
    const kontener = montuj();
    fireEvent.keyDown(kontener, { key: 'ArrowRight' });
    fireEvent.keyDown(kontener, { key: 'Shift' });
    fireEvent.keyDown(kontener, { key: 'ArrowRight' });
    expect(naOperacje).not.toHaveBeenCalled();
    vi.advanceTimersByTime(700);
    expect(naOperacje).toHaveBeenCalledTimes(1);
    expect(naOperacje).toHaveBeenCalledWith({
      type: 'move',
      id: dom.id,
      to: [dom.pos[0] + 20, dom.pos[1]],
    });
  });

  it('Ctrl+Z bez zaległych strzałek nie tworzy operacji', () => {
    const kontener = montuj();
    fireEvent.keyDown(kontener, { key: 'z', ctrlKey: true });
    expect(naOperacje).not.toHaveBeenCalled();
  });

  it('po pauzie strzałki nadal tworzą jedną operację (bez skrótu)', () => {
    const kontener = montuj();
    fireEvent.keyDown(kontener, { key: 'ArrowLeft' });
    fireEvent.keyDown(kontener, { key: 'ArrowLeft' });
    vi.advanceTimersByTime(700);
    expect(naOperacje).toHaveBeenCalledTimes(1);
    expect(naOperacje).toHaveBeenCalledWith({
      type: 'move',
      id: dom.id,
      to: [dom.pos[0] - 20, dom.pos[1]],
    });
  });
});
