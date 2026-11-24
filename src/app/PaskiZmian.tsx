import type { BladOperacji } from '@/projekt/operacje';
import { Przycisk } from '@/ui/Przycisk';
import { opisBledu } from './bledy';

/**
 * Rzadko widoczne paski panelu (E20-00a, budżet JS startowego): odrzucona zmiana i zaznaczenie
 * wielu obiektów pojawiają się dopiero po akcji użytkownika, więc doczytują się leniwie.
 */
export default function PaskiZmian({
  ostatniBlad,
  liczbaZaznaczonych,
  naUsun,
}: {
  ostatniBlad: BladOperacji | null;
  liczbaZaznaczonych: number;
  naUsun: () => void;
}) {
  return (
    <>
      {ostatniBlad && (
        <p role="alert" className="rounded-karta border border-blad-obw bg-blad-tlo p-3 text-blad">
          Nie wykonano zmiany: {opisBledu(ostatniBlad)}
        </p>
      )}
      {liczbaZaznaczonych > 1 && (
        <section
          aria-label="Zaznaczenie wielu"
          className="flex flex-wrap items-center justify-between gap-2 rounded-karta border border-zaznaczenie-obw bg-zaznaczenie-tlo p-3 text-sm"
        >
          <span data-testid="liczba-zaznaczonych">Zaznaczono obiektów: {liczbaZaznaczonych}</span>
          <span className="flex gap-1">
            <Przycisk onClick={naUsun}>Usuń zaznaczone</Przycisk>
          </span>
        </section>
      )}
    </>
  );
}
