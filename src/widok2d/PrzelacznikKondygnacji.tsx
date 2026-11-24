import { KLASY_GRUPY_SEGMENTOW, KLASY_SEGMENTU } from '@/ui/Przycisk';
import type { DanePrzelacznika } from './kondygnacje2d';

/**
 * Przełącznik kondygnacji nad rzutem (E13-01c): segmenty z nazwami kondygnacji domu, od
 * najwyższej na górze. Pokazywany, gdy dom ma więcej niż jedną kondygnację (patrz `danePrzelacznika`).
 */
export function PrzelacznikKondygnacji({
  dane,
  naWybor,
}: {
  dane: DanePrzelacznika;
  naWybor: (id: string) => void;
}) {
  return (
    <div
      role="group"
      aria-label="Kondygnacja"
      data-testid="przelacznik-kondygnacji"
      className={`${KLASY_GRUPY_SEGMENTOW} absolute left-2 top-2 z-10 !flex-col-reverse`}
    >
      {dane.kondygnacje.map((k) => (
        <button
          key={k.id}
          type="button"
          aria-pressed={k.id === dane.aktywna}
          data-kondygnacja={k.id}
          onClick={() => naWybor(k.id)}
          className={`${KLASY_SEGMENTU} px-3 py-1.5 text-left`}
        >
          {k.nazwa}
        </button>
      ))}
    </div>
  );
}
