import { useEffect, useMemo, useState } from 'react';
import {
  przypomnieniaOkresowe,
  type PrzypomnienieOkresowe,
  type RodzajPrzypomnieniaOkresowego,
} from '@/budowa/przypomnienia';
import { DNI, zLiczba } from '@/wspolne/liczebniki';
import { Przycisk } from '@/ui/Przycisk';
import { wczytajDaneList, type DaneList } from './daneList';
import { dataPl } from './dataPl';
import { dzisiaj } from './dzien';
import { zestawyOkresow } from './daneProtokolow';
import { useProjekt } from './kontekst';
import { popros } from './pokazPunkt';
import { przejdzDoPanelu } from './pomocPaneli';

const DOTYK = 'max-sm:min-h-11 max-sm:min-w-11';

const opis = (p: PrzypomnienieOkresowe): string => {
  const dni = p.dni ?? 0;
  switch (p.rodzaj) {
    case 'powtorzenie':
      return dni === 0
        ? `powtórz dziś (${dataPl(p.termin ?? '')})`
        : `powtórz za ${zLiczba(dni, DNI)} (${dataPl(p.termin ?? '')})`;
    case 'koniec-okresu':
      return dni === 0
        ? `okres kończy się dziś (${dataPl(p.termin ?? '')})`
        : `okres kończy się za ${zLiczba(dni, DNI)} (${dataPl(p.termin ?? '')})`;
    case 'okres-minal':
      return `okres minął ${zLiczba(dni, DNI)} temu (${dataPl(p.termin ?? '')})`;
    case 'okres-bez-daty':
      return 'sprawdź okres w umowie / u prawnika';
  }
};

/** Zaległe: okres minął albo cykliczny termin przypada dziś lub minął. */
const PILNE: ReadonlySet<RodzajPrzypomnieniaOkresowego> = new Set(['okres-minal']);
const zalegle = (p: PrzypomnienieOkresowe) =>
  PILNE.has(p.rodzaj) || (p.rodzaj === 'powtorzenie' && (p.dni ?? 1) <= 0);

/**
 * Przypomnienia okresowe punktów list (E22-04c, ADR-051 p. 8): powtarzanie i okresy rękojmi,
 * gwarancji, przeglądów. `tylkoZalegle` (karta „Co teraz”) pokazuje tylko zaległe. Leniwy kawałek;
 * nic nie renderuje, gdy nie ma czego pokazać. Do przypomnień nie służy żaden push ani serwer.
 */
export default function PrzypomnieniaOkresowe({
  tylkoZalegle = false,
  dane: daneZewnetrzne,
}: {
  tylkoZalegle?: boolean;
  dane?: DaneList | null;
}) {
  const projekt = useProjekt((s) => s.historia.projekt);
  const [wlasne, ustawDane] = useState<DaneList | null>(null);
  useEffect(() => {
    if (daneZewnetrzne !== undefined) return;
    let zywy = true;
    void wczytajDaneList().then((w) => zywy && w.ok && ustawDane(w.wartosc));
    return () => {
      zywy = false;
    };
  }, [daneZewnetrzne]);
  const dane = daneZewnetrzne ?? wlasne;
  const dzis = dzisiaj();
  const lista = useMemo(() => {
    if (dane === null) return [];
    const punkty = dane.listy.flatMap((l) => l.punkty);
    const w = przypomnieniaOkresowe(projekt, punkty, zestawyOkresow(), dzis);
    return tylkoZalegle ? w.filter(zalegle) : w;
  }, [dane, projekt, dzis, tylkoZalegle]);
  if (dane === null || lista.length === 0) return null;
  const tytuly = new Map(
    dane.listy.flatMap((l) => l.punkty.map((p) => [p.id, { p, etap: l.etap }])),
  );
  const wlasneTytuly = new Map((projekt.checks?.custom ?? []).map((c) => [c.id, c.title]));
  const tytul = (id: string) => tytuly.get(id)?.p.tytul ?? wlasneTytuly.get(id) ?? id;
  return (
    <section
      aria-label="Przypomnienia okresowe"
      data-testid="przypomnienia-okresowe"
      className="mt-2"
    >
      <h4 className="text-xs font-semibold text-tekst-slaby">Przypomnienia okresowe</h4>
      <ul className="flex flex-col gap-1 text-sm">
        {lista.map((p) => {
          const etap = tytuly.get(p.punktId)?.etap;
          return (
            <li
              key={`${p.rodzaj}-${p.punktId}`}
              data-testid="przypomnienie-okresowe"
              className="flex flex-wrap items-center justify-between gap-1"
            >
              <span>
                {tytul(p.punktId)} — {opis(p)}
              </span>
              {etap !== undefined && (
                <Przycisk
                  className={DOTYK}
                  rozmiar="xs"
                  aria-label={`Pokaż punkt: ${tytul(p.punktId)}`}
                  onClick={() => {
                    przejdzDoPanelu('listy');
                    popros({ etapId: etap, punktId: p.punktId });
                  }}
                >
                  Pokaż
                </Przycisk>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
