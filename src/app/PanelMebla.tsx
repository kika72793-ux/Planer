import { useId, useState } from 'react';
import { obrocWokolSrodka } from '@/projekt/meble';
import type { Dom, Mebel, Operacja } from '@/projekt/schemat';
import { ostrzezeniaMebli } from '@/wnetrza/kolizjeMebli';
import { pozycjaMebla } from '@/wnetrza/katalogMebli';
import type { KluczMebla } from '@/widok2d/meble2d';
import type { DaneMebli } from '@/widok2d/mebleWidoku';
import { PoleDlugosci } from '@/ui/PoleDlugosci';
import { PoleKata } from '@/ui/PoleKata';
import { PoleKoloru } from '@/ui/PoleKoloru';
import { Przycisk } from '@/ui/Przycisk';
import { formatujM } from '@/wspolne/jednostki';
import { opisBledu } from './bledy';
import { useMagazyn, useProjekt } from './kontekst';
import { operacjaPowielMebel } from './mebleUi';

/**
 * Panel zaznaczonego mebla (E15-02d, ADR-040): nazwa z katalogu, wymiary (tylko do odczytu),
 * położenie narożnika i obrót, kolor, odbicie, powielenie, usunięcie i ostrzeżenia
 * (ergonomia — nie przepis). Każda zmiana to jedna operacja `setFurniture` / `removeFurniture`.
 */
export function PanelMebla({
  dom,
  floorId,
  mebel,
  dane,
  naMebel,
}: {
  dom: Dom;
  floorId: string;
  mebel: Mebel;
  dane: DaneMebli;
  naMebel: (klucz: KluczMebla | null) => void;
}) {
  const magazyn = useMagazyn();
  const projekt = useProjekt((s) => s.historia.projekt);
  const idWymiarow = useId();
  const [blad, ustawBlad] = useState<string | null>(null);
  const poz = pozycjaMebla(dane.katalog, mebel.catalogId);
  const ostrzezenia = ostrzezeniaMebli(
    projekt,
    dom.id,
    floorId,
    dane.katalog,
    dane.ergonomia,
  ).filter((o) => o.mebelId === mebel.id);

  const wyslij = (op: Operacja): string | null => {
    const w = magazyn.getState().sprobuj(op);
    const b = w.ok ? null : opisBledu(w.blad);
    ustawBlad(b);
    return b;
  };
  const zapisz = (nowy: Mebel) =>
    wyslij({ type: 'setFurniture', objectId: dom.id, floorId, furniture: nowy });
  const zKlucza = (id: string): KluczMebla => ({ domId: dom.id, floorId, id });
  const kolor = mebel.color ?? poz?.kolorDomyslny ?? '#cccccc';

  return (
    <div
      className="mt-3 rounded-pole border border-zaznaczenie-obw p-2"
      data-testid="panel-mebla"
      role="group"
      aria-label="Zaznaczony mebel"
    >
      <div className="mb-2 flex items-center justify-between gap-2">
        <h4 className="text-sm font-semibold">
          {poz?.nazwa ?? mebel.catalogId}{' '}
          <span className="font-normal text-tekst-slaby">„{mebel.id}”</span>
        </h4>
        <Przycisk rozmiar="xs" onClick={() => naMebel(null)}>
          Odznacz mebel
        </Przycisk>
      </div>
      {!poz && (
        <p className="mb-2 text-xs text-ostrzezenie">
          Nieznana pozycja katalogu „{mebel.catalogId}” — mebel pokazany jako prostopadłościan.
        </p>
      )}

      <p id={idWymiarow} className="mb-1 text-xs text-tekst-slaby">
        Wymiary (z katalogu, tylko do odczytu)
      </p>
      <div className="mb-2 grid grid-cols-3 gap-2" role="group" aria-labelledby={idWymiarow}>
        {(['Szerokość', 'Głębokość', 'Wysokość'] as const).map((nazwa, i) => (
          <label key={nazwa} className="flex min-w-0 flex-col gap-1 text-sm text-tekst-slaby">
            {`${nazwa} mebla`}
            <input
              readOnly
              value={formatujM(mebel.size[i] as number)}
              className="min-w-0 rounded-pole border border-obramowanie bg-tlo px-2 py-1 text-tekst"
            />
          </label>
        ))}
      </div>

      <div className="grid grid-cols-2 gap-2">
        <PoleDlugosci
          etykieta="Mebel: położenie x (narożnik)"
          wartosc={mebel.pos[0]}
          naZatwierdz={(x) => zapisz({ ...mebel, pos: [x, mebel.pos[1]] })}
        />
        <PoleDlugosci
          etykieta="Mebel: położenie y (narożnik)"
          wartosc={mebel.pos[1]}
          naZatwierdz={(y) => zapisz({ ...mebel, pos: [mebel.pos[0], y] })}
        />
        <PoleKata
          etykieta="Mebel: obrót"
          wartosc={mebel.rot}
          naZatwierdz={(rot) => zapisz(obrocWokolSrodka(mebel, rot))}
        />
        <PoleKoloru
          etykieta="Kolor mebla"
          wartosc={kolor}
          naZmiane={(color) => zapisz({ ...mebel, color })}
        />
      </div>

      <div className="mt-2 flex flex-wrap gap-1">
        {mebel.color !== undefined && (
          <Przycisk
            rozmiar="xs"
            onClick={() => {
              const { color: _kolor, ...bez } = mebel;
              void _kolor;
              zapisz(bez);
            }}
          >
            Kolor z katalogu
          </Przycisk>
        )}
        <Przycisk
          rozmiar="xs"
          aria-pressed={mebel.mirror === true}
          onClick={() => {
            const { mirror: _odbicie, ...bez } = mebel;
            void _odbicie;
            zapisz(mebel.mirror === true ? bez : { ...bez, mirror: true });
          }}
        >
          Odbij
        </Przycisk>
        <Przycisk
          rozmiar="xs"
          onClick={() => {
            const { op, mebel: kopia } = operacjaPowielMebel(dom, floorId, mebel);
            if (wyslij(op) === null) naMebel(zKlucza(kopia.id));
          }}
        >
          Duplikuj
        </Przycisk>
        <Przycisk
          rozmiar="xs"
          wariant="niebezpieczny"
          onClick={() => {
            if (
              wyslij({ type: 'removeFurniture', objectId: dom.id, furnitureId: mebel.id }) === null
            )
              naMebel(null);
          }}
        >
          Usuń mebel
        </Przycisk>
      </div>
      {blad && (
        <p role="alert" className="mt-2 text-xs text-blad">
          {blad}
        </p>
      )}

      <div className="mt-2" data-testid="ostrzezenia-mebla">
        <h5 className="text-xs font-semibold">Ostrzeżenia (ergonomia — nie przepis)</h5>
        {ostrzezenia.length === 0 ? (
          <p className="text-xs text-tekst-slaby">Brak ostrzeżeń.</p>
        ) : (
          <ul className="list-disc pl-4 text-xs">
            {ostrzezenia.map((o) => (
              <li key={`${o.rodzaj}-${o.z ?? ''}`}>{o.komunikat}</li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
