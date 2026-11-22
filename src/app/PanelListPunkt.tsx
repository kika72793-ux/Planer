import { useId, useState } from 'react';
import type { PunktListy } from '@/budowa/listy';
import type { PoziomSzczegolow, PunktWidoku, StatusPunktu } from '@/budowa/postepList';
import { Przycisk } from '@/ui/Przycisk';
import { ETYKIETA_RODZAJU } from './listyUi';
import { Pojecie } from './PojecieLeniwe';
import { useEtykietyPojec } from './useEtykietyPojec';

/** Cele dotyku ≥ 44 px na telefonie (E16-05). */
const DOTYK = 'max-sm:min-h-11 max-sm:min-w-11';

const ODPOWIEDZIALNY: Readonly<Record<string, string>> = {
  inwestor: 'inwestor',
  'kierownik-budowy': 'kierownik budowy',
  projektant: 'projektant',
  wykonawca: 'wykonawca',
  geodeta: 'geodeta',
  urzad: 'urząd',
  bank: 'bank',
};

function Pojecia({ ids }: { ids: readonly string[] }) {
  const etykiety = useEtykietyPojec(ids);
  if (etykiety.size === 0) return null;
  return (
    <p className="text-xs text-tekst-slaby">
      Pojęcia:{' '}
      {ids.map((id, i) => (
        <span key={id}>
          {i > 0 && ', '}
          <Pojecie id={id}>{etykiety.get(id) ?? id}</Pojecie>
        </span>
      ))}
    </p>
  );
}

/**
 * Wiersz punktu listy (E21-05a): kratka (rola `checkbox`, nazwa = tytuł), „nie dotyczy”, „Po co?”
 * i szczegół zależnie od poziomu szczegółów (prosty: „Po co?” widoczne, szczegół pod „Więcej”;
 * pełny: oba zwinięte; ekspert: szczegół i odwołania w wierszu). Punkty własne mają „Edytuj” i „Usuń”.
 */
export function PanelListPunkt({
  p,
  dane,
  poziom,
  naStatus,
  naEdytuj,
  naUsun,
  zwarty,
}: {
  p: PunktWidoku;
  dane: PunktListy | undefined;
  poziom: PoziomSzczegolow;
  naStatus: (p: PunktWidoku, status: StatusPunktu) => void;
  naEdytuj?: () => void;
  naUsun?: () => void;
  zwarty?: boolean;
}) {
  const id = useId();
  const [poCo, ustawPoCo] = useState(false);
  const [wiecej, ustawWiecej] = useState(false);
  const prosty = poziom === 'prosty';
  const ekspert = poziom === 'ekspert';
  const poCoWidoczne = prosty || poCo;
  const szczegol = dane?.szczegol;
  const szczegolWidoczny = szczegol !== undefined && (ekspert || wiecej);
  const rodzaj = ETYKIETA_RODZAJU[p.rodzaj];
  const nieDotyczy = p.status === 'na';
  const odwolania = dane?.odwolania ?? [];
  return (
    <li
      data-testid="punkt-listy"
      data-punkt={p.id}
      data-status={p.status}
      className={`rounded-pole border border-obramowanie ${zwarty ? 'px-2 py-0.5' : 'px-2 py-1'}`}
    >
      <div className="flex flex-wrap items-start gap-x-2 gap-y-1">
        <label className="flex min-w-0 flex-1 items-start gap-2 py-1 max-sm:min-h-11">
          <input
            type="checkbox"
            data-punkt-pole={p.id}
            checked={p.status === 'done'}
            onChange={(e) => naStatus(p, e.target.checked ? 'done' : 'todo')}
            className="mt-0.5 h-5 w-5 shrink-0"
          />
          <span className={nieDotyczy ? 'text-tekst-slaby line-through' : undefined}>
            {p.tytul}
          </span>
        </label>
        <span className="flex flex-wrap items-center gap-1 text-xs text-tekst-slaby">
          {p.krytyczny && <strong className="text-blad">Krytyczny</strong>}
          {rodzaj !== undefined && <span>{rodzaj}</span>}
          {p.przedZakryciem && <span>przed zakryciem</span>}
          {nieDotyczy && <span>nie dotyczy</span>}
        </span>
      </div>
      <div className="flex flex-wrap items-center gap-1 pb-1">
        {!prosty && (
          <Przycisk
            rozmiar="xs"
            className={DOTYK}
            aria-expanded={poCo}
            aria-controls={poCo ? `${id}-poco` : undefined}
            onClick={() => ustawPoCo((o) => !o)}
          >
            Po co?
          </Przycisk>
        )}
        {szczegol !== undefined && !ekspert && (
          <Przycisk
            rozmiar="xs"
            className={DOTYK}
            aria-expanded={wiecej}
            aria-controls={wiecej ? `${id}-wiecej` : undefined}
            onClick={() => ustawWiecej((o) => !o)}
          >
            Więcej
          </Przycisk>
        )}
        <Przycisk
          rozmiar="xs"
          className={DOTYK}
          aria-pressed={nieDotyczy}
          aria-label={`Nie dotyczy: ${p.tytul}`}
          onClick={() => naStatus(p, nieDotyczy ? 'todo' : 'na')}
        >
          Nie dotyczy
        </Przycisk>
        {naEdytuj && (
          <Przycisk
            rozmiar="xs"
            className={DOTYK}
            aria-label={`Edytuj punkt: ${p.tytul}`}
            onClick={naEdytuj}
          >
            Edytuj
          </Przycisk>
        )}
        {naUsun && (
          <Przycisk
            rozmiar="xs"
            className={DOTYK}
            aria-label={`Usuń punkt: ${p.tytul}`}
            onClick={naUsun}
          >
            Usuń
          </Przycisk>
        )}
      </div>
      {poCoWidoczne && p.poCo !== null && (
        <p id={`${id}-poco`} className="pb-1 text-sm" data-testid="po-co">
          <strong>Po co?</strong> {p.poCo}
        </p>
      )}
      {szczegolWidoczny && (
        <p id={`${id}-wiecej`} className="pb-1 text-sm text-tekst-slaby" data-testid="szczegol">
          {szczegol}
        </p>
      )}
      {ekspert && odwolania.length > 0 && (
        <p className="pb-1 text-xs text-tekst-slaby">
          Odwołania: {odwolania.map((o) => `${o.zestaw} / ${o.klucz}`).join('; ')}
        </p>
      )}
      {dane?.odpowiada !== undefined && !zwarty && (
        <p className="pb-1 text-xs text-tekst-slaby">
          Odpowiada: {ODPOWIEDZIALNY[dane.odpowiada] ?? dane.odpowiada}
        </p>
      )}
      {prosty && poCoWidoczne && (dane?.pojecia?.length ?? 0) > 0 && (
        <Pojecia ids={dane?.pojecia ?? []} />
      )}
    </li>
  );
}
