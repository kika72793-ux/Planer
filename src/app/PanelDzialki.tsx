import { useId, useState } from 'react';
import { opisyBokow } from '@/geometria/kierunki';
import { dlugosciBokow, katyWewnetrzne } from '@/geometria/wielokat';
import {
  operacjaDlugosciBoku,
  operacjaKataWierzcholka,
  operacjaUsunWierzcholek,
  operacjaWstawWierzcholek,
} from '@/projekt/edycjaGranicy';
import type { Operacja } from '@/projekt/schemat';
import { PoleDlugosci } from '@/ui/PoleDlugosci';
import { PoleKata } from '@/ui/PoleKata';
import { stopnieNaSetne } from '@/wspolne/jednostki';
import type { Wynik } from '@/wspolne/wynik';
import { opisBledu } from './bledy';
import { useMagazyn, useProjekt } from './kontekst';
import { Doczytywane, znajdzDzialke } from './Leniwe';
import { Przycisk } from '@/ui/Przycisk';
import { PrzyciskPomocy } from './PrzyciskPomocy';

/**
 * Panel działki (E1-06): wierzchołki edytowane liczbowo — współrzędne, długości boków, kąty,
 * wstawianie i usuwanie wierzchołków. Każda zmiana to jedna operacja (cofnij ją przywraca).
 */
export function PanelDzialki({
  naRysuj,
  naNumery,
}: {
  naRysuj: () => void;
  /** Numery wierzchołków na rzucie są widoczne, gdy fokus albo wskaźnik jest w panelu (E23-02b). */
  naNumery?: (widoczne: boolean) => void;
}) {
  const magazyn = useMagazyn();
  const dzialka = useProjekt((s) => s.historia.projekt.site);
  const granica = dzialka.boundary;
  const n = granica.length;
  const dlugosci = dlugosciBokow(granica);
  const katy = katyWewnetrzne(granica);
  const nazwy = opisyBokow(granica, dzialka.north, dzialka.road?.edge);
  // Nazwy kierunkowe (bez drogi) do listy wyboru boku od drogi.
  const kierunkowe = opisyBokow(granica, dzialka.north);
  const idDrogi = useId();
  const [bladDrogi, ustawBladDrogi] = useState<string | null>(null);

  /** Wykonuje operację; zwraca powód odrzucenia (pokazywany przy polu) albo null. */
  const wykonaj = (op: Wynik<Operacja>): string | null => {
    if (!op.ok) return op.blad;
    const wynik = magazyn.getState().sprobuj(op.wartosc);
    return wynik.ok ? null : opisBledu(wynik.blad);
  };

  return (
    <section
      aria-label="Działka"
      className="karta p-4"
      onFocus={() => naNumery?.(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) naNumery?.(false);
      }}
      onMouseEnter={() => naNumery?.(true)}
      onMouseLeave={() => naNumery?.(false)}
    >
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <h2 className="mr-auto font-semibold">Działka — wierzchołki i boki</h2>
        <PrzyciskPomocy panel="dzialka" tytul="Działka" />
        <Przycisk onClick={naRysuj}>Narysuj granicę od nowa</Przycisk>
      </div>
      <Doczytywane opis="Znajdź działkę">
        {(proba) => {
          const Znajdz = znajdzDzialke(proba);
          return <Znajdz naRysuj={naRysuj} />;
        }}
      </Doczytywane>
      <div className="mb-3 flex flex-col gap-1">
        <label htmlFor={idDrogi} className="text-sm">
          Bok od drogi
        </label>
        <select
          id={idDrogi}
          className="rounded-pole border border-obramowanie-mocne bg-powierzchnia px-2 py-1"
          value={dzialka.road?.edge ?? ''}
          aria-invalid={bladDrogi !== null}
          onChange={(e) => {
            const v = e.target.value;
            ustawBladDrogi(
              wykonaj({
                ok: true,
                wartosc: { type: 'setRoad', edge: v === '' ? null : Number(v) },
              }),
            );
          }}
        >
          <option value="">nie wskazano</option>
          {kierunkowe.map((o) => (
            <option key={o.indeks} value={o.indeks}>
              {`Bok ${o.indeks + 1}–${((o.indeks + 1) % n) + 1} (${o.nazwa})`}
            </option>
          ))}
        </select>
        {bladDrogi && (
          <p role="alert" className="text-sm text-blad">
            {bladDrogi}
          </p>
        )}
      </div>
      <ol className="flex flex-col gap-3">
        {granica.map((p, i) => {
          const nr = i + 1;
          const nastepny = ((i + 1) % n) + 1;
          return (
            <li
              key={i}
              className="grid grid-cols-2 gap-2 rounded-pole border border-obramowanie p-2"
              data-testid={`wierzcholek-${nr}`}
            >
              <PoleDlugosci
                etykieta={`Wierzchołek ${nr}: x`}
                wartosc={p[0]}
                naZatwierdz={(x) =>
                  wykonaj({ ok: true, wartosc: { type: 'setVertex', index: i, point: [x, p[1]] } })
                }
              />
              <PoleDlugosci
                etykieta={`Wierzchołek ${nr}: y`}
                wartosc={p[1]}
                naZatwierdz={(y) =>
                  wykonaj({ ok: true, wartosc: { type: 'setVertex', index: i, point: [p[0], y] } })
                }
              />
              <PoleKata
                etykieta={`Kąt w wierzchołku ${nr}`}
                wartosc={stopnieNaSetne(katy[i] ?? 0)}
                naZatwierdz={(kat) => wykonaj(operacjaKataWierzcholka(dzialka, i, kat))}
              />
              <PoleDlugosci
                etykieta={`Bok ${nr}–${nastepny} (${nazwy[i]?.nazwa ?? ''})`}
                wartosc={Math.round(dlugosci[i] ?? 0)}
                naZatwierdz={(mm) => wykonaj(operacjaDlugosciBoku(dzialka, i, mm))}
              />
              <div className="col-span-2 flex items-end gap-1">
                <Przycisk
                  rozmiar="s"
                  title={`Wstaw wierzchołek w środku boku ${nr}–${nastepny}`}
                  aria-label={`Wstaw wierzchołek w środku boku ${nr}–${nastepny}`}
                  onClick={() => wykonaj(operacjaWstawWierzcholek(dzialka, i))}
                >
                  + wierzchołek
                </Przycisk>
                <Przycisk
                  rozmiar="s"
                  title={`Usuń wierzchołek ${nr}`}
                  aria-label={`Usuń wierzchołek ${nr}`}
                  disabled={n <= 3}
                  onClick={() => wykonaj(operacjaUsunWierzcholek(dzialka, i))}
                >
                  ×
                </Przycisk>
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
