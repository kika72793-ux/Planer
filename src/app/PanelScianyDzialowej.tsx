import { useState } from 'react';
import { SZEROKOSC_DRZWI_WEWNETRZNYCH } from '@/projekt/domyslne';
import { dlugoscOgrodzenia, type ObiektTypu } from '@/projekt/obiekty';
import type { Operacja } from '@/projekt/schemat';
import { PoleDlugosci } from '@/ui/PoleDlugosci';
import { Przycisk } from '@/ui/Przycisk';
import { PrzelacznikiSkrzydla } from './PrzelacznikiSkrzydla';

/** Pierwszy wolny identyfikator drzwi („drzwi-1”, „drzwi-2”, …). */
export function noweIdDrzwi(o: ObiektTypu<'partition'>): string {
  const zajete = new Set(o.doors.map((d) => d.id));
  let n = 1;
  while (zajete.has(`drzwi-${n}`)) n++;
  return `drzwi-${n}`;
}

/**
 * Położenie nowych drzwi (mm od początku łamanej): środek pierwszego odcinka, na którym mieszczą
 * się drzwi domyślnej szerokości; null — nie mieszczą się nigdzie.
 */
export function polozenieNowychDrzwi(o: ObiektTypu<'partition'>): number | null {
  const szer = SZEROKOSC_DRZWI_WEWNETRZNYCH;
  let poczatek = 0;
  for (let i = 0; i + 1 < o.points.length; i++) {
    const [p, q] = [o.points[i], o.points[i + 1]] as [[number, number], [number, number]];
    const d = Math.hypot(q[0] - p[0], q[1] - p[1]);
    const at = Math.floor(poczatek + (d - szer) / 2);
    const wolne = o.doors.every((x) => x.at + x.width <= at || x.at >= at + szer);
    if (d >= szer && at >= poczatek && wolne) return at;
    poczatek += d;
  }
  return null;
}

/**
 * Ściana działowa (E8-01): grubość, wysokość i drzwi (położenie od początku ściany,
 * szerokość, usuwanie). Każda zmiana to jedna operacja.
 */
export function PanelScianyDzialowej({
  sciana,
  wykonaj,
}: {
  sciana: ObiektTypu<'partition'>;
  wykonaj: (op: Operacja) => string | null;
}) {
  const [blad, ustawBlad] = useState<string | null>(null);
  const dodaj = () => {
    const at = polozenieNowychDrzwi(sciana);
    if (at === null) {
      ustawBlad('Drzwi nie mieszczą się na żadnym odcinku ściany');
      return;
    }
    ustawBlad(
      wykonaj({
        type: 'setDoor',
        objectId: sciana.id,
        door: { id: noweIdDrzwi(sciana), at, width: SZEROKOSC_DRZWI_WEWNETRZNYCH },
      }),
    );
  };
  const drzwi = [...sciana.doors].sort((a, b) => a.at - b.at);
  return (
    <div className="mt-2 flex flex-col gap-2" data-testid="panel-sciany-dzialowej">
      <div className="grid grid-cols-2 gap-2">
        <PoleDlugosci
          etykieta="Grubość"
          wartosc={sciana.thickness}
          naZatwierdz={(thickness) =>
            wykonaj({ type: 'setAttributes', id: sciana.id, attributes: { thickness } })
          }
        />
        <PoleDlugosci
          etykieta="Wysokość ściany"
          wartosc={sciana.height}
          naZatwierdz={(height) => wykonaj({ type: 'setHeight', id: sciana.id, height })}
        />
      </div>
      <h3 className="text-sm font-semibold">
        Drzwi{' '}
        <span className="font-normal text-tekst-slaby">
          (ściana {(dlugoscOgrodzenia(sciana) / 1000).toFixed(2).replace('.', ',')} m)
        </span>
      </h3>
      {drzwi.length === 0 && <p className="text-sm text-tekst-slaby">Bez drzwi.</p>}
      <ul className="flex flex-col gap-2">
        {drzwi.map((d) => (
          <li
            key={d.id}
            className="grid grid-cols-[1fr_1fr_auto] items-end gap-2"
            data-testid="drzwi-sciany"
          >
            <PoleDlugosci
              etykieta={`Drzwi ${d.id}: od początku`}
              wartosc={d.at}
              naZatwierdz={(at) =>
                wykonaj({ type: 'setDoor', objectId: sciana.id, door: { ...d, at } })
              }
            />
            <PoleDlugosci
              etykieta={`Drzwi ${d.id}: szerokość`}
              wartosc={d.width}
              naZatwierdz={(width) =>
                wykonaj({ type: 'setDoor', objectId: sciana.id, door: { ...d, width } })
              }
            />
            <PrzelacznikiSkrzydla
              id={d.id}
              zawiasy={d.hinge}
              kierunek={d.swing}
              etykietyZawiasow={['Zawiasy: początek', 'Zawiasy: koniec']}
              opcjeKierunku={[
                ['left', 'W lewo'],
                ['right', 'W prawo'],
              ]}
              naZmien={(skrzydlo) => {
                const { hinge: _h, swing: _s, ...bez } = d;
                ustawBlad(
                  wykonaj({
                    type: 'setDoor',
                    objectId: sciana.id,
                    door: skrzydlo ? { ...bez, ...skrzydlo } : bez,
                  }),
                );
              }}
            />
            <Przycisk
              rozmiar="s"
              onClick={() =>
                ustawBlad(wykonaj({ type: 'removeDoor', objectId: sciana.id, doorId: d.id }))
              }
            >
              Usuń
            </Przycisk>
          </li>
        ))}
      </ul>
      <Przycisk rozmiar="s" className="self-start" onClick={dodaj}>
        Dodaj drzwi
      </Przycisk>
      {blad && (
        <span role="alert" className="text-sm text-blad">
          {blad}
        </span>
      )}
    </div>
  );
}
