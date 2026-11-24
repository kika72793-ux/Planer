import { useId, useState } from 'react';
import {
  bledyObrysu,
  czyBokSkrajny,
  czyObrysProstokatny,
  obrysL,
  obrysLokalny,
  przeniesOtwory,
  rozpoznajL,
} from '@/projekt/obrys';
import { bledyOkienDachowych } from '@/projekt/dach';
import type { Budynek } from '@/projekt/obiekty';
import { nazwyScian } from '@/projekt/otwory';
import type { Dach, Operacja } from '@/projekt/schemat';
import { PoleDlugosci } from '@/ui/PoleDlugosci';
import { formatujMDokladnie, type Mm, type SetneStopnia } from '@/wspolne/jednostki';
import { opisBledu } from './bledy';
import { useMagazyn } from './kontekst';
import { Potwierdzenie } from './Potwierdzenie';
import { Przycisk } from '@/ui/Przycisk';
import { zMinusem } from '@/ui/minus';

const NAZWA_DACHU: Readonly<Record<Dach['type'], string>> = {
  flat: 'płaski',
  shed: 'jednospadowy',
  gable: 'dwuspadowy',
  hip: 'czterospadowy',
};
const DACHY: readonly Dach['type'][] = ['flat', 'shed', 'gable', 'hip'];
const NAZWA_OTWORU = { window: 'okno', door: 'drzwi' } as const;

/** Domyślny wymiar wycięcia „L”: około jednej trzeciej boku, w setkach mm (zawsze 0 < x < bok). */
function trzecia(bok: Mm): Mm {
  const x = Math.round(bok / 3 / 100) * 100;
  return x > 0 && x < bok ? x : Math.max(1, Math.floor(bok / 2));
}

/** Dach nowego typu z tymi samymi: nachyleniem, okapem i oknami dachowymi. */
function dachTypu(typ: Dach['type'], b: Budynek): Dach {
  const { pitch, overhang, windows } = b.roof;
  const wspolne = { pitch, overhang, windows };
  switch (typ) {
    case 'flat':
      return { type: 'flat', ...wspolne };
    case 'shed': {
      const obrys = obrysLokalny(b);
      const fall =
        b.roof.type === 'shed'
          ? b.roof.fall
          : Math.max(
              0,
              obrys.findIndex((_, k) => czyBokSkrajny(obrys, k)),
            );
      return { type: 'shed', fall, ...wspolne };
    }
    case 'gable':
      return { type: 'gable', ridge: b.size[0] >= b.size[1] ? 'x' : 'y', ...wspolne };
    case 'hip':
      return { type: 'hip', ...wspolne };
  }
}

type Pojedyncza = Exclude<Operacja, { type: 'batch' }>;

interface Oczekujaca {
  tytul: string;
  pozycje: string[];
  ops: Pojedyncza[];
}

/**
 * Kształt i dach budynku (E2-11, ADR-020): prostokąt albo „L”, wymiary „L” liczbowo, obrys
 * nierozpoznany tylko do odczytu z przyciskiem „Zamień na prostokąt”, typ dachu (dwu- i
 * czterospadowy tylko dla prostokąta). Zmiana, po której otwory nie leżą na ścianach nowego
 * obrysu (albo dach przestaje być dozwolony), wymaga zgody — wtedy jeden `batch`, więc jedno
 * „cofnij” przywraca wszystko.
 */
export function PanelKsztaltu({ budynek, north }: { budynek: Budynek; north: SetneStopnia }) {
  const magazyn = useMagazyn();
  const idKsztaltu = useId();
  const idDachu = useId();
  const idWyjasnienia = useId();
  const [blad, ustawBlad] = useState<string | null>(null);
  const [oczekujaca, ustawOczekujaca] = useState<Oczekujaca | null>(null);

  const l = rozpoznajL(budynek.outline);
  const prostokat = czyObrysProstokatny(budynek);
  const inny = !prostokat && !l;
  const nazwyS = nazwyScian(budynek, north);

  const wyslij = (op: Operacja): string | null => {
    const wynik = magazyn.getState().sprobuj(op);
    return wynik.ok ? null : opisBledu(wynik.blad);
  };

  /** Zmiana obrysu (null = prostokąt); zwraca komunikat błędu albo null (też gdy czeka zgoda). */
  const zmienObrys = (outline: [Mm, Mm][] | null): string | null => {
    ustawBlad(null);
    const przeniesienie = przeniesOtwory(budynek, outline);
    const nowyProstokat = przeniesienie.outline === undefined;
    const pozycje: string[] = [];
    const ops: Pojedyncza[] = [];
    for (const id of przeniesienie.nieprzeniesione) {
      const sciana = budynek.walls.find((s) => s.openings.some((o) => o.id === id));
      const otwor = sciana?.openings.find((o) => o.id === id);
      const gdzie = sciana ? (nazwyS[sciana.side] ?? `ściana ${sciana.side}`) : '';
      pozycje.push(
        `Usunięcie: ${otwor ? NAZWA_OTWORU[otwor.kind] : 'otwór'} „${id}” (${gdzie}) — nie leży na ścianie nowego obrysu`,
      );
      ops.push({ type: 'removeOpening', objectId: budynek.id, openingId: id });
    }
    let dach: Dach = budynek.roof;
    let dachZmieniony = false;
    if (!nowyProstokat && (budynek.roof.type === 'gable' || budynek.roof.type === 'hip')) {
      pozycje.push(
        `Zmiana dachu: ${NAZWA_DACHU[budynek.roof.type]} na płaski — dach dwu- i czterospadowy jest tylko dla obrysu prostokątnego`,
      );
      dach = dachTypu('flat', budynek);
      dachZmieniony = true;
    } else if (dach.type === 'shed' && przeniesienie.fall !== undefined) {
      dach = { ...dach, fall: przeniesienie.fall };
    }
    // Okna dachowe, które nie zmieszczą się w dachu na nowym obrysie, usuwamy razem ze zmianą.
    const wynikowy = {
      id: budynek.id,
      pos: budynek.pos,
      rot: budynek.rot,
      size: przeniesienie.size,
      outline: przeniesienie.outline,
      roof: dach,
    };
    const zleOkna = new Set(bledyOkienDachowych(wynikowy).map((e) => e.indeks));
    if (zleOkna.size > 0) {
      for (const indeks of [...zleOkna].sort((x, y) => x - y)) {
        const okno = dach.windows[indeks];
        pozycje.push(
          `Usunięcie: okno dachowe „${okno?.id ?? indeks}” — nie zmieści się w dachu na nowym obrysie`,
        );
      }
      dach = { ...dach, windows: dach.windows.filter((_, i) => !zleOkna.has(i)) };
      dachZmieniony = true;
    }
    if (dachZmieniony) ops.push({ type: 'setRoof', id: budynek.id, roof: dach });
    const setOutline: Pojedyncza = { type: 'setOutline', id: budynek.id, outline };
    if (ops.length === 0) return wyslij(setOutline);
    ustawOczekujaca({
      tytul: 'Zmiana kształtu usunie lub zmieni elementy',
      pozycje,
      ops: [...ops, setOutline],
    });
    return null;
  };

  /** Pola „L”: sprawdza zakresy i obrys, potem wysyła `setOutline`. */
  const ustawL = (w: Mm, d: Mm, a: Mm, b: Mm): string | null => {
    if (a <= 0 || b <= 0) return 'Wycięcie musi mieć dodatnią szerokość i głębokość';
    if (a >= w || b >= d) {
      return `Wycięcie musi być mniejsze niż obrys (${formatujMDokladnie(w)} × ${formatujMDokladnie(d)})`;
    }
    const obrys = obrysL(w, d, a, b);
    const bledy = bledyObrysu(obrys, [w, d]);
    if (bledy.length > 0) return bledy.join('; ');
    return zmienObrys(obrys);
  };

  const zmienDach = (typ: Dach['type']) => {
    ustawBlad(wyslij({ type: 'setRoof', id: budynek.id, roof: dachTypu(typ, budynek) }));
  };

  const ksztalt = prostokat ? 'rect' : l ? 'l' : 'inny';

  return (
    <section
      aria-label="Kształt i dach budynku"
      className="mt-3 rounded-pole border border-obramowanie p-2"
      data-testid="panel-ksztaltu"
    >
      <h3 className="mb-2 text-sm font-semibold">Kształt</h3>
      <div
        role="radiogroup"
        aria-labelledby={idKsztaltu}
        className="flex flex-wrap items-center gap-3"
      >
        <span id={idKsztaltu} className="text-sm text-tekst-slaby">
          Obrys:
        </span>
        <label className="flex items-center gap-1 text-sm">
          <input
            type="radio"
            name={`ksztalt-${budynek.id}`}
            checked={ksztalt === 'rect'}
            onChange={() => ustawBlad(zmienObrys(null))}
          />
          prostokąt
        </label>
        <label className="flex items-center gap-1 text-sm">
          <input
            type="radio"
            name={`ksztalt-${budynek.id}`}
            checked={ksztalt === 'l'}
            onChange={() => {
              const [w, d] = budynek.size;
              ustawBlad(ustawL(w, d, trzecia(w), trzecia(d)));
            }}
          />
          „L”
        </label>
        {inny && <span className="text-sm text-tekst-slaby">inny (z pliku)</span>}
      </div>

      {l && (
        <div className="mt-2 grid grid-cols-2 gap-2" data-testid="pola-l">
          <PoleDlugosci
            etykieta="Obrys: szerokość"
            wartosc={l.w}
            naZatwierdz={(w) => ustawL(w, l.d, l.a, l.b)}
          />
          <PoleDlugosci
            etykieta="Obrys: głębokość"
            wartosc={l.d}
            naZatwierdz={(d) => ustawL(l.w, d, l.a, l.b)}
          />
          <PoleDlugosci
            etykieta="Wycięcie: szerokość"
            wartosc={l.a}
            naZatwierdz={(a) => ustawL(l.w, l.d, a, l.b)}
          />
          <PoleDlugosci
            etykieta="Wycięcie: głębokość"
            wartosc={l.b}
            naZatwierdz={(b) => ustawL(l.w, l.d, l.a, b)}
          />
          <p className="col-span-2 text-xs text-tekst-slaby">
            Wycięcie jest w narożniku najdalszym od początku budynku; inne położenie — obrotem.
          </p>
        </div>
      )}

      {inny && (
        <div className="mt-2" data-testid="obrys-inny">
          <p className="text-xs text-tekst-slaby">
            Obrys z pliku nie jest prostokątem ani „L” — wierzchołki tylko do odczytu.
          </p>
          <ol className="mt-1 grid grid-cols-2 gap-x-3 text-sm" aria-label="Wierzchołki obrysu">
            {(budynek.outline ?? []).map(([x, y], i) => (
              <li key={i}>
                {i}: ({zMinusem(formatujMDokladnie(x))}; {zMinusem(formatujMDokladnie(y))})
              </li>
            ))}
          </ol>
          <Przycisk rozmiar="s" className="mt-2" onClick={() => ustawBlad(zmienObrys(null))}>
            Zamień na prostokąt
          </Przycisk>
        </div>
      )}

      {blad && (
        <p role="alert" className="mt-2 text-xs text-blad" data-testid="blad-ksztaltu">
          {blad}
        </p>
      )}

      <div className="mt-3 flex flex-col gap-1">
        <label htmlFor={idDachu} className="text-sm text-tekst-slaby">
          Typ dachu
        </label>
        <select
          id={idDachu}
          className="rounded-pole border border-obramowanie-mocne bg-powierzchnia px-2 py-1"
          value={budynek.roof.type}
          aria-describedby={prostokat ? undefined : idWyjasnienia}
          onChange={(e) => zmienDach(e.target.value as Dach['type'])}
        >
          {DACHY.map((t) => (
            <option
              key={t}
              value={t}
              disabled={!prostokat && (t === 'gable' || t === 'hip') && budynek.roof.type !== t}
            >
              {NAZWA_DACHU[t]}
            </option>
          ))}
        </select>
        {!prostokat && (
          <p id={idWyjasnienia} className="text-xs text-tekst-slaby">
            Dach dwu- i czterospadowy jest dostępny tylko dla obrysu prostokątnego.
          </p>
        )}
      </div>

      {oczekujaca && (
        <Potwierdzenie
          tytul={oczekujaca.tytul}
          opis="Ta zmiana kształtu nie zachowa poniższych elementów. Jedno „Cofnij” przywróci wszystko."
          pozycje={oczekujaca.pozycje}
          zatwierdz="Zmień kształt"
          naAnuluj={() => ustawOczekujaca(null)}
          naZgode={() => {
            ustawBlad(wyslij({ type: 'batch', ops: oczekujaca.ops }));
            ustawOczekujaca(null);
          }}
        />
      )}
    </section>
  );
}
