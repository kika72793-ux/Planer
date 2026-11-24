import { useId, useState } from 'react';
import type { ListaEtapu } from '@/budowa/listy';
import type { PunktWidoku } from '@/budowa/postepList';
import { MAKS_ZDJEC_PRZED_ZAKRYCIEM, MAKS_ZDJEC_PUNKTU, type Operacja } from '@/projekt/schemat';
import { Przycisk } from '@/ui/Przycisk';
import { opisBledu } from './bledy';
import { useMagazyn, useProjekt } from './kontekst';
import { funkcjaWlaczona, KOSZTORYS_WLACZONY } from './funkcje';
import { fabryka, Leniwie } from './Leniwe';
import { MAKS_NOTATKI, operacjaPolaPunktu, type ZmianaStanu } from './listyUi';
import { SzczegolyZdjecia } from './SzczegolyZdjecia';

const DOTYK = 'max-sm:min-h-11 max-sm:min-w-11';
const POLE =
  'min-w-0 rounded-pole border border-obramowanie-mocne bg-powierzchnia px-2 py-1 max-sm:min-h-11';

/** Ceny punktu — osobny leniwy kawałek (cennik, kosztorys), tylko przy włączonym kosztorysie. */
const cenyPunktu = fabryka(
  'SzczegolyCen',
  () => import('./SzczegolyCen'),
  (m) => m.SzczegolyCen,
);

/** Protokoły prób, powtarzanie i okres (E22-04c) — osobny leniwy kawałek, tylko przy funkcji „protokoły”. */
const protokolyPunktu = fabryka(
  'ProtokolyPunktu',
  () => import('./ProtokolyPunktu'),
  (m) => m.ProtokolyPunktu,
);

/**
 * Szczegóły punktu listy (E21-05b, ADR-049 p. 9, 11, 13): data zrobienia, termin, „kto”, „to moje”,
 * notatka, zdjęcia, dla odbiorów przed zakryciem „Zdjęcie przed zakryciem” i „wpis w dzienniku budowy”,
 * ceny (przy włączonym kosztorysie). Każda zmiana pola to jedna operacja `setCheckState` (jedno
 * „Cofnij”); tekst zapisuje się po opuszczeniu pola albo przyciskiem. Leniwy kawałek panelu list.
 */
export function SzczegolyPunktu({
  punkt,
  listy,
  dzis,
  naNotatke,
}: {
  punkt: PunktWidoku;
  listy: readonly ListaEtapu[];
  dzis: string;
  /** Ustawiane na `true`, gdy szczegóły otwarto przyciskiem „Notatka” (fokus w polu notatki). */
  naNotatke: boolean;
}) {
  const magazyn = useMagazyn();
  const projekt = useProjekt((s) => s.historia.projekt);
  const stan = projekt.checks?.state[punkt.id];
  const id = useId();
  const [blad, ustawBlad] = useState<string | null>(null);
  const wykonaj = (zmiana: ZmianaStanu) => {
    // Stan z magazynu w chwili zapisu: zdjęcie dodane po awansie danych nie gubi wcześniejszych zmian.
    const op: Operacja | null = operacjaPolaPunktu(
      punkt.id,
      magazyn.getState().historia.projekt,
      zmiana,
    );
    if (op === null) return;
    const w = magazyn.getState().sprobuj(op);
    ustawBlad(w.ok ? null : opisBledu(w.blad));
  };
  const aktualne = (pole: 'photos' | 'coveredPhotos'): string[] => [
    ...(magazyn.getState().historia.projekt.checks?.state[punkt.id]?.[pole] ?? []),
  ];
  const wykonawcy = (projekt.construction?.contractors ?? []).map((w) => w.name.slice(0, 80));
  const podpowiedzi = [...new Set(['Ja', ...wykonawcy])];
  const usterka = punkt.rodzaj === 'usterka';
  const dataZrobienia = stan?.status === 'done' ? stan.on : undefined;

  return (
    <div
      data-testid="szczegoly-punktu"
      className="mt-1 flex flex-col gap-2 border-t border-obramowanie pt-2"
    >
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {dataZrobienia !== undefined && (
          <div className="flex flex-col gap-1">
            <label htmlFor={`${id}-on`} className="text-xs text-tekst-slaby">
              Data zrobienia
            </label>
            <input
              id={`${id}-on`}
              type="date"
              value={dataZrobienia}
              className={POLE}
              onChange={(e) => e.target.value !== '' && wykonaj({ on: e.target.value })}
            />
          </div>
        )}
        <div className="flex flex-col gap-1">
          <label htmlFor={`${id}-due`} className="text-xs text-tekst-slaby">
            {usterka ? 'Termin naprawy' : 'Termin'}
          </label>
          <input
            id={`${id}-due`}
            type="date"
            value={stan?.due ?? ''}
            className={POLE}
            onChange={(e) => wykonaj({ due: e.target.value === '' ? null : e.target.value })}
          />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor={`${id}-who`} className="text-xs text-tekst-slaby">
            {usterka ? 'Wykonawca' : 'Kto'}
          </label>
          <PoleTekstu
            key={stan?.who ?? ''}
            id={`${id}-who`}
            poczatkowa={stan?.who ?? ''}
            maks={80}
            lista={`${id}-kto`}
            naZatwierdz={(t) => wykonaj({ who: t.trim() === '' ? null : t.trim() })}
          />
          <datalist id={`${id}-kto`}>
            {podpowiedzi.map((n) => (
              <option key={n} value={n} />
            ))}
          </datalist>
        </div>
        <label className="flex items-center gap-2 text-sm max-sm:min-h-11">
          <input
            type="checkbox"
            checked={stan?.mine === true}
            className="h-5 w-5"
            onChange={(e) => wykonaj({ mine: e.target.checked })}
          />
          To moje
        </label>
      </div>

      <Notatka
        key={stan?.notes ?? ''}
        id={`${id}-notatka`}
        poczatkowa={stan?.notes ?? ''}
        fokus={naNotatke}
        naZapisz={(t) => wykonaj({ notes: t.trim() === '' ? null : t })}
      />

      <SzczegolyZdjecia
        nazwa="Zdjęcia punktu"
        ids={stan?.photos ?? []}
        maks={MAKS_ZDJEC_PUNKTU}
        testid="zdjecie-punktu"
        naDodane={(nowe) =>
          wykonaj({
            photos: [...new Set([...aktualne('photos'), ...nowe])].slice(0, MAKS_ZDJEC_PUNKTU),
          })
        }
        naUsun={(z) => wykonaj({ photos: aktualne('photos').filter((x) => x !== z) })}
      />

      {punkt.przedZakryciem && (
        <section
          aria-label="Odbiór przed zakryciem"
          data-testid="przed-zakryciem"
          className="flex flex-col gap-2 rounded-pole border border-obramowanie p-2"
        >
          <p className="text-sm">Zrób zdjęcie, zanim zostanie zasypane lub zakryte.</p>
          <SzczegolyZdjecia
            nazwa="Zdjęcie przed zakryciem"
            ids={stan?.coveredPhotos ?? []}
            maks={MAKS_ZDJEC_PRZED_ZAKRYCIEM}
            testid="zdjecie-przed-zakryciem"
            naDodane={(nowe) =>
              wykonaj({
                coveredPhotos: [...new Set([...aktualne('coveredPhotos'), ...nowe])].slice(
                  0,
                  MAKS_ZDJEC_PRZED_ZAKRYCIEM,
                ),
              })
            }
            naUsun={(z) =>
              wykonaj({ coveredPhotos: aktualne('coveredPhotos').filter((x) => x !== z) })
            }
          />
          <label className="flex items-center gap-2 text-sm max-sm:min-h-11">
            <input
              type="checkbox"
              checked={stan?.logbook === true}
              className="h-5 w-5"
              onChange={(e) => wykonaj({ logbook: e.target.checked })}
            />
            Wpis w dzienniku budowy dokonany
          </label>
        </section>
      )}

      {funkcjaWlaczona('protokoly') && (
        <Leniwie opis="protokoły punktu">
          {(proba) => {
            const Protokoly = protokolyPunktu(proba);
            return <Protokoly punkt={punkt} listy={listy} dzis={dzis} />;
          }}
        </Leniwie>
      )}
      {/* Świadomie stała `KOSZTORYS_WLACZONY` z `funkcje.ts`, nie `kosztorysWlaczony()` z `kosztorysFlaga`:
          import tej flagi z leniwego kawałka wciągałby ją do startu (budżet, nazwa „koszt…” łamie scena3d.spec.ts:139). */}
      {KOSZTORYS_WLACZONY && funkcjaWlaczona('kosztorys') && (
        <Leniwie opis="ceny punktu">
          {(proba) => {
            const Ceny = cenyPunktu(proba);
            return (
              <Ceny
                cel={{ id: punkt.id, tytul: punkt.tytul, etapId: punkt.etapId, krok: punkt.krok }}
                listy={listy}
                dzis={dzis}
              />
            );
          }}
        </Leniwie>
      )}
      {blad && (
        <p role="alert" className="text-xs text-blad">
          {blad}
        </p>
      )}
    </div>
  );
}

/** Pole tekstowe zapisywane po opuszczeniu (i Enter): jedna operacja na edycję, nie na znak. */
function PoleTekstu({
  id,
  poczatkowa,
  maks,
  lista,
  naZatwierdz,
}: {
  id: string;
  poczatkowa: string;
  maks: number;
  lista: string;
  naZatwierdz: (tekst: string) => void;
}) {
  const [tekst, ustaw] = useState(poczatkowa);
  return (
    <input
      id={id}
      value={tekst}
      maxLength={maks}
      list={lista}
      className={POLE}
      onChange={(e) => ustaw(e.target.value)}
      onBlur={() => tekst !== poczatkowa && naZatwierdz(tekst)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          if (tekst !== poczatkowa) naZatwierdz(tekst);
        }
      }}
    />
  );
}

/** Notatka punktu: zapis po opuszczeniu pola albo przyciskiem „Zapisz notatkę” (telefon: jedno dotknięcie). */
function Notatka({
  id,
  poczatkowa,
  fokus,
  naZapisz,
}: {
  id: string;
  poczatkowa: string;
  fokus: boolean;
  naZapisz: (tekst: string) => void;
}) {
  const [tekst, ustaw] = useState(poczatkowa);
  const zmieniona = tekst !== poczatkowa;
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-xs text-tekst-slaby">
        Notatka
      </label>
      <textarea
        id={id}
        rows={3}
        maxLength={MAKS_NOTATKI}
        value={tekst}
        autoFocus={fokus}
        className={POLE}
        onChange={(e) => ustaw(e.target.value)}
        onBlur={() => zmieniona && naZapisz(tekst)}
      />
      <div>
        <Przycisk className={DOTYK} disabled={!zmieniona} onClick={() => naZapisz(tekst)}>
          Zapisz notatkę
        </Przycisk>
      </div>
    </div>
  );
}
