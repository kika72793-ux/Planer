import { useEffect, useId, useRef } from 'react';

/**
 * Pole koloru (`<input type="color">`) z etykietą. Zmiana jest zgłaszana raz — po zamknięciu
 * wyboru (zdarzenie `change`), a nie przy każdym ruchu suwaka — więc jedna zmiana użytkownika to
 * jedna operacja w projekcie. Kolor w zapisie `#rrggbb` (małe litery).
 */
export function PoleKoloru({
  etykieta,
  wartosc,
  naZmiane,
}: {
  etykieta: string;
  wartosc: string;
  naZmiane: (kolor: string) => void;
}) {
  const id = useId();
  const ref = useRef<HTMLInputElement>(null);
  const cb = useRef(naZmiane);
  useEffect(() => {
    cb.current = naZmiane;
  });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const obsluga = () => cb.current(el.value.toLowerCase());
    el.addEventListener('change', obsluga);
    return () => el.removeEventListener('change', obsluga);
  }, [wartosc]);
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <label htmlFor={id} className="text-sm text-tekst-slaby">
        {etykieta}
      </label>
      <input
        ref={ref}
        id={id}
        type="color"
        // Klucz z wartością: po cofnięciu lub zmianie z zewnątrz pole pokazuje aktualny kolor.
        key={wartosc}
        defaultValue={wartosc}
        className="h-9 w-full min-w-0 cursor-pointer rounded-pole border border-obramowanie-mocne bg-powierzchnia p-0.5"
      />
    </div>
  );
}
