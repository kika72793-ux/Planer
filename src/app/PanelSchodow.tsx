import { useState } from 'react';
import type { Dom, Operacja, Schody } from '@/projekt/schemat';
import { ERGONOMIA_SCHODOW, ocenaErgonomii } from '@/wnetrza/ergonomiaSchodow';
import { ostrzezeniaSchodow } from '@/wnetrza/schody';
import { PoleDlugosci } from '@/ui/PoleDlugosci';
import { PoleKata } from '@/ui/PoleKata';
import { PoleLiczbowe } from '@/ui/PoleLiczbowe';
import { Przycisk } from '@/ui/Przycisk';
import type { KluczSchodow } from '@/widok2d/schody2d';
import { porazka, sukces } from '@/wspolne/wynik';
import { useProjekt } from './kontekst';

const calkowita = (t: string) =>
  /^\s*\d+\s*$/.test(t) ? sukces(Number(t)) : porazka('Podaj liczbę całkowitą');

function PoleCalkowite({
  etykieta,
  wartosc,
  naZatwierdz,
}: {
  etykieta: string;
  wartosc: number;
  naZatwierdz: (v: number) => string | null;
}) {
  return (
    <PoleLiczbowe
      etykieta={etykieta}
      wartosc={wartosc}
      formatuj={String}
      doEdycji={String}
      parsuj={calkowita}
      naZatwierdz={naZatwierdz}
    />
  );
}

const RODZAJE: Record<Schody['kind'], string> = {
  straight: 'proste',
  l: 'ze spocznikiem (L)',
  winder: 'zabiegowe',
};

/**
 * Schody kondygnacji domu (E13-03c): lista schodów aktywnej kondygnacji, edycja zaznaczonych
 * (rodzaj, szerokość, podniesienia, stopień, zakręt, położenie, obrót), wskazówka 2h + s
 * (ergonomia, nie przepis) i ostrzeżenia geometrii. Każda zmiana to jedna operacja `setStairs`.
 */
export function PanelSchodow({
  dom,
  floorId,
  wybrane,
  naWybor,
  wykonaj,
}: {
  dom: Dom;
  floorId: string;
  wybrane: KluczSchodow | null;
  naWybor: (klucz: KluczSchodow | null) => void;
  wykonaj: (op: Operacja) => string | null;
}) {
  const projekt = useProjekt((s) => s.historia.projekt);
  const [blad, ustawBlad] = useState<string | null>(null);
  const kondygnacja = dom.floors.find((f) => f.id === floorId);
  if (!kondygnacja) return null;
  const klucz = (id: string): KluczSchodow => ({ domId: dom.id, floorId, id });
  const s =
    wybrane && wybrane.domId === dom.id && wybrane.floorId === floorId
      ? kondygnacja.stairs.find((x) => x.id === wybrane.id)
      : undefined;
  const zapisz = (stairs: Schody) =>
    wykonaj({ type: 'setStairs', objectId: dom.id, floorId, stairs });
  const zmien = (zmiany: Partial<Schody>) => (s ? zapisz({ ...s, ...zmiany }) : null);
  const zmienRodzaj = (kind: Schody['kind']) => {
    if (!s) return null;
    const { turn: _t, split: _s, ...baza } = s;
    return zapisz(
      kind === 'straight'
        ? { ...baza, kind }
        : {
            ...baza,
            kind,
            turn: s.turn ?? 'left',
            split: s.split ?? Math.max(1, Math.floor(s.risers / 2)),
          },
    );
  };
  const H = kondygnacja.height + kondygnacja.slab;
  const ocena = s ? ocenaErgonomii(H, s.risers, s.going) : null;
  const ostrzezenia = s ? ostrzezeniaSchodow(projekt, dom.id, floorId, s.id) : [];

  return (
    <section
      aria-label="Schody"
      className="mt-3 rounded-pole border border-obramowanie p-2"
      data-testid="panel-schodow"
    >
      <h3 className="text-sm font-semibold">
        Schody <span className="font-normal text-tekst-slaby">({kondygnacja.name})</span>
      </h3>
      {kondygnacja.stairs.length === 0 && (
        <p className="text-sm text-tekst-slaby">Brak schodów na tej kondygnacji.</p>
      )}
      <ul className="mt-1 flex flex-wrap gap-1">
        {kondygnacja.stairs.map((x) => (
          <li key={x.id}>
            <Przycisk
              rozmiar="xs"
              aria-pressed={s?.id === x.id}
              onClick={() => naWybor(klucz(x.id))}
            >
              {x.id}
            </Przycisk>
          </li>
        ))}
      </ul>
      {s && ocena && (
        <div className="mt-2 flex flex-col gap-2" data-testid={`schody-${s.id}`}>
          <div className="flex flex-col gap-1">
            <label htmlFor="schody-rodzaj" className="text-sm text-tekst-slaby">
              Rodzaj schodów
            </label>
            <select
              id="schody-rodzaj"
              className="rounded-pole border border-obramowanie-mocne bg-powierzchnia px-2 py-1"
              value={s.kind}
              onChange={(e) => ustawBlad(zmienRodzaj(e.target.value as Schody['kind']))}
            >
              {Object.entries(RODZAJE).map(([k, nazwa]) => (
                <option key={k} value={k}>
                  {nazwa}
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <PoleDlugosci
              etykieta="Szerokość biegu"
              wartosc={s.width}
              naZatwierdz={(width) => zmien({ width })}
            />
            <PoleDlugosci
              etykieta="Szerokość stopnia"
              wartosc={s.going}
              naZatwierdz={(going) => zmien({ going })}
            />
            <PoleCalkowite
              etykieta="Liczba podniesień"
              wartosc={s.risers}
              naZatwierdz={(risers) => zmien({ risers })}
            />
            {s.kind !== 'straight' && (
              <>
                <PoleCalkowite
                  etykieta="Podniesień przed zakrętem"
                  wartosc={s.split ?? 1}
                  naZatwierdz={(split) => zmien({ split })}
                />
                <div className="flex flex-col gap-1">
                  <label htmlFor="schody-zakret" className="text-sm text-tekst-slaby">
                    Zakręt
                  </label>
                  <select
                    id="schody-zakret"
                    className="rounded-pole border border-obramowanie-mocne bg-powierzchnia px-2 py-1"
                    value={s.turn ?? 'left'}
                    onChange={(e) => ustawBlad(zmien({ turn: e.target.value as 'left' | 'right' }))}
                  >
                    <option value="left">w lewo</option>
                    <option value="right">w prawo</option>
                  </select>
                </div>
              </>
            )}
            <PoleDlugosci
              etykieta="Schody: położenie X"
              wartosc={s.pos[0]}
              naZatwierdz={(x) => zmien({ pos: [x, s.pos[1]] })}
            />
            <PoleDlugosci
              etykieta="Schody: położenie Y"
              wartosc={s.pos[1]}
              naZatwierdz={(y) => zmien({ pos: [s.pos[0], y] })}
            />
            <PoleKata
              etykieta="Schody: obrót"
              wartosc={s.rot}
              naZatwierdz={(rot) => zmien({ rot })}
            />
          </div>
          <p
            className="text-sm"
            data-testid="wskazowka-schodow"
            data-zgodna={ocena.zgodna ? 'tak' : 'nie'}
          >
            h = {Math.round(H / s.risers)} mm, s = {s.going} mm, 2h + s = {ocena.dwaHPlusSMm} mm
            (zakres {ERGONOMIA_SCHODOW.min}–{ERGONOMIA_SCHODOW.max} mm):{' '}
            {ocena.zgodna
              ? 'w zakresie'
              : ocena.kierunek === 'ponizej'
                ? 'poniżej zakresu'
                : 'powyżej zakresu'}{' '}
            — <span className="text-tekst-slaby">wskazówka ergonomiczna — nie przepis</span>
          </p>
          {ostrzezenia
            .filter((o) => o.rodzaj !== 'ergonomia')
            .map((o) => (
              <p
                key={o.rodzaj}
                role="alert"
                className="text-sm text-ostrzezenie"
                data-testid="ostrzezenie-schodow"
              >
                {o.komunikat}
              </p>
            ))}
          <Przycisk
            rozmiar="s"
            className="self-start"
            onClick={() => {
              ustawBlad(wykonaj({ type: 'removeStairs', objectId: dom.id, stairsId: s.id }));
              naWybor(null);
            }}
          >
            Usuń schody
          </Przycisk>
        </div>
      )}
      {blad && (
        <span role="alert" className="text-sm text-blad">
          {blad}
        </span>
      )}
    </section>
  );
}
