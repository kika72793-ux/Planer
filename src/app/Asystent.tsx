import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { operacjaAkcji } from '@/asystent/akcje';
import { przygotujPropozycje } from '@/asystent/propozycja';
import { mapaKrokow, type Scenariusz } from '@/asystent/scenariusz';
import { krokStartowy, nastepnyKrok } from '@/asystent/silnik';
import type { Operacja } from '@/projekt/schemat';
import type { Zestaw } from '@/reguly/schemat';
import { Przycisk } from '@/ui/Przycisk';
import { utworzMigawke } from '@/zapis/autozapis';
import { katalogGotowcow } from './daneGotowcow';
import { kreatorDomu } from './daneKreatora';
import { scenariuszAsystenta } from './daneAsystenta';
import {
  stanPoczatkowy,
  postep,
  tekstPostepu,
  wDalej,
  wstecz,
  type StanAsystenta,
} from './asystentUi';
import {
  KrokDroga,
  KrokDzialka,
  KrokKreator,
  KrokUklad,
  KrokWybor,
  type WynikZastosowania,
} from './AsystentKroki';
import { opisBledu } from './bledy';
import type { GotowiecRzutu } from './gotoweUkladyUi';
import type { WynikImportu } from './importDzialki';
import type { Dane } from './Kreator';
import { useMagazyn, useProjekt } from './kontekst';
import type { Komunikat } from './plikProjektu';
import { Pojecie } from './PojecieLeniwe';
import { UstawienieGotowca } from './UstawienieGotowca';

/**
 * Asystent „krok po kroku” (E12-01d, ADR-046): panel niemodalny na górze kolumny paneli. Scenariusz to dane
 * (`dane/scenariusze/asystent.json`), operacje buduje kod (`src/asystent`). Jeden krok = jedna operacja
 * przez `przygotujPropozycje` = jedno „Cofnij”; przed każdą zmianą migawka „przed-asystentem”. „Wstecz”
 * zmienia tylko pytanie. Stan rozmowy jest stanem widoku — nie trafia do projektu ani do pliku.
 */

const DOTYK = 'max-sm:min-h-11';

export interface WlasciwosciAsystenta {
  zestaw: Zestaw | null;
  dzien: string;
  naPodglad: (g: GotowiecRzutu | null) => void;
  naKomunikat: (k: Komunikat) => void;
  /** Zamknięcie panelu (wołający oddaje fokus przyciskowi wejścia). */
  naZamknij: () => void;
  /** „Gotowe układy” — gdy żaden układ z propozycji nie pasuje albo użytkownik chce pełną listę. */
  naGotowe: () => void;
}

type Zaladowane = Dane & { scenariusz: Scenariusz };

/** Etykiety pojęć ze słownika (osobny kawałek danych, doczytywany przy kroku z pojęciami). */
function useEtykietyPojec(ids: readonly string[] | undefined): ReadonlyMap<string, string> {
  const [mapa, ustawMape] = useState<ReadonlyMap<string, string>>(new Map());
  const klucz = ids?.join(',') ?? '';
  useEffect(() => {
    if (klucz === '') return;
    let zywy = true;
    void import('@dane/poradniki/slownik.json').then(
      (m) => {
        const hasla = (m.default as { hasla: { id: string; termin: string }[] }).hasla;
        if (zywy) ustawMape(new Map(hasla.map((h) => [h.id, h.termin] as const)));
      },
      () => undefined, // bez słownika pojęcia po prostu nie są pokazane
    );
    return () => {
      zywy = false;
    };
  }, [klucz]);
  return mapa;
}

export default function Asystent(props: WlasciwosciAsystenta) {
  const magazyn = useMagazyn();
  const projekt = useProjekt((s) => s.historia.projekt);
  const [dane, ustawDane] = useState<Zaladowane | string[] | null>(null);
  const [proba, ustawProbe] = useState(0);
  const [stan, ustawStan] = useState<StanAsystenta | null>(null);
  const [blad, ustawBlad] = useState<string | null>(null);
  const naglowek = useRef<HTMLHeadingElement>(null);
  const idTytulu = useId();

  useEffect(() => {
    let zywy = true;
    Promise.all([scenariuszAsystenta(), kreatorDomu(), katalogGotowcow()]).then(
      ([sc, kreator, katalog]) => {
        if (!zywy) return;
        if (!sc.ok) return ustawDane(sc.blad);
        const start =
          krokStartowy(sc.wartosc, magazyn.getState().historia.projekt) ?? sc.wartosc.start;
        ustawStan(stanPoczatkowy(start));
        ustawDane({ scenariusz: sc.wartosc, kreator, katalog });
      },
      () => zywy && ustawDane(['Nie udało się wczytać asystenta (brak sieci?).']),
    );
    return () => {
      zywy = false;
    };
  }, [proba, magazyn]);

  const gotowe = dane !== null && !Array.isArray(dane);
  const krok = gotowe && stan ? mapaKrokow(dane.scenariusz).get(stan.krokId) : undefined;
  const klucz = stan ? `${stan.krokId}/${String(stan.kreator.krok)}` : '';
  const etykiety = useEtykietyPojec(krok?.pojecia);

  // Fokus na nagłówku pytania po każdym przejściu (i po doczytaniu danych).
  useEffect(() => {
    if (klucz !== '') naglowek.current?.focus();
  }, [klucz]);

  /** Wykonuje propozycję: migawka → ta sama propozycja na bieżącym projekcie → jedna operacja. */
  const zastosuj = useCallback(
    async (wejscie: unknown): Promise<WynikZastosowania> => {
      const przed = magazyn.getState().historia.projekt;
      const propozycja = przygotujPropozycje(przed, wejscie);
      if (!propozycja.ok) return { ok: false, komunikat: propozycja.blad };
      const kopia = await utworzMigawke(przed, 'przed-asystentem');
      if (
        !kopia.ok &&
        !window.confirm(
          `Nie udało się zachować kopii obecnego projektu (${kopia.blad}).\n\n` +
            'Zmianę można cofnąć (Cofnij), ale kopii w historii wersji nie będzie. Kontynuować?',
        )
      ) {
        return { ok: false, komunikat: '' };
      }
      if (magazyn.getState().historia.projekt !== przed) {
        return {
          ok: false,
          komunikat:
            'Projekt zmienił się w trakcie zapisu kopii. Nic nie zmieniono — spróbuj ponownie.',
        };
      }
      const w = magazyn.getState().sprobuj(propozycja.wartosc.operacja);
      return w.ok ? { ok: true } : { ok: false, komunikat: opisBledu(w.blad) };
    },
    [magazyn],
  );

  /** Import działki z ULDK jako krok asystenta: akcja `dzialka-z-ewidencji` + `zastosuj`. */
  const importer = useCallback(
    async (operacja: Operacja): Promise<WynikImportu> => {
      const op = operacjaAkcji('dzialka-z-ewidencji', magazyn.getState().historia.projekt, {
        dzialka: operacja,
      });
      if (!op.ok) return { rodzaj: 'blad', komunikat: op.blad };
      const w = await zastosuj(op.wartosc);
      if (w.ok) return { rodzaj: 'zaimportowano' };
      return w.komunikat === ''
        ? { rodzaj: 'anulowano' }
        : { rodzaj: 'blad', komunikat: w.komunikat };
    },
    [magazyn, zastosuj],
  );

  if (dane === null) {
    return (
      <section aria-label="Asystent" className="karta p-4 text-sm">
        <p aria-live="polite">Wczytywanie asystenta…</p>
      </section>
    );
  }
  if (Array.isArray(dane)) {
    return (
      <section aria-label="Asystent" className="karta p-4 text-sm">
        <div role="alert" className="flex flex-col gap-2 text-blad">
          {dane.map((b) => (
            <p key={b}>{b}</p>
          ))}
          <div className="flex gap-2">
            <Przycisk
              className={DOTYK}
              onClick={() => {
                ustawDane(null);
                ustawProbe((p) => p + 1);
              }}
            >
              Spróbuj ponownie
            </Przycisk>
            <Przycisk className={DOTYK} onClick={props.naZamknij}>
              Zamknij
            </Przycisk>
          </div>
        </div>
      </section>
    );
  }
  if (!stan || !krok) return null;

  const opcjeGrafu = { pytaniaKreatora: dane.kreator.pytania.length };
  const wKreatorze = krok.rodzaj === 'kreator-domu';
  const pytanieKreatora = wKreatorze ? dane.kreator.pytania[stan.kreator.krok] : undefined;
  const p = postep(dane.scenariusz, stan, opcjeGrafu, wKreatorze);
  const naglowekTekst = pytanieKreatora?.tresc ?? krok.tresc;

  const idzDalej = (opcjaId?: string) => {
    const n = nastepnyKrok(dane.scenariusz, krok.id, opcjaId, magazyn.getState().historia.projekt);
    if (n === null) {
      ustawBlad('Nie ma następnego kroku.');
      return;
    }
    ustawBlad(null);
    ustawStan((s) => (s ? wDalej(s, n) : s));
  };
  const wroc = () => {
    const nowy = wstecz(stan, dane.kreator.pytania.length);
    if (nowy) {
      ustawBlad(null);
      ustawStan(nowy);
    }
  };
  const uklad = dane.katalog.uklady.find((u) => u.id === stan.uklad);

  let tresc;
  switch (krok.rodzaj) {
    case 'dzialka':
      tresc = (
        <KrokDzialka
          projekt={projekt}
          zastosuj={zastosuj}
          importer={importer}
          naDalej={() => idzDalej()}
        />
      );
      break;
    case 'droga':
      tresc = <KrokDroga projekt={projekt} zastosuj={zastosuj} naDalej={() => idzDalej()} />;
      break;
    case 'wybor':
      tresc = (
        <KrokWybor
          krok={krok}
          projekt={projekt}
          wybrana={stan.wybory[krok.id]}
          naWybor={(o) => ustawStan({ ...stan, wybory: { ...stan.wybory, [krok.id]: o } })}
          zastosuj={zastosuj}
          naDalej={idzDalej}
        />
      );
      break;
    case 'kreator-domu':
      tresc = (
        <KrokKreator
          dane={dane}
          stan={stan.kreator}
          naStan={(k) => ustawStan({ ...stan, kreator: k })}
          naWstecz={wroc}
          naDalej={() => idzDalej()}
          przyciskiWstecz={stan.sciezka.length > 1 || stan.kreator.krok > 0}
        />
      );
      break;
    case 'uklad':
      tresc = (
        <KrokUklad
          dane={dane}
          stan={stan.kreator}
          projekt={projekt}
          naWybor={(o) => {
            ustawStan({ ...stan, uklad: o.id });
            idzDalej();
          }}
          naGotowe={props.naGotowe}
        />
      );
      break;
    case 'ustawienie':
      tresc = uklad ? (
        <UstawienieGotowca
          opis={uklad}
          zestaw={props.zestaw}
          dzien={props.dzien}
          naPodglad={props.naPodglad}
          naKomunikat={props.naKomunikat}
          naZamknij={props.naZamknij}
          naWstecz={wroc}
          etykietaWstecz="Wstecz"
          poWstawieniu={() => idzDalej()}
        />
      ) : (
        <p role="alert" className="text-sm text-blad">
          Nie wybrano układu. Wróć do poprzedniego kroku.
        </p>
      );
      break;
    case 'koniec':
      tresc = (
        <div className="flex flex-col gap-2 text-sm">
          <p data-testid="asystent-koniec">Gotowe.</p>
          <div>
            <Przycisk wariant="podstawowy" className={DOTYK} onClick={props.naZamknij}>
              Zamknij asystenta
            </Przycisk>
          </div>
        </div>
      );
      break;
  }

  const wLasnymWidoku = krok.rodzaj === 'ustawienie' && uklad !== undefined;
  const pokazWstecz = stan.sciezka.length > 1 && !wKreatorze && !wLasnymWidoku;
  const pojecia = (krok.pojecia ?? []).flatMap((id) => {
    const etykieta = etykiety.get(id);
    return etykieta ? [{ id, etykieta }] : [];
  });

  return (
    <section
      aria-labelledby={idTytulu}
      data-testid="asystent"
      className="karta flex flex-col gap-3 p-4"
    >
      <div className="flex items-start justify-between gap-2">
        <p className="text-xs font-medium text-tekst-slaby">Asystent — krok po kroku</p>
        {!wLasnymWidoku && (
          <Przycisk className={DOTYK} onClick={props.naZamknij}>
            Zamknij
          </Przycisk>
        )}
      </div>
      {p && (
        <div className="flex flex-col gap-1">
          <p aria-live="polite" data-testid="asystent-postep" className="text-xs text-tekst-slaby">
            {tekstPostepu(p)}
          </p>
          <div
            role="progressbar"
            aria-label="Postęp asystenta"
            aria-valuemin={0}
            aria-valuemax={p.numer + p.zostalo}
            aria-valuenow={p.numer}
            aria-valuetext={tekstPostepu(p)}
            className="h-2 w-full overflow-hidden rounded-pole bg-powierzchnia-2"
          >
            <div
              className="h-full bg-akcent"
              style={{ width: `${(p.numer / (p.numer + p.zostalo)) * 100}%` }}
            />
          </div>
        </div>
      )}
      <h2
        id={idTytulu}
        ref={naglowek}
        tabIndex={-1}
        data-testid="asystent-naglowek"
        className="text-base font-semibold outline-none"
      >
        {naglowekTekst}
      </h2>
      {krok.pomoc && !pytanieKreatora && <p className="text-sm text-tekst-slaby">{krok.pomoc}</p>}
      {pojecia.length > 0 && (
        <p className="text-xs text-tekst-slaby" data-testid="asystent-pojecia">
          Pojęcia:{' '}
          {pojecia.map((x, i) => (
            <span key={x.id}>
              {i > 0 && ', '}
              <Pojecie id={x.id}>{x.etykieta}</Pojecie>
            </span>
          ))}
        </p>
      )}
      {blad && (
        <p role="alert" className="text-sm text-blad">
          {blad}
        </p>
      )}
      {tresc}
      {pokazWstecz && (
        <div>
          <Przycisk className={DOTYK} onClick={wroc}>
            Wstecz
          </Przycisk>
        </div>
      )}
      <p className="text-xs text-tekst-slaby">
        Odpowiedzi służą tylko do prowadzenia — nie są zapisywane w projekcie. Zmiany projektu
        zawsze pokazujemy przed wykonaniem.
      </p>
    </section>
  );
}
