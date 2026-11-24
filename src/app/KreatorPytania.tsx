import { useId } from 'react';
import type { Pytanie } from '@/gotowce/kreator';
import { bledyBudzetu, ustawWybor, wybranaOpcja, type StanKreatora } from './kreatorUi';

/**
 * Pytania kreatora układu (E14-03c) wydzielone do wspólnego użytku: kreator „dobierz gotowy układ”
 * i asystent „krok po kroku” (E12-01d) — ten sam wygląd i zachowanie, bez kopii.
 */
const POLE =
  'min-w-0 rounded-pole border border-obramowanie-mocne bg-powierzchnia px-2 py-1 max-sm:min-h-11';

export function PytanieWyboru({
  pytanie,
  stan,
  naStan,
}: {
  pytanie: Pytanie;
  stan: StanKreatora;
  naStan: (s: StanKreatora) => void;
}) {
  const idTytulu = useId();
  const wybrana = wybranaOpcja(stan, pytanie.id);
  return (
    <div role="radiogroup" aria-labelledby={idTytulu} className="flex flex-col gap-2">
      <span id={idTytulu} className="sr-only">
        {pytanie.tresc}
      </span>
      {pytanie.opcje?.map((o) => (
        <label
          key={o.id}
          className="flex min-h-11 cursor-pointer items-center gap-2 rounded-karta border border-obramowanie px-3 py-2 text-sm"
        >
          <input
            type="radio"
            name={`kreator-${pytanie.id}`}
            checked={wybrana === o.id}
            onChange={() => naStan(ustawWybor(stan, pytanie.id, o.id))}
          />
          {o.etykieta}
        </label>
      ))}
    </div>
  );
}

export function PolaBudzetu({
  stan,
  naStan,
}: {
  stan: StanKreatora;
  naStan: (s: StanKreatora) => void;
}) {
  const bledy = bledyBudzetu(stan);
  const idKwoty = useId();
  const idStawki = useId();
  const pole = (id: string, etykieta: string, nazwa: 'kwota' | 'stawka', podpowiedz: string) => (
    <div className="flex flex-col gap-1 text-sm">
      <label htmlFor={id}>{etykieta}</label>
      <input
        id={id}
        type="text"
        inputMode="decimal"
        autoComplete="off"
        className={POLE}
        value={stan[nazwa]}
        placeholder={podpowiedz}
        aria-invalid={bledy[nazwa] !== undefined}
        aria-describedby={bledy[nazwa] ? `${id}-blad` : undefined}
        onChange={(e) => naStan({ ...stan, [nazwa]: e.target.value })}
      />
      {bledy[nazwa] && (
        <span id={`${id}-blad`} role="alert" className="text-blad">
          {bledy[nazwa]}
        </span>
      )}
    </div>
  );
  return (
    <div className="flex flex-col gap-3">
      {pole(idKwoty, 'Twoja kwota na budowę (zł)', 'kwota', 'Wpisz własną kwotę')}
      {pole(idStawki, 'Twój koszt 1 m² (zł)', 'stawka', 'Wpisz koszt z oferty lub kosztorysu')}
    </div>
  );
}
