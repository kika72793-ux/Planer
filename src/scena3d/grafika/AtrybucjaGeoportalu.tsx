/**
 * Atrybucja zdjęcia w nakładce sceny 3D (E11-03c, ADR-045): pełny tekst źródła z datą pobrania (z danych),
 * widoczny tylko przy włączonej i wczytanej teksturze. ≥ 12 px, kontrast jak inne nakładki sceny.
 */
export function AtrybucjaGeoportalu({ tekst }: { tekst: string }) {
  return (
    <p
      data-testid="atrybucja-geoportalu-3d"
      className="pointer-events-none absolute top-0 left-0 z-10 max-w-[60%] rounded-br bg-powierzchnia/90 px-2 py-px text-xs text-tekst"
    >
      {tekst}
    </p>
  );
}
