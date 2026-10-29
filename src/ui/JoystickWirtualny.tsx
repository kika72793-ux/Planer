import { useRef, useState, type PointerEvent } from 'react';
import { MARTWA_STREFA_JOYSTICKA, wychylenieJoysticka, type WychylenieJoysticka } from './joystick';

const SREDNICA = 120;
const PROMIEN = SREDNICA / 2;
const SREDNICA_GALKI = 48;
const ZERO: WychylenieJoysticka = [0, 0];

/**
 * Joystick wirtualny (ADR-024): ø 120 px, lewy dolny róg najbliższego elementu
 * pozycjonowanego. Śledzi jeden palec (`pointerId`), więc drugi palec może równocześnie robić
 * coś innego (rozglądanie). Nie wie nic o scenie — oddaje tylko wektor [wbok, naprzód].
 *
 * Dostępność: element jest pomocą wyłącznie dla dotyku i nie jest fokusowalny; użytkownik
 * klawiatury i czytnika ekranu ma pełne sterowanie klawiszami (opisane w komunikacie
 * spaceru i w pomocy skrótów), a „suwak dwuosiowy” bez wartości tekstowej byłby dla
 * czytnika szumem. Dlatego `aria-hidden`.
 */
export function JoystickWirtualny({
  naZmiane,
}: {
  naZmiane: (wbok: number, naprzod: number) => void;
}) {
  const podstawa = useRef<HTMLDivElement>(null);
  const palec = useRef<number | null>(null);
  const [wychylenie, ustawWychylenie] = useState<WychylenieJoysticka>(ZERO);

  const ustaw = (w: WychylenieJoysticka) => {
    ustawWychylenie(w);
    naZmiane(w[0], w[1]);
  };
  const przelicz = (e: PointerEvent<HTMLDivElement>) => {
    const r = podstawa.current?.getBoundingClientRect();
    if (!r) return;
    ustaw(
      wychylenieJoysticka(
        { x: r.left + r.width / 2, y: r.top + r.height / 2 },
        { x: e.clientX, y: e.clientY },
        PROMIEN,
        MARTWA_STREFA_JOYSTICKA,
      ),
    );
  };
  const zwolnij = (e: PointerEvent<HTMLDivElement>) => {
    if (palec.current !== e.pointerId) return;
    palec.current = null;
    ustaw(ZERO);
  };

  return (
    <div
      ref={podstawa}
      aria-hidden="true"
      data-testid="joystick"
      className="absolute bottom-4 left-4 touch-none select-none rounded-full border-2 border-white/70 bg-stone-900/30"
      style={{ width: SREDNICA, height: SREDNICA, touchAction: 'none' }}
      onPointerDown={(e) => {
        if (palec.current !== null) return;
        palec.current = e.pointerId;
        e.currentTarget.setPointerCapture?.(e.pointerId);
        e.preventDefault();
        przelicz(e);
      }}
      onPointerMove={(e) => {
        if (palec.current === e.pointerId) przelicz(e);
      }}
      onPointerUp={zwolnij}
      onPointerCancel={zwolnij}
      onLostPointerCapture={zwolnij}
    >
      <div
        data-testid="joystick-galka"
        className="pointer-events-none absolute rounded-full bg-white/80 shadow"
        style={{
          width: SREDNICA_GALKI,
          height: SREDNICA_GALKI,
          left: PROMIEN - SREDNICA_GALKI / 2,
          top: PROMIEN - SREDNICA_GALKI / 2,
          transform: `translate(${wychylenie[0] * (PROMIEN - SREDNICA_GALKI / 2)}px, ${-wychylenie[1] * (PROMIEN - SREDNICA_GALKI / 2)}px)`,
        }}
      />
    </div>
  );
}
