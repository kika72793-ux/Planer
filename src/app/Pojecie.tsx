import { useEffect, useState, type ReactNode } from 'react';
import { Podpowiedz } from '@/ui/Podpowiedz';
import type { Haslo, Slownik } from '@/wiedza/slownik';
import type { Wynik } from '@/wspolne/wynik';
import { fabryka, Leniwie } from './Leniwe';

/** Okno poradników — osobny kawałek, doczytywany dopiero po „Więcej w słowniku”. */
const okno = fabryka(
  'PoradnikiOkno',
  () => import('./PoradnikiOkno'),
  (m) => m.PoradnikiOkno,
);
const DOTYK = 'max-sm:min-h-11 max-sm:min-w-11';

/**
 * Podpowiedź „co to znaczy” (E19-02c, ADR-044): `<Pojecie id="sso">SSO</Pojecie>`. Słownik
 * wczytuje się dopiero przy pierwszym otwarciu; treść: definicja ze źródłem albo „Definicja czeka
 * na sprawdzone źródło”, plus „Więcej w słowniku” (otwiera okno poradników na haśle; zamknięcie
 * wraca fokusem do przycisku podpowiedzi). Poza JS startowym — używane tylko w panelach leniwych.
 */
export function Pojecie({ id, children }: { id: string; children: ReactNode }) {
  const [otwarta, ustawOtwarta] = useState(false);
  const [wczytano, ustawWczytano] = useState(false);
  const [wynik, ustawWynik] = useState<Wynik<Slownik, string[]> | null>(null);
  const [oknoOtwarte, ustawOkno] = useState<{ haslo: string } | { poradnik: string } | null>(null);
  const [widoczne, ustawWidoczne] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => {
    if (!wczytano) return;
    let zywy = true;
    void import('./danePoradnikow').then(async (m) => {
      const [w, i] = await Promise.all([m.slownikPoradnikow(), m.indeksPoradnikow()]);
      if (!zywy) return;
      ustawWynik(w);
      // „Więcej w poradniku” tylko dla poradników o widocznym statusie (nie `planowany`).
      if (i.ok)
        ustawWidoczne(
          new Set(i.wartosc.poradniki.filter((p) => p.status !== 'planowany').map((p) => p.slug)),
        );
    });
    return () => {
      zywy = false;
    };
  }, [wczytano]);
  const haslo = wynik?.ok ? (wynik.wartosc.hasla.find((h) => h.id === id) ?? null) : null;
  const slownik = wynik?.ok ? wynik.wartosc : null;
  return (
    <>
      <Podpowiedz
        etykieta={children}
        nazwa={`Co to znaczy: ${haslo?.termin ?? id}`}
        naZmiane={(o) => {
          ustawOtwarta(o);
          if (o) ustawWczytano(true);
        }}
      >
        {otwarta && (
          <Tresc
            id={id}
            wynik={wynik}
            haslo={haslo}
            slownik={slownik}
            poradnik={haslo?.poradniki?.find((p) => widoczne.has(p))}
            naOkno={ustawOkno}
          />
        )}
      </Podpowiedz>
      {oknoOtwarte !== null && (
        <Leniwie opis="słownik">
          {(proba) => {
            const Okno = okno(proba);
            return <Okno poczatkowy={oknoOtwarte} naZamknij={() => ustawOkno(null)} />;
          }}
        </Leniwie>
      )}
    </>
  );
}

function Tresc({
  id,
  wynik,
  haslo,
  slownik,
  poradnik,
  naOkno,
}: {
  id: string;
  wynik: Wynik<Slownik, string[]> | null;
  haslo: Haslo | null;
  slownik: Slownik | null;
  poradnik: string | undefined;
  naOkno: (p: { haslo: string } | { poradnik: string }) => void;
}) {
  if (wynik === null) return <span aria-live="polite">Wczytywanie…</span>;
  if (!wynik.ok || !slownik || !haslo)
    return <span data-testid="pojecie-blad">Nie udało się wczytać hasła „{id}”.</span>;
  const def = haslo.definicja;
  const zrodla = def ? slownik.zrodla.filter((z) => def.zrodla.includes(z.id)) : [];
  return (
    <span data-testid="pojecie" className="flex flex-col gap-1">
      <strong>{haslo.termin}</strong>
      {def ? (
        <span data-testid="pojecie-definicja">{def.tekst}</span>
      ) : (
        <span data-testid="pojecie-brak">Definicja czeka na sprawdzone źródło.</span>
      )}
      {haslo.status !== 'gotowy' && (
        <span className="text-ostrzezenie" data-testid="pojecie-status">
          {haslo.status === 'do-uzupelnienia'
            ? 'hasło do uzupełnienia'
            : 'wersja robocza — niesprawdzona przez specjalistę'}
        </span>
      )}
      {zrodla.map((z) => (
        <a
          key={z.id}
          href={z.url}
          target="_blank"
          rel="noopener noreferrer"
          className={`inline-flex items-center text-akcent underline ${DOTYK}`}
        >
          {z.tytul}
        </a>
      ))}
      <button
        type="button"
        onClick={() => naOkno({ haslo: id })}
        className={`inline-flex items-center self-start text-akcent underline ${DOTYK}`}
      >
        Więcej w słowniku
      </button>
      {poradnik !== undefined && (
        <button
          type="button"
          onClick={() => naOkno({ poradnik })}
          className={`inline-flex items-center self-start text-akcent underline ${DOTYK}`}
        >
          Więcej w poradniku
        </button>
      )}
    </span>
  );
}
