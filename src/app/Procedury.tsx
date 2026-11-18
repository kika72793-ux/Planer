import { useId, useMemo } from 'react';
import { NAZWA_TYPU } from '@/projekt/obiekty';
import type { Obiekt, ProceduraProjektu } from '@/projekt/schemat';
import { postepListy } from '@/reguly/listaKontrolna';
import {
  PROCEDURA_DO_PROJEKTU,
  proceduryObiektow,
  wymagaProcedury,
  type KreatorProcedury,
  type OstrzezenieProcedury,
} from '@/reguly/procedury';
import type { Procedura } from '@/reguly/rodzaje';
import { opisBledu } from './bledy';
import { Pojecie } from './PojecieLeniwe';
import { useMagazyn, useProjekt } from './kontekst';
import { dzisiaj, listaKontrolna, zestawProcedur } from './zestawAplikacji';
import { PrzyciskPomocy } from './PrzyciskPomocy';

const NAZWA_PROCEDURY: Record<Procedura, string> = {
  'bez-formalnosci': 'bez formalności',
  zgloszenie: 'zgłoszenie',
  pozwolenie: 'pozwolenie na budowę',
};

const OSTRZEZENIE: Record<OstrzezenieProcedury, string> = {
  'nie-ustalono': 'Nie ustalono procedury — sprawdź z urzędem.',
  'brak-wyboru': 'Nie wybrano procedury dla tego obiektu.',
  'wybor-lagodniejszy': 'Wybrana procedura jest łagodniejsza niż proponowana.',
};

/** Kreator procedury dla całego projektu (zestaw PB-procedury, dzień = dzisiaj). */
function useKreator(): KreatorProcedury {
  const projekt = useProjekt((s) => s.historia.projekt);
  const zestaw = useMemo(() => zestawProcedur(), []);
  return useMemo(() => proceduryObiektow(projekt, zestaw, dzisiaj()), [projekt, zestaw]);
}

function opisZestawu(k: KreatorProcedury): string {
  const stan = k.zestaw.stanPrawnyNa ?? 'nieustalony';
  return `Zestaw ${k.zestaw.id}, wersja ${k.zestaw.wersja}, stan prawny na: ${stan}`;
}

/**
 * Sekcja „Procedura” w panelu obiektu (E4-09, ADR-033): propozycja z podstawą i wersją
 * zestawu, wybór użytkownika (operacja `setProcedure`) i ostrzeżenia.
 */
export function SekcjaProcedury({ obiekt }: { obiekt: Obiekt }) {
  const magazyn = useMagazyn();
  const kreator = useKreator();
  const id = useId();
  if (!wymagaProcedury(obiekt)) return null;
  const p = kreator.obiekty.find((x) => x.obiektId === obiekt.id);
  if (!p) return null;
  const wybrana = p.wybrana === null ? '' : PROCEDURA_DO_PROJEKTU[p.wybrana];

  return (
    <section
      aria-labelledby={`${id}-naglowek`}
      className="mt-3 border-t border-obramowanie pt-3 text-sm"
      data-testid="procedura-obiektu"
    >
      <h3 id={`${id}-naglowek`} className="mb-1 font-semibold">
        Procedura
      </h3>
      <p data-testid="proponowana-procedura">
        {p.proponowana === null ? (
          'Proponowana: nie ustalono — sprawdź z urzędem'
        ) : (
          <>
            Proponowana: <strong>{NAZWA_PROCEDURY[p.proponowana]}</strong>
            {p.podstawa && ` — ${p.podstawa.opis}`}
            {p.wymagaSprawdzenia && ' (reguła niezweryfikowana — wymaga sprawdzenia)'}
          </>
        )}
      </p>
      {p.podstawa && (
        <details className="text-xs text-tekst-slaby">
          <summary>Cytat</summary>
          <blockquote>{p.podstawa.cytat}</blockquote>
        </details>
      )}
      <p className="text-xs text-tekst-slaby" data-testid="wersja-procedur">
        {opisZestawu(kreator)}
      </p>
      <label htmlFor={id} className="mt-2 block">
        Wybrana procedura
      </label>
      <select
        id={id}
        className="rounded-pole border border-obramowanie-mocne bg-powierzchnia px-2 py-1"
        value={wybrana}
        onChange={(e) => {
          const v = e.target.value;
          const w = magazyn.getState().sprobuj({
            type: 'setProcedure',
            objectId: obiekt.id,
            procedure: v === '' ? null : (v as ProceduraProjektu),
          });
          /* v8 ignore next -- odniesienie do istniejącego obiektu; błąd tylko przy awarii */
          if (!w.ok) console.error(opisBledu(w.blad));
        }}
      >
        <option value="">nie wybrano</option>
        <option value="exempt">bez formalności</option>
        <option value="notification">zgłoszenie</option>
        <option value="permit">pozwolenie na budowę</option>
      </select>
      {p.ostrzezenia.length > 0 && (
        <ul className="mt-2 text-ostrzezenie" data-testid="ostrzezenia-procedury">
          {p.ostrzezenia.map((o) => (
            <li key={o}>⚠ Ostrzeżenie: {OSTRZEZENIE[o]}</li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Lista kontrolna „od działki do odbioru” z postępem i licznikiem obiektów bez procedury. */
export function PanelListyKontrolnej({ obiekty }: { obiekty: readonly Obiekt[] }) {
  const magazyn = useMagazyn();
  const projekt = useProjekt((s) => s.historia.projekt);
  const lista = useMemo(() => listaKontrolna(), []);
  const kreator = useKreator();
  const postep = postepListy(lista, projekt);
  const idNaglowka = useId();
  const bezWyboru = kreator.obiekty.filter((o) => o.wybrana === null);
  const nazwa = (id: string) => {
    const o = obiekty.find((x) => x.id === id);
    return o ? `${NAZWA_TYPU[o.type]} „${id}”` : id;
  };

  return (
    <section aria-labelledby={idNaglowka} className="karta p-4" data-testid="lista-kontrolna">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <h2 id={idNaglowka} className="mr-auto font-semibold">
          Lista kontrolna — {lista.nazwa.toLowerCase()}
        </h2>
        <PrzyciskPomocy panel="procedury" tytul="Formalności i lista kontrolna" />
      </div>
      <p className="mb-2 text-xs text-tekst-slaby" data-testid="slowniczek">
        Pojęcia: <Pojecie id="zgloszenie">zgłoszenie</Pojecie>,{' '}
        <Pojecie id="pozwolenie-na-budowe">pozwolenie na budowę</Pojecie>,{' '}
        <Pojecie id="projekt-budowlany">projekt budowlany</Pojecie>,{' '}
        <Pojecie id="adaptacja-projektu">adaptacja projektu</Pojecie>
      </p>
      <div className="mb-2 flex items-center gap-2 text-sm">
        <progress
          value={postep.zrobione}
          max={postep.wszystkie}
          aria-label="Postęp listy kontrolnej"
          className="w-40"
        />
        <span data-testid="postep-listy">
          {postep.zrobione} z {postep.wszystkie}
        </span>
      </div>
      <ul className="flex flex-col gap-1 text-sm">
        {postep.kroki.map((k) => (
          <li key={k.id}>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={k.zrobiony}
                onChange={(e) =>
                  magazyn
                    .getState()
                    .sprobuj({ type: 'setChecklistStep', step: k.id, done: e.target.checked })
                }
              />
              {k.nazwa}
            </label>
          </li>
        ))}
      </ul>
      {bezWyboru.length > 0 && (
        <p className="mt-2 text-sm text-ostrzezenie" data-testid="bez-procedury">
          ⚠ Obiekty bez wybranej procedury: {bezWyboru.map((o) => nazwa(o.obiektId)).join(', ')}
        </p>
      )}
      <p className="mt-1 text-xs text-tekst-slaby">{opisZestawu(kreator)}</p>
    </section>
  );
}
