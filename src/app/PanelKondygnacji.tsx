import { useId, useState } from 'react';
import { poziomyKondygnacji, zgodnoscWysokosci } from '@/projekt/kondygnacje';
import type { Kondygnacja, Obiekt, Operacja } from '@/projekt/schemat';
import { PoleDlugosci } from '@/ui/PoleDlugosci';
import { Przycisk } from '@/ui/Przycisk';
import { zMinusem } from '@/ui/minus';
import { formatujM } from '@/wspolne/jednostki';
import { opisBledu } from './bledy';
import { useMagazyn, useProjekt } from './kontekst';
import {
  DODAJ,
  mozeDodac,
  NAZWA_RODZAJU,
  operacjaDodajKondygnacje,
  pozycjeUsuniecia,
  skutkiUsunieciaKondygnacji,
  type RodzajDodawany,
} from './kondygnacjePanel';
import { Potwierdzenie } from './Potwierdzenie';
import { PrzyciskPomocy } from './PrzyciskPomocy';

type Dom = Obiekt & { type: 'house' };

const RODZAJE: readonly RodzajDodawany[] = ['upper', 'attic', 'basement'];

/**
 * Kondygnacje zaznaczonego domu (E13-01d, ADR-039): dodawanie (piętro, poddasze, piwnica),
 * nazwa, wysokość w świetle i strop, usuwanie z potwierdzeniem oraz ostrzeżenie, gdy wysokość
 * ścian domu nie równa się sumie kondygnacji nadziemnych (szybka poprawka).
 */
export function PanelKondygnacji({
  dom,
  naDodano,
}: {
  dom: Dom;
  /** Kondygnacja dodana — rzut 2D może się na nią przełączyć. */
  naDodano?: (id: string) => void;
}) {
  const magazyn = useMagazyn();
  const obiekty = useProjekt((s) => s.historia.projekt.objects);
  const [blad, ustawBlad] = useState<string | null>(null);
  const [usuwana, ustawUsuwana] = useState<string | null>(null);

  const wyslij = (op: Operacja): string | null => {
    const wynik = magazyn.getState().sprobuj(op);
    return wynik.ok ? null : opisBledu(wynik.blad);
  };
  const poziomy = poziomyKondygnacji(dom.floors);
  const zgodnosc = zgodnoscWysokosci(dom);
  const doUsuniecia = dom.floors.find((f) => f.id === usuwana);

  return (
    <section
      aria-label="Kondygnacje"
      className="mt-3 rounded-pole border border-obramowanie p-2"
      data-testid="panel-kondygnacji"
    >
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <h3 className="mr-auto text-sm font-semibold">Kondygnacje</h3>
        <PrzyciskPomocy panel="kondygnacje" tytul="Kondygnacje" />
      </div>
      <div className="mb-2 flex flex-wrap gap-1">
        {RODZAJE.map((r) => (
          <Przycisk
            key={r}
            rozmiar="xs"
            disabled={!mozeDodac(dom, r)}
            onClick={() => {
              const { op, id } = operacjaDodajKondygnacje(obiekty, dom, r);
              const b = wyslij(op);
              ustawBlad(b);
              if (!b) naDodano?.(id);
            }}
          >
            {DODAJ[r]}
          </Przycisk>
        ))}
      </div>
      {blad && (
        <p role="alert" className="mb-2 text-xs text-blad">
          {blad}
        </p>
      )}
      {!zgodnosc.zgodna && (
        <div
          data-testid="ostrzezenie-wysokosci"
          className="mb-2 rounded-pole border border-ostrzezenie p-2 text-xs"
        >
          <p>
            Wysokość ścian domu ({formatujM(zgodnosc.wysokoscScian)}) nie równa się sumie
            kondygnacji nadziemnych ze stropami ({formatujM(zgodnosc.sumaKondygnacji)}).
          </p>
          <Przycisk
            className="mt-1"
            rozmiar="xs"
            onClick={() =>
              ustawBlad(wyslij({ type: 'setHeight', id: dom.id, height: zgodnosc.sumaKondygnacji }))
            }
          >
            Ustaw wysokość ścian na {formatujM(zgodnosc.sumaKondygnacji)}
          </Przycisk>
        </div>
      )}
      <ol aria-label="Lista kondygnacji" className="flex flex-col gap-2">
        {/* Od góry budynku w dół — jak w przekroju; kolejność w DOM = kolejność wizualna. */}
        {dom.floors
          .map((f, i) => ({ f, i }))
          .reverse()
          .map(({ f, i }) => (
            <WierszKondygnacji
              key={f.id}
              f={f}
              poziom={poziomy[i] ?? 0}
              naZmien={(zmiany) => wyslij(setFloor(dom, f, zmiany))}
              naUsun={f.kind === 'ground' ? null : () => ustawUsuwana(f.id)}
            />
          ))}
      </ol>
      {doUsuniecia && (
        <Potwierdzenie
          tytul={`Usunąć kondygnację „${doUsuniecia.name}”?`}
          opis="Razem z kondygnacją zniknie wszystko, co do niej należy. Jedno „Cofnij” przywróci wszystko."
          pozycje={pozycjeUsuniecia(skutkiUsunieciaKondygnacji(obiekty, dom, doUsuniecia.id))}
          zatwierdz="Usuń kondygnację"
          naAnuluj={() => ustawUsuwana(null)}
          naZgode={() => {
            ustawBlad(wyslij({ type: 'removeFloor', objectId: dom.id, floorId: doUsuniecia.id }));
            ustawUsuwana(null);
          }}
        />
      )}
    </section>
  );
}

type Zmiany = Partial<Pick<Kondygnacja, 'name' | 'height' | 'slab'>>;

function setFloor(dom: Dom, f: Kondygnacja, zmiany: Zmiany): Operacja {
  return {
    type: 'setFloor',
    objectId: dom.id,
    floor: { id: f.id, name: f.name, kind: f.kind, height: f.height, slab: f.slab, ...zmiany },
  };
}

function WierszKondygnacji({
  f,
  poziom,
  naZmien,
  naUsun,
}: {
  f: Kondygnacja;
  poziom: number;
  naZmien: (zmiany: Zmiany) => string | null;
  naUsun: (() => void) | null;
}) {
  const idNazwy = useId();
  const [nazwa, ustawNazwe] = useState(f.name);
  const [blad, ustawBlad] = useState<string | null>(null);
  const zatwierdzNazwe = () => {
    const czysta = nazwa.trim();
    if (czysta === f.name) {
      ustawNazwe(f.name);
      ustawBlad(null);
      return;
    }
    const b = naZmien({ name: czysta });
    ustawBlad(b);
    if (!b) ustawNazwe(czysta);
  };
  return (
    <li
      className="grid grid-cols-2 gap-2 rounded-pole border border-obramowanie p-2"
      data-testid={`kondygnacja-${f.id}`}
    >
      <div className="col-span-2 flex items-end justify-between gap-2">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <label htmlFor={idNazwy} className="text-sm text-tekst-slaby">
            {`${NAZWA_RODZAJU[f.kind]}: nazwa`}
          </label>
          <input
            id={idNazwy}
            type="text"
            maxLength={40}
            value={nazwa}
            aria-invalid={blad ? true : undefined}
            className="min-w-0 rounded-pole border border-obramowanie-mocne bg-powierzchnia px-2 py-1"
            onChange={(e) => ustawNazwe(e.target.value)}
            onBlur={zatwierdzNazwe}
            onKeyDown={(e) => {
              if (e.key === 'Enter') zatwierdzNazwe();
              else if (e.key === 'Escape') {
                ustawNazwe(f.name);
                ustawBlad(null);
              }
            }}
          />
        </div>
        {naUsun && (
          <Przycisk aria-label={`Usuń kondygnację ${f.name}`} rozmiar="s" onClick={naUsun}>
            ×
          </Przycisk>
        )}
      </div>
      {blad && (
        <p role="alert" className="col-span-2 text-xs text-blad">
          {blad}
        </p>
      )}
      <PoleDlugosci
        etykieta={`${f.name}: wysokość w świetle`}
        wartosc={f.height}
        naZatwierdz={(height) => naZmien({ height })}
      />
      <PoleDlugosci
        etykieta={`${f.name}: strop`}
        wartosc={f.slab}
        naZatwierdz={(slab) => naZmien({ slab })}
      />
      <p className="col-span-2 text-xs text-tekst-slaby">
        Posadzka: {zMinusem(formatujM(poziom))} względem terenu
      </p>
    </li>
  );
}
