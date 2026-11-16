import { lazy, Suspense } from 'react';

/**
 * Cienka warstwa pośrednia (E12-03c): `PrzyciskPomocy` (w kawałku startowym) doczytuje tylko ją, a ona —
 * dopiero właściwą treść pomocy. Dzięki temu lista zależności doczytywanej przez przycisk jest krótka
 * (budżet JS startowego: lista kawałków wchodzi do pliku z przyciskiem).
 */
const PomocTresc = lazy(() => import('./PomocTresc'));

export default function PomocPanelu({ panel }: { panel: string }) {
  return (
    <Suspense fallback={<p aria-live="polite">Ładowanie pomocy…</p>}>
      <PomocTresc panel={panel} />
    </Suspense>
  );
}
