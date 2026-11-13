/**
 * Atrybucja zdjęcia w nakładce sceny 3D (E11-03c, ADR-045): pełny tekst źródła z datą pobrania (z danych),
 * widoczny tylko przy włączonej i wczytanej teksturze. 12 px (text-xs), zawijany; pozycję daje kontener w scenie, kontrast jak inne nakładki sceny.
 */
export function AtrybucjaGeoportalu({ tekst }: { tekst: string }) {
  return (
    <p
      data-testid="atrybucja-geoportalu-3d"
      className="rounded border border-obramowanie-mocne bg-powierzchnia/90 px-2 py-0.5 text-xs text-tekst"
    >
      {tekst}
    </p>
  );
}
