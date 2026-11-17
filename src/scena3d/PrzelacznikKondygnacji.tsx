import { useId } from 'react';

const POLE =
  'rounded border border-obramowanie-mocne bg-powierzchnia/90 px-2 py-1.5 text-sm text-tekst hover:bg-powierzchnia-2 focus-visible:outline-2 focus-visible:outline-fokus sm:px-3 niski:px-1.5 niski:text-xs';

/** Wartość opcji „wszystkie kondygnacje” (pełny dom z dachem). */
const WSZYSTKIE = '';

/**
 * Nakładka sceny 3D (E13-01e): „Pokaż do: …” — wybór kondygnacji, do której dom jest pokazany. Wyższe
 * kondygnacje i dach są wtedy ukryte, a ściany zewnętrzne przebudowane do wierzchu wybranej (patrz
 * `kondygnacje3d.ts`). Natywna lista wyboru: klawiatura i dotyk działają bez dodatkowego kodu. Niczego
 * nie zapisuje — wybór przekazuje `naWybor`; widoczny tylko dla domu z więcej niż jedną kondygnacją.
 */
export function PrzelacznikKondygnacji({
  kondygnacje,
  wybrana,
  naWybor,
}: {
  kondygnacje: readonly { id: string; nazwa: string }[];
  /** Id wybranej kondygnacji albo null — wszystkie. */
  wybrana: string | null;
  naWybor: (id: string | null) => void;
}) {
  const id = useId();
  return (
    <label
      htmlFor={`${id}-pokaz-do`}
      data-testid="kondygnacje-przelacznik"
      className={`flex items-center gap-1.5 whitespace-nowrap ${POLE}`}
    >
      Pokaż do:
      <select
        id={`${id}-pokaz-do`}
        data-testid="kondygnacje-pokaz-do"
        value={wybrana ?? WSZYSTKIE}
        onChange={(e) => naWybor(e.target.value === WSZYSTKIE ? null : e.target.value)}
        // Zdarzenia klawiatury listy nie docierają do skrótów edytora (Delete, Ctrl+Z, Esc).
        onKeyDown={(e) => e.stopPropagation()}
        className="max-w-40 rounded bg-powierzchnia px-1 py-0.5 text-sm text-tekst focus-visible:outline-2 focus-visible:outline-fokus"
      >
        <option value={WSZYSTKIE}>Wszystkie</option>
        {kondygnacje.map((k) => (
          <option key={k.id} value={k.id}>
            {k.nazwa}
          </option>
        ))}
      </select>
    </label>
  );
}
