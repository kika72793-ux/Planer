import type { DaneWariantow, Teza } from '@/koszty/warianty';
import type { Zestaw } from '@/reguly/schemat';
import { informacjaOTerminie, BRAK_DANYCH_TERMINU } from '@/reguly/terminy';
import { regulyNaDzien } from '@/reguly/naDzien';
import { opisPodstawy } from '@/reguly/zestaw';
import { opisOdwolania } from '@/wiedza/powiazania';
import type { Poradnik } from '@/wiedza/poradnik';
import { dzisiaj } from './dzien';
import { zestawAplikacji, zestawProcedur } from './zestawAplikacji';
import { odmien } from '@/wspolne/liczebniki';

/**
 * Przepisy i warianty w widoku poradnika (E19-01f, ADR-044). Poradnik tylko odwołuje się do
 * `reguly/` (kluczem zestawu i reguły) i do `dane/ceny/warianty.json` — nie powtarza liczb ani tez.
 */

export const BRAK_OPISU = 'brak opisu — do uzupełnienia';
export const PRZEPIS_DO_UZUPELNIENIA = 'przepis do uzupełnienia';
export const DO_UZUPELNIENIA_URZAD = 'do uzupełnienia — sprawdź w urzędzie';

/**
 * Czytelna nazwa przepisu czekającego na uzupełnienie: początek opisu wpisu `doUzupelnienia` z zestawu
 * (do pierwszego „:”), np. „Budynek mieszkalny jednorodzinny” — bez surowego klucza (recenzja etapu 19).
 */
export function nazwaZOpisu(opis: string | null): string | null {
  const nazwa = opis?.split(/:| — /)[0]?.trim();
  return nazwa && nazwa.length <= 80 ? nazwa : null;
}

function zestawy(): Map<string, Zestaw> {
  const m = new Map<string, Zestaw>();
  for (const z of [zestawProcedur(), zestawAplikacji()]) m.set(z.id, z);
  return m;
}

function Wiersz({ nazwa, klucz, tresc }: { nazwa: string | null; klucz: string; tresc: string }) {
  return (
    <li data-testid="odwolanie" data-klucz={klucz} title={klucz}>
      <span className="font-medium">{nazwa ?? PRZEPIS_DO_UZUPELNIENIA}</span>
      <span className="block text-xs">{tresc}</span>
    </li>
  );
}

/** Odwołania poradnika do reguł: nazwa i podstawa z danych albo „brak danych / do uzupełnienia”. */
export function PrzepisyPoradnika({
  odwolania,
}: {
  odwolania: NonNullable<Poradnik['odwolania']>;
}) {
  const dzien = dzisiaj();
  const z = zestawy();
  return (
    <ul className="flex flex-col gap-2 pl-5 text-sm [list-style:disc]" data-testid="przepisy">
      {odwolania.map((o) => {
        const klucz = `${o.zestaw}/${o.klucz}`;
        const zestaw = z.get(o.zestaw);
        if (!zestaw)
          return <Wiersz key={klucz} nazwa={null} klucz={klucz} tresc={BRAK_DANYCH_TERMINU} />;
        const regula = regulyNaDzien(zestaw, dzien).find((r) => r.klucz === o.klucz);
        if (!regula) {
          const czeka = zestaw.doUzupelnienia.some((d) => d.klucz === o.klucz);
          return (
            <Wiersz
              key={klucz}
              nazwa={czeka ? nazwaZOpisu(opisOdwolania(Object.fromEntries(z), o)) : null}
              klucz={klucz}
              tresc={czeka ? DO_UZUPELNIENIA_URZAD : BRAK_DANYCH_TERMINU}
            />
          );
        }
        let tresc = `Podstawa: ${opisPodstawy(regula)}.`;
        if (regula.rodzaj === 'termin-ustawowy') {
          const t = informacjaOTerminie(zestaw, o.klucz, dzien, o.prog);
          tresc =
            t.status === 'znany'
              ? `${t.dni} ${odmien(t.dni, ['dzień kalendarzowy', 'dni kalendarzowe', 'dni kalendarzowych'])} — podstawa: ${t.podstawa.opis}.`
              : t.komunikat;
        }
        if (regula.weryfikacja.status === 'niezweryfikowana')
          tresc += ' Nie porównano z tekstem jednolitym — sprawdź w urzędzie.';
        return <Wiersz key={klucz} nazwa={regula.nazwa} klucz={klucz} tresc={tresc} />;
      })}
    </ul>
  );
}

function TezyWariantu({ tezy, etykieta }: { tezy: readonly Teza[]; etykieta: string }) {
  return (
    <>
      <dt className="text-tekst-slaby">{etykieta}</dt>
      <dd>
        {tezy.length === 0 ? (
          <span data-testid="brak-opisu-wariantu">{BRAK_OPISU}</span>
        ) : (
          <ul className="list-disc pl-4">
            {tezy.map((t) => (
              <li key={t.tekst}>
                {t.tekst}{' '}
                <a
                  href={t.zrodlo.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center text-akcent underline max-sm:min-h-11 max-sm:min-w-11"
                >
                  {t.zrodlo.opis}
                </a>{' '}
                <span className="text-xs text-tekst-slaby">(dostęp {t.zrodlo.dostep})</span>
              </li>
            ))}
          </ul>
        )}
      </dd>
    </>
  );
}

/** Plusy i minusy wariantów grup wskazanych przez poradnik — tylko z `warianty.json`. */
export function WariantyPoradnika({
  grupy,
  dane,
}: {
  grupy: readonly string[];
  dane: DaneWariantow;
}) {
  return (
    <div className="mt-3 flex flex-col gap-3" data-testid="warianty-poradnika">
      {grupy.map((id) => {
        const g = dane.grupy.find((x) => x.id === id);
        if (!g) return null;
        return (
          <section key={id} aria-label={`Warianty: ${g.nazwa}`} data-grupa={id}>
            <h5 className="text-xs font-semibold text-tekst-slaby">Warianty: {g.nazwa}</h5>
            <ul className="flex flex-col gap-2">
              {g.warianty.map((w) => (
                <li key={w.id} className="rounded-pole border border-obramowanie p-2 text-sm">
                  <p className="font-medium">{w.nazwa}</p>
                  <dl className="grid grid-cols-[auto_1fr] gap-x-2 gap-y-1 text-xs">
                    <TezyWariantu tezy={w.plusy} etykieta="Plusy" />
                    <TezyWariantu tezy={w.minusy} etykieta="Minusy" />
                  </dl>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
