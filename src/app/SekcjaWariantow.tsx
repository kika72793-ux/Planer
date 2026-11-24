import { useMemo } from 'react';
import type { Cennik } from '@/koszty/cennik';
import { formatujKwote } from '@/koszty/kwoty';
import type { PozycjaPrzedmiaru } from '@/koszty/przedmiar';
import {
  porownajWarianty,
  type GrupaWariantowDanych,
  type KosztWariantu,
  type Teza,
  type Wariant,
} from '@/koszty/warianty';
import type { Zestaw } from '@/reguly/schemat';
import type { Operacja, Projekt } from '@/projekt/schemat';
import { Przycisk } from '@/ui/Przycisk';
import { zMinusem } from '@/ui/minus';
import { OdnosnikPoradnika } from './PojecieLeniwe';

const DOTYK = 'max-sm:min-h-11 max-sm:min-w-11';
const BRAK_OPISU = 'Opis wariantu (czas, trwałość, plusy, minusy) pojawi się, gdy będą źródła.';
const BRAK_DANYCH = 'brak danych';

type Zrodlo = Teza['zrodlo'];

/** Źródło jako odnośnik w nowej karcie (https z danych; `rel="noopener noreferrer"`). */
function OdnosnikZrodla({ z }: { z: Zrodlo }) {
  return (
    <>
      {' '}
      <a
        href={z.url}
        target="_blank"
        rel="noopener noreferrer"
        className="text-akcent underline"
        data-testid="zrodlo-wariantu"
      >
        {z.opis}
      </a>{' '}
      <span className="text-tekst-slaby">(dostęp {z.dostep})</span>
    </>
  );
}

/** Puste pola opisu są ukryte (zamiast powtarzanego „brak opisu”) — ogólna uwaga jest raz na karcie. */
function ListaTez({ tezy, etykieta }: { tezy: readonly Teza[]; etykieta: string }) {
  if (tezy.length === 0) return null;
  return (
    <>
      <dt className="text-tekst-slaby">{etykieta}</dt>
      <dd>
        <ul className="list-disc pl-4">
          {tezy.map((t) => (
            <li key={t.tekst}>
              {t.tekst}
              <OdnosnikZrodla z={t.zrodlo} />
            </li>
          ))}
        </ul>
      </dd>
    </>
  );
}

function KartaWariantu({
  grupa,
  wariant,
  koszt,
  wybierz,
}: {
  grupa: GrupaWariantowDanych;
  wariant: Wariant;
  koszt: KosztWariantu;
  wybierz: () => void;
}) {
  const kosztTekst =
    koszt.bruttoGr !== null
      ? formatujKwote(koszt.bruttoGr)
      : koszt.brakPozycji
        ? `${BRAK_DANYCH} (w tym domu nie ma tego elementu)`
        : 'brak ceny';
  const roznica =
    koszt.roznicaDoWybranegoGr === null
      ? BRAK_DANYCH
      : koszt.wybrany
        ? 'wybrany'
        : `${koszt.roznicaDoWybranegoGr > 0 ? '+' : ''}${zMinusem(formatujKwote(koszt.roznicaDoWybranegoGr))}`;
  return (
    <li
      className={`rounded-pole border p-2 text-sm ${koszt.wybrany ? 'border-zaznaczenie-obw' : 'border-obramowanie'}`}
      data-testid="wariant"
      data-wariant={wariant.id}
      data-wybrany={koszt.wybrany ? 'true' : 'false'}
    >
      <p className="font-medium">
        {wariant.nazwa}
        {koszt.wybrany ? ' — wybrany' : ''}
        {koszt.domyslny ? ' (domyślny)' : ''}
      </p>
      <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-2 gap-y-1 text-xs">
        <dt className="text-tekst-slaby">Koszt dla tego domu</dt>
        <dd
          className="tabular-nums"
          data-testid="koszt-wariantu"
          data-gr={koszt.bruttoGr ?? undefined}
          data-brak-ceny={koszt.bruttoGr === null ? 'true' : undefined}
        >
          {kosztTekst}
          {koszt.bruttoGr !== null && koszt.bezStawki > 0
            ? ' (część w netto — brak stawki VAT)'
            : ''}
        </dd>
        <dt className="text-tekst-slaby">Różnica do wybranego</dt>
        <dd
          className="tabular-nums"
          data-testid="roznica-wariantu"
          data-gr={koszt.roznicaDoWybranegoGr ?? undefined}
        >
          {roznica}
        </dd>
        {wariant.czasDni && (
          <>
            <dt className="text-tekst-slaby">Czas</dt>
            <dd data-testid="czas-wariantu">
              {wariant.czasDni.min}–{wariant.czasDni.max} dni
              <OdnosnikZrodla z={wariant.czasDni.zrodlo} />
            </dd>
          </>
        )}
        {wariant.trwalosc && (
          <>
            <dt className="text-tekst-slaby">Trwałość</dt>
            <dd data-testid="trwalosc-wariantu">
              {wariant.trwalosc.opis}
              <OdnosnikZrodla z={wariant.trwalosc.zrodlo} />
            </dd>
          </>
        )}
        <ListaTez tezy={wariant.plusy} etykieta="Plusy" />
        <ListaTez tezy={wariant.minusy} etykieta="Minusy" />
      </dl>
      {!wariant.czasDni &&
        !wariant.trwalosc &&
        wariant.plusy.length === 0 &&
        wariant.minusy.length === 0 && (
          <p className="mt-1 text-xs text-tekst-slaby" data-testid="brak-opisu">
            {BRAK_OPISU}
          </p>
        )}
      <Przycisk
        rozmiar="xs"
        className={`mt-2 ${DOTYK}`}
        disabled={koszt.wybrany}
        // Nazwa dostępna zaczyna się od widocznego tekstu (WCAG 2.5.3, E23-11).
        aria-label={`${koszt.wybrany ? 'Wybrany' : 'Wybierz'} wariant: ${wariant.nazwa} (${grupa.nazwa})`}
        onClick={wybierz}
      >
        {koszt.wybrany ? 'Wybrany' : 'Wybierz'}
      </Przycisk>
    </li>
  );
}

/**
 * Porównanie wariantów materiałowych (E17-04b, ADR-042): dla każdej grupy karty wariantów (na telefonie
 * jedna pod drugą) z kosztem dla tego domu, różnicą do wybranego, czasem, trwałością, plusami, minusami
 * i źródłami (odnośniki w nowej karcie). „Wybierz” = `setCostVariant` (jedna operacja). Brak ceny to
 * „brak ceny”, nie 0; brak tez to „brak opisu — do uzupełnienia” (niczego nie zgadujemy).
 */
export function SekcjaWariantow({
  grupy,
  przedmiar,
  cennik,
  vat,
  dzis,
  costs,
  wykonaj,
}: {
  grupy: readonly GrupaWariantowDanych[];
  przedmiar: readonly PozycjaPrzedmiaru[];
  cennik: Cennik;
  vat: Zestaw | null;
  dzis: string;
  costs: NonNullable<Projekt['costs']>;
  wykonaj: (op: Operacja) => boolean;
}) {
  const porownania = useMemo(
    () => grupy.map((g) => porownajWarianty(g, przedmiar, cennik, { costs }, vat, dzis, grupy)),
    [grupy, przedmiar, cennik, costs, vat, dzis],
  );
  return (
    <section aria-label="Warianty materiałowe" className="mt-4" data-testid="warianty">
      <h3 className="text-sm font-semibold">Warianty materiałowe</h3>
      <p className="mb-2 text-xs text-tekst-slaby">
        Koszt liczony dla Twojego domu z cennika i Twoich cen. Plusy, minusy, czas i trwałość
        pokazujemy tylko ze źródłem — bez źródła pola są ukryte.
      </p>
      {grupy.map((g, i) => (
        <section
          key={g.id}
          aria-label={`Warianty: ${g.nazwa}`}
          className="mb-3"
          data-testid="grupa-wariantow"
          data-grupa={g.id}
        >
          <h4 className="mb-1 text-sm font-semibold">{g.nazwa}</h4>
          <div className="flex flex-col items-start">
            <OdnosnikPoradnika grupaId={g.id} nazwa={g.nazwa} />
          </div>
          <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {g.warianty.map((w) => {
              const koszt = porownania[i]?.find((x) => x.wariantId === w.id);
              return koszt ? (
                <KartaWariantu
                  key={w.id}
                  grupa={g}
                  wariant={w}
                  koszt={koszt}
                  wybierz={() =>
                    wykonaj({ type: 'setCostVariant', groupId: g.id, variantId: w.id })
                  }
                />
              ) : null;
            })}
          </ul>
        </section>
      ))}
    </section>
  );
}
