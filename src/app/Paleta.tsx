import { obiektDomyslny, TYPY_OBIEKTOW } from '@/projekt/domyslne';
import {
  czyOkragly,
  dlugoscOgrodzenia,
  maPolozenie,
  NAZWA_TYPU,
  type TypObiektu,
} from '@/projekt/obiekty';
import { formatujM, formatujPojemnosc } from '@/wspolne/jednostki';
import { TYP_PRZECIAGANIA } from '@/widok2d/Rzut';
import { klasyPrzycisku } from '@/ui/Przycisk';
import { PrzyciskPomocy } from './PrzyciskPomocy';

/** Typowe wymiary do opisu w palecie: „3,00 × 6,00 m”, „ø 1,00 m”, „10,00 m”. */
function opisWymiarow(typ: TypObiektu): string {
  const o = obiektDomyslny(typ, 'x');
  if (!maPolozenie(o)) return formatujM(dlugoscOgrodzenia(o));
  if (o.type === 'tree' || o.type === 'shrub')
    return `ø ${formatujM(o.size[0])}, wys. ${formatujM(o.height)}`;
  if (czyOkragly(o)) return `ø ${formatujM(o.size[0])}`;
  const opis = `${formatujM(o.size[0]).replace(' m', '')} × ${formatujM(o.size[1])}`;
  return o.type === 'septic' ? `${opis}, ${formatujPojemnosc(o.capacity)}` : opis;
}

/**
 * Paleta obiektów (E2-09): jedno kliknięcie dodaje obiekt z typowymi wymiarami na środku
 * działki, przeciągnięcie na rzut — w miejscu upuszczenia. Nowy obiekt jest zaznaczony.
 */
export function Paleta({
  naDodaj,
  naDodajSchody,
}: {
  naDodaj: (typ: TypObiektu) => void;
  /** Dodanie schodów na aktywnej kondygnacji (E13-03c) — tylko gdy dom ma kondygnacje. */
  naDodajSchody?: (() => void) | undefined;
}) {
  return (
    <section aria-label="Paleta obiektów" className="karta p-4">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <h2 className="mr-auto font-semibold">Dodaj obiekt</h2>
        <PrzyciskPomocy panel="paleta" tytul="Dodaj obiekt" />
      </div>
      <ul className="grid grid-cols-2 gap-1.5">
        {TYPY_OBIEKTOW.map((typ) => (
          <li key={typ}>
            <button
              type="button"
              draggable
              data-typ={typ}
              className={`${klasyPrzycisku('drugorzedny', 's')} w-full flex-col items-start text-left`}
              onClick={() => naDodaj(typ)}
              onDragStart={(e) => {
                e.dataTransfer.setData(TYP_PRZECIAGANIA, typ);
                e.dataTransfer.effectAllowed = 'copy';
              }}
            >
              <span>
                <span className="sr-only">Dodaj: </span>
                {NAZWA_TYPU[typ]}
              </span>
              <span className="text-xs text-tekst-slaby">{opisWymiarow(typ)}</span>
            </button>
          </li>
        ))}
        {naDodajSchody && (
          <li>
            <button
              type="button"
              data-typ="stairs"
              className={`${klasyPrzycisku('drugorzedny', 's')} w-full flex-col items-start text-left`}
              onClick={naDodajSchody}
            >
              <span>
                <span className="sr-only">Dodaj: </span>
                schody
              </span>
              <span className="text-xs text-tekst-slaby">na aktywnej kondygnacji</span>
            </button>
          </li>
        )}
      </ul>
    </section>
  );
}
