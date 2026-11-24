import { useId, useState } from 'react';
import type { Dom, Operacja } from '@/projekt/schemat';
import {
  KATALOG_STYLOW,
  operacjeStylu,
  ostrzezenieNieznanegoStylu,
  stylPoId,
} from '@/wnetrza/style';
import { ROLE_KOLORU } from '@/wnetrza/katalogMebli';
import { Przycisk } from '@/ui/Przycisk';
import { opisBledu } from './bledy';
import { useMagazyn } from './kontekst';

/** Liczba nadpisań stylu w domu: pokoje z własnym wykończeniem i meble z własnym kolorem. */
export function liczbaNadpisan(dom: Pick<Dom, 'floors'>): { pokoje: number; meble: number } {
  let pokoje = 0;
  let meble = 0;
  for (const f of dom.floors) {
    pokoje += f.rooms.filter((r) => r.floorFinish || r.wallFinish || r.ceilingFinish).length;
    meble += f.furniture.filter((m) => m.color !== undefined).length;
  }
  return { pokoje, meble };
}

/**
 * Karta stylów wnętrza domu (E15-03b, ADR-040): próbki kolorów stylów z `dane/wnetrza/style.json`,
 * „Zastosuj” (styl domu; pokoje i meble z własnym wykończeniem zostają), „Zastosuj też do
 * nadpisanych” (czyści te nadpisania) i „Bez stylu”. Każde działanie to jedna operacja (jedno „Cofnij”).
 */
export function KartaStylow({ dom }: { dom: Dom }) {
  const magazyn = useMagazyn();
  const idGrupy = useId();
  const aktualny = stylPoId(dom.interiorStyle);
  const [wybrany, ustawWybrany] = useState(aktualny?.id ?? KATALOG_STYLOW.style[0]?.id ?? '');
  const [blad, ustawBlad] = useState<string | null>(null);
  const nadpisania = liczbaNadpisan(dom);
  const razemNadpisan = nadpisania.pokoje + nadpisania.meble;

  const wyslij = (ops: Operacja[]) => {
    for (const op of ops) {
      const w = magazyn.getState().sprobuj(op);
      if (!w.ok) {
        ustawBlad(opisBledu(w.blad));
        return;
      }
    }
    ustawBlad(null);
  };

  return (
    <section
      aria-label="Styl wnętrza"
      className="mt-3 rounded-pole border border-obramowanie p-2"
      data-testid="karta-stylow"
    >
      <h3 className="mb-1 text-sm font-semibold">Styl wnętrza</h3>
      <p className="mb-2 text-xs text-tekst-slaby" data-testid="aktualny-styl">
        {dom.interiorStyle === undefined
          ? 'Bez stylu — wykończenia i kolory mebli z katalogu.'
          : aktualny
            ? `Aktualny styl: ${aktualny.nazwa}.`
            : ostrzezenieNieznanegoStylu(dom.interiorStyle)}
      </p>
      <div role="radiogroup" aria-labelledby={idGrupy} className="flex flex-col gap-1">
        <span id={idGrupy} className="sr-only">
          Wybór stylu
        </span>
        {KATALOG_STYLOW.style.map((s) => (
          <label
            key={s.id}
            className={`flex cursor-pointer items-start gap-2 rounded-pole border p-2 text-sm ${
              wybrany === s.id
                ? 'border-zaznaczenie-obw bg-zaznaczenie-tlo/50'
                : 'border-obramowanie'
            }`}
          >
            <input
              type="radio"
              name={`styl-${dom.id}`}
              value={s.id}
              checked={wybrany === s.id}
              onChange={() => ustawWybrany(s.id)}
              className="mt-1"
            />
            <span className="min-w-0 flex-1">
              <span className="block font-medium">{s.nazwa}</span>
              <span className="block text-xs text-tekst-slaby">{s.opis}</span>
              <span className="mt-1 flex gap-1" aria-hidden="true">
                {ROLE_KOLORU.map((r) => (
                  <span
                    key={r}
                    data-testid="probka-stylu"
                    className="h-4 w-6 rounded-sm border border-obramowanie"
                    style={{ backgroundColor: s.kolory[r] }}
                  />
                ))}
              </span>
            </span>
          </label>
        ))}
      </div>
      <p className="mt-2 text-xs text-tekst-slaby">
        Nadpisania własne: pokoje {nadpisania.pokoje}, meble {nadpisania.meble}.
      </p>
      <div className="mt-2 flex flex-wrap gap-1">
        <Przycisk
          rozmiar="xs"
          wariant="podstawowy"
          disabled={wybrany === '' || wybrany === dom.interiorStyle}
          onClick={() => wyslij(operacjeStylu(dom, wybrany))}
        >
          Zastosuj
        </Przycisk>
        <Przycisk
          rozmiar="xs"
          disabled={wybrany === '' || (wybrany === dom.interiorStyle && razemNadpisan === 0)}
          title="Usuwa własne wykończenia pokoi i własne kolory mebli"
          onClick={() => wyslij(operacjeStylu(dom, wybrany, { wyczyscNadpisania: true }))}
        >
          Zastosuj też do nadpisanych
        </Przycisk>
        <Przycisk
          rozmiar="xs"
          disabled={dom.interiorStyle === undefined}
          onClick={() => wyslij(operacjeStylu(dom, null))}
        >
          Bez stylu
        </Przycisk>
      </div>
      {blad && (
        <p role="alert" className="mt-2 text-xs text-blad">
          {blad}
        </p>
      )}
    </section>
  );
}
