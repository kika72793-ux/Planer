import { useId, useState } from 'react';
import type { ListaEtapu, PunktListy } from '@/budowa/listy';
import type { PoziomSzczegolow, PunktWidoku, StatusPunktu } from '@/budowa/postepList';
import type { StanPunktu } from '@/projekt/schemat';
import { Przycisk } from '@/ui/Przycisk';
import { fabryka, Leniwie } from './Leniwe';
import { ETYKIETA_RODZAJU, OPIS_BLOKADY_ZZ } from './listyUi';
import { Pojecie } from './PojecieLeniwe';
import { useEtykietyPojec } from './useEtykietyPojec';

/** Szczegóły punktu (E21-05b) — osobny leniwy kawałek, doczytywany przy pierwszym otwarciu. */
const szczegolyPunktu = fabryka(
  'SzczegolyPunktu',
  () => import('./SzczegolyPunktu'),
  (m) => m.SzczegolyPunktu,
);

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
 * i szczegół zależnie od poziomu szczegółów (prosty: „Po co?” widoczne, szczegół pod „Jak to zrobić?”;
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
  stan,
  blokadaZz,
  dzis,
  listy,
}: {
  p: PunktWidoku;
  dane: PunktListy | undefined;
  poziom: PoziomSzczegolow;
  naStatus: (p: PunktWidoku, status: StatusPunktu) => void;
  naEdytuj?: () => void;
  naUsun?: () => void;
  zwarty?: boolean;
  stan: StanPunktu | undefined;
  /** Preferencja „zdjęcie przed zakryciem” blokuje kratkę, dopóki nie ma zdjęcia (E21-05b). */
  blokadaZz: boolean;
  dzis: string;
  listy: readonly ListaEtapu[];
}) {
  const id = useId();
  const [poCo, ustawPoCo] = useState(false);
  const [wiecej, ustawWiecej] = useState(false);
  const [potwierdzenie, ustawPotwierdzenie] = useState(false);
  // `null` — zwinięte; `notatka` — otwarte przyciskiem „Notatka” (fokus w polu notatki).
  const [szczegoly, ustawSzczegoly] = useState<null | 'szczegoly' | 'notatka'>(null);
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
            aria-disabled={blokadaZz || undefined}
            aria-describedby={blokadaZz ? `${id}-zz` : undefined}
            onChange={(e) => {
              // Blokada `zz` nie wyłącza pola (fokus zostaje, czytnik czyta opis) — tylko nie pozwala odhaczyć.
              if (!blokadaZz) naStatus(p, e.target.checked ? 'done' : 'todo');
            }}
            className="mt-0.5 h-5 w-5 shrink-0"
          />
          <span className={nieDotyczy ? 'text-tekst-slaby line-through' : undefined}>
            {p.tytul}
          </span>
        </label>
        <span className="flex flex-wrap items-center gap-1 text-xs text-tekst-slaby">
          {p.krytyczny && <strong className="text-blad">Ważne</strong>}
          {rodzaj !== undefined && <span>{rodzaj}</span>}
          {p.przedZakryciem && <span>przed zakryciem</span>}
          {nieDotyczy && <span>nie dotyczy</span>}
          {dane?.doPotwierdzenia !== undefined &&
            (ekspert ? (
              <span className="font-medium text-ostrzezenie">
                do potwierdzenia: {dane.doPotwierdzenia}
              </span>
            ) : (
              <button
                type="button"
                className="rounded-pole border border-ostrzezenie px-1.5 py-0.5 font-medium text-ostrzezenie max-sm:min-h-11"
                aria-expanded={potwierdzenie}
                aria-controls={potwierdzenie ? `${id}-potw` : undefined}
                aria-label={`Sprawdź u doradcy: ${p.tytul}`}
                onClick={() => ustawPotwierdzenie((o) => !o)}
              >
                Sprawdź u doradcy
              </button>
            ))}
          {dane?.wazneDo !== undefined && dane.wazneDo < dzis && (
            <span className="font-medium text-ostrzezenie">
              sprawdź, czy program trwa (ważne do {dane.wazneDo})
            </span>
          )}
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
            Jak to zrobić?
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
        <Przycisk
          rozmiar="xs"
          className={DOTYK}
          aria-expanded={szczegoly !== null}
          aria-controls={szczegoly !== null ? `${id}-szczegoly` : undefined}
          aria-label={`Termin, zdjęcie, notatka: ${p.tytul}`}
          onClick={() => ustawSzczegoly((o) => (o === null ? 'szczegoly' : null))}
        >
          Termin, zdjęcie, notatka
        </Przycisk>
        <Przycisk
          rozmiar="xs"
          className={DOTYK}
          data-akcja="notatka"
          aria-label={`Notatka: ${p.tytul}`}
          onClick={() => ustawSzczegoly('notatka')}
        >
          Notatka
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
      {blokadaZz && (
        <p id={`${id}-zz`} className="pb-1 text-xs text-ostrzezenie" data-testid="blokada-zz">
          {OPIS_BLOKADY_ZZ}
        </p>
      )}
      {(stan?.due !== undefined || stan?.who !== undefined || stan?.notes !== undefined) && (
        <p className="pb-1 text-xs text-tekst-slaby" data-testid="skrot-stanu">
          {stan.due !== undefined && <span>Termin: {stan.due}. </span>}
          {stan.who !== undefined && <span>Kto: {stan.who}. </span>}
          {stan.notes !== undefined && <span>Notatka: {stan.notes.slice(0, 80)}</span>}
        </p>
      )}
      {potwierdzenie && !ekspert && dane?.doPotwierdzenia !== undefined && (
        <p
          id={`${id}-potw`}
          className="pb-1 text-sm text-ostrzezenie"
          data-testid="do-potwierdzenia"
        >
          Do potwierdzenia: {dane.doPotwierdzenia}
        </p>
      )}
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
      {szczegoly !== null && (
        <div id={`${id}-szczegoly`}>
          <Leniwie opis="szczegóły punktu">
            {(proba) => {
              const Szczegoly = szczegolyPunktu(proba);
              return (
                <Szczegoly
                  key={szczegoly}
                  punkt={p}
                  listy={listy}
                  dzis={dzis}
                  naNotatke={szczegoly === 'notatka'}
                />
              );
            }}
          </Leniwie>
        </div>
      )}
      {prosty && poCoWidoczne && (dane?.pojecia?.length ?? 0) > 0 && (
        <Pojecia ids={dane?.pojecia ?? []} />
      )}
    </li>
  );
}
