import { useId, useRef, useState } from 'react';
import { pobierzPlik } from '@/ui/Udostepnij';
import { Przycisk } from '@/ui/Przycisk';
import { useOknoModalne } from '@/ui/useOknoModalne';
import { serializuj } from '@/zapis/plikLekki';
import { nazwaPlikuProjektu } from './infoProjektu';
import { useMagazyn } from './kontekst';
import {
  ogloszUsunieteDane,
  poprosInneKartyOUsuniecie,
  zatrzymajAutozapisTejKarty,
} from './kartyPlanera';
import { usunWszystkieDane, type WynikUsuniecia } from './usunDane';

/** Słowo potwierdzające (porównanie bez rozróżniania wielkości liter i polskich znaków). */
export const SLOWO_POTWIERDZENIA = 'USUŃ';
const bezOgonkow = (t: string) =>
  t.trim().toLocaleUpperCase('pl').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/Ł/g, 'L');
export const czySlowoPoprawne = (t: string): boolean =>
  bezOgonkow(t) === bezOgonkow(SLOWO_POTWIERDZENIA);

/** Co zniknie (jedna lista dla okna i testów). */
export const CO_ZNIKNIE: readonly string[] = [
  'projekt zapisany automatycznie i wszystkie migawki (historia wersji)',
  'zdjęcia budowy i podkłady',
  'pamięć map geoportalu',
  'preferencje (motyw, widok, jakość 3D, zamknięte karty) i kopie awaryjne',
  'pamięć pracy bez sieci (zainstalowana wersja aplikacji zostanie pobrana ponownie)',
];

/** Czas na zatrzymanie autozapisu i przeładowanie innych kart przed usuwaniem. */
const CZEKANIE_NA_KARTY_MS = 400;

/**
 * Okno „Usuń wszystkie dane z tej przeglądarki” (E23-10a): ostrzeżenie, propozycja „Najpierw pobierz
 * kopię projektu”, potwierdzenie wpisaniem słowa „USUŃ”, usunięcie i przeładowanie. Po usunięciu
 * okno zostaje do przeładowania (aplikacja w pamięci nie może zapisać projektu z powrotem).
 */
export default function UsunDane({ naZamknij }: { naZamknij: () => void }) {
  const magazyn = useMagazyn();
  const idTytulu = useId();
  const okno = useRef<HTMLDivElement>(null);
  const anuluj = useRef<HTMLButtonElement>(null);
  const [slowo, ustawSlowo] = useState('');
  const [etap, ustawEtap] = useState<'pytanie' | 'trwa' | 'gotowe'>('pytanie');
  const [wynik, ustawWynik] = useState<WynikUsuniecia | null>(null);
  const [pobrano, ustawPobrano] = useState(false);
  const { naKlawisz } = useOknoModalne({
    okno,
    naZamknij: etap === 'pytanie' ? naZamknij : () => {},
    fokusStartowy: anuluj,
    zwrocFokus: true,
    zatrzymajKlawisze: true,
  });

  const pobierz = () => {
    const projekt = magazyn.getState().historia.projekt;
    pobierzPlik(
      new File([serializuj(projekt)], nazwaPlikuProjektu(projekt), { type: 'application/json' }),
    );
    ustawPobrano(true);
  };
  const usun = async () => {
    ustawEtap('trwa');
    // Najpierw koniec zapisów: ta karta (migawka okresowa, zapis awaryjny przy zamknięciu) i inne karty.
    zatrzymajAutozapisTejKarty();
    if (poprosInneKartyOUsuniecie())
      await new Promise((ok) => setTimeout(ok, CZEKANIE_NA_KARTY_MS));
    ustawWynik(await usunWszystkieDane());
    ogloszUsunieteDane();
    ustawEtap('gotowe');
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/40 p-3">
      <div
        ref={okno}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={idTytulu}
        data-testid="usun-dane"
        className="max-h-full w-full max-w-md overflow-y-auto rounded-karta bg-powierzchnia p-4 shadow-wyskakujace"
        onKeyDown={naKlawisz}
      >
        <h2 id={idTytulu} className="font-semibold">
          {etap === 'gotowe' ? 'Dane usunięte' : 'Usunąć wszystkie dane z tej przeglądarki?'}
        </h2>
        {etap === 'gotowe' ? (
          <>
            <p className="mt-1 text-sm" role="status" data-testid="usun-dane-wynik">
              {wynik && wynik.bledy.length > 0
                ? `Usunięto część danych. Nie udało się: ${wynik.bledy.join('; ')}.`
                : wynik && wynik.oczekujace.length > 0
                  ? 'Dane zostały opróżnione, a usunięcie dokończy się po zamknięciu kart z Planerem.'
                  : 'Wszystkie dane aplikacji zostały usunięte z tej przeglądarki.'}{' '}
              Wczytaj aplikację ponownie, żeby zacząć od przykładu.
            </p>
            <div className="mt-4 flex justify-end">
              <Przycisk
                wariant="podstawowy"
                data-testid="usun-dane-przeladuj"
                onClick={() => location.reload()}
              >
                Wczytaj ponownie
              </Przycisk>
            </div>
          </>
        ) : (
          <>
            <p className="mt-1 text-sm text-tekst-slaby">
              Tego nie da się cofnąć. Zniknie z tej przeglądarki:
            </p>
            <ul className="mt-2 list-disc pl-5 text-sm">
              {CO_ZNIKNIE.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
            <p className="mt-2 text-sm text-tekst-slaby">
              Plików zapisanych na dysku to nie dotyczy. Najpierw możesz pobrać kopię projektu.
            </p>
            <p className="mt-2 text-sm">
              Zamknij inne karty z Planerem. Te, które zostaną otwarte, przeładują się same.
            </p>
            <Przycisk className="mt-2" onClick={pobierz} disabled={etap === 'trwa'}>
              Najpierw pobierz kopię projektu
            </Przycisk>
            {pobrano && (
              <p className="mt-1 text-sm" aria-live="polite">
                Kopia projektu pobrana.
              </p>
            )}
            <label className="mt-3 block text-sm">
              Aby potwierdzić, wpisz słowo {SLOWO_POTWIERDZENIA}
              <input
                type="text"
                value={slowo}
                onChange={(e) => ustawSlowo(e.target.value)}
                disabled={etap === 'trwa'}
                autoComplete="off"
                autoCapitalize="characters"
                data-testid="usun-dane-slowo"
                className="mt-1 block min-h-11 w-full rounded-pole border border-obramowanie-mocne bg-powierzchnia px-2"
              />
            </label>
            <div className="mt-4 flex flex-wrap justify-end gap-2">
              <Przycisk ref={anuluj} onClick={naZamknij} disabled={etap === 'trwa'}>
                Anuluj
              </Przycisk>
              <Przycisk
                wariant="niebezpieczny"
                disabled={!czySlowoPoprawne(slowo) || etap === 'trwa'}
                onClick={() => void usun()}
              >
                {etap === 'trwa' ? 'Usuwanie…' : 'Usuń wszystkie dane'}
              </Przycisk>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
