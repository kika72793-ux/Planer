import { lazy, Suspense, useId, useRef, useState, type ChangeEvent } from 'react';
import { NAZWA_TYPU, rzutObiektu, maPolozenie } from '@/projekt/obiekty';
import { obwiednia } from '@/geometria/wielokat';
import {
  budynkiDoWyboru,
  scianaDoZdjecia,
  skalaDlaSzerokosci,
  skalaPoKalibracji,
  type Podklad,
  type ZdjecieDomu,
} from '@/ui/podklad';
import { PoleDlugosci } from '@/ui/PoleDlugosci';
import { PoleKata } from '@/ui/PoleKata';
import { formatujM } from '@/wspolne/jednostki';
import { useProjekt } from './kontekst';
import { wczytajObraz } from './podklady';
import type { StanUsePodklady } from './usePodklady';
import { Przycisk } from '@/ui/Przycisk';
import { geoportalWlaczony } from './geoportalFlaga';
import { PrzyciskPomocy } from './PrzyciskPomocy';

const PanelGeoportalu = lazy(() => import('./PanelGeoportalu'));

const SZEROKOSC_DOMYSLNA = 10_000;

let licznik = 0;
const noweId = (przedrostek: string) => `${przedrostek}-${Date.now().toString(36)}-${licznik++}`;

/**
 * Panel podkładów (E8-02): rzut wnętrza (pod rzutem 2D i na podłodze w 3D) oraz zdjęcie domu
 * z zewnątrz (tablica przy ścianie w 3D). Obrazy są lokalne — nie trafiają do pliku projektu.
 */
export default function PanelPodkladu({ stan }: { stan: StanUsePodklady }) {
  const { podklady, zmien, kalibracja, ustawKalibracje } = stan;
  const granica = useProjekt((s) => s.historia.projekt.site.boundary);
  const obiekty = useProjekt((s) => s.historia.projekt.objects);
  const idRzutu = useId();
  const idZdjecia = useId();
  const wejscieRzutu = useRef<HTMLInputElement>(null);
  const wejscieZdjecia = useRef<HTMLInputElement>(null);
  const idPrzezr = useId();
  const [blad, ustawBlad] = useState<string | null>(null);
  const [budynekId, ustawBudynek] = useState('');
  const [bok, ustawBok] = useState(0);
  const rzut = podklady.rzut;
  const zdjecie = podklady.zdjecie;
  const budynki = budynkiDoWyboru(obiekty);
  const wybrany = budynki.find((b) => b.id === budynekId) ?? budynki[0];
  const liczbaBokow = wybrany && maPolozenie(wybrany) ? rzutObiektu(wybrany).length : 0;

  const ob = obwiednia(granica);
  const srodek: [number, number] = [
    Math.round((ob.min[0] + ob.max[0]) / 2),
    Math.round((ob.min[1] + ob.max[1]) / 2),
  ];

  const zmienRzut = (f: (p: Podklad) => Podklad) =>
    zmien((s) => (s.rzut ? { ...s, rzut: f(s.rzut) } : s));
  const zmienZdjecie = (f: (z: ZdjecieDomu) => ZdjecieDomu) =>
    zmien((s) => (s.zdjecie ? { ...s, zdjecie: f(s.zdjecie) } : s));

  const wybierzRzut = async (e: ChangeEvent<HTMLInputElement>) => {
    const plik = e.target.files?.[0];
    e.target.value = '';
    if (!plik) return;
    const o = await wczytajObraz(plik);
    if (!o) {
      ustawBlad('Nie udało się wczytać obrazu. Wybierz plik JPG lub PNG.');
      return;
    }
    ustawBlad(null);
    ustawKalibracje(null);
    zmien((s) => ({
      ...s,
      rzut: {
        id: noweId('rzut'),
        ...o,
        pos: srodek,
        rot: 0,
        skala: skalaDlaSzerokosci(o.szerokoscPx, SZEROKOSC_DOMYSLNA),
        przezroczystosc: 0.6,
        widoczny: true,
      },
    }));
  };

  const wybierzZdjecie = async (e: ChangeEvent<HTMLInputElement>) => {
    const plik = e.target.files?.[0];
    e.target.value = '';
    if (!plik) return;
    const o = await wczytajObraz(plik);
    if (!o) {
      ustawBlad('Nie udało się wczytać obrazu. Wybierz plik JPG lub PNG.');
      return;
    }
    ustawBlad(null);
    const sciana = wybrany ? scianaDoZdjecia(wybrany, 0) : null;
    zmien((s) => ({
      ...s,
      zdjecie: {
        id: noweId('zdjecie'),
        ...o,
        pos: sciana?.pos ?? srodek,
        kierunek: sciana?.kierunek ?? 27_000,
        szerokosc: SZEROKOSC_DOMYSLNA,
        widoczny: true,
      },
    }));
    if (wybrany) ustawBok(0);
  };

  const przyZscianie = () => {
    if (!wybrany) return;
    const sciana = scianaDoZdjecia(wybrany, bok);
    if (sciana) zmienZdjecie((z) => ({ ...z, ...sciana }));
  };

  const zastosujKalibracje = (mm: number): string | null => {
    if (!rzut || !kalibracja || kalibracja.length < 2) return 'Zaznacz dwa punkty na rzucie';
    const [a, b] = kalibracja as [[number, number], [number, number]];
    const skala = skalaPoKalibracji(rzut.skala, a, b, mm);
    if (skala === null) return 'Punkty nie mogą się pokrywać, a odległość musi być dodatnia';
    zmienRzut((p) => ({ ...p, skala }));
    ustawKalibracje(null);
    return null;
  };

  return (
    <>
      <section aria-label="Podkład (rzut wnętrza)" className="karta p-4">
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <h2 className="mr-auto font-semibold">Podkład (rzut wnętrza)</h2>
          <PrzyciskPomocy panel="podklad-i-geoportal" tytul="Podkład i zdjęcie z geoportalu" />
        </div>
        <p className="mb-2 text-xs text-tekst-slaby">
          Obrazy są tylko w tej przeglądarce — nie trafiają do pliku projektu.
        </p>
        {blad && (
          <p role="alert" className="mb-2 text-sm text-blad">
            {blad}
          </p>
        )}

        <div className="flex flex-col gap-2">
          <span id={idRzutu} className="text-sm">
            Wczytaj obraz (JPG, PNG)
          </span>
          <Przycisk
            className="self-start max-sm:min-h-11"
            aria-describedby={idRzutu}
            onClick={() => wejscieRzutu.current?.click()}
          >
            Wybierz zdjęcie…
          </Przycisk>
          <input
            ref={wejscieRzutu}
            type="file"
            accept="image/png,image/jpeg"
            hidden
            tabIndex={-1}
            aria-label="Wczytaj obraz (JPG, PNG)"
            data-testid="wybor-podkladu"
            onChange={(e) => void wybierzRzut(e)}
          />
        </div>

        {rzut && (
          <div className="mt-3 flex flex-col gap-2" data-testid="panel-podkladu">
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={rzut.widoczny}
                onChange={(e) => zmienRzut((p) => ({ ...p, widoczny: e.target.checked }))}
              />
              Widoczny
            </label>
            <div className="flex items-center gap-2 text-sm">
              <label htmlFor={idPrzezr}>Przezroczystość</label>
              <input
                id={idPrzezr}
                type="range"
                min={0}
                max={100}
                value={Math.round(rzut.przezroczystosc * 100)}
                onChange={(e) =>
                  zmienRzut((p) => ({ ...p, przezroczystosc: Number(e.target.value) / 100 }))
                }
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <PoleDlugosci
                etykieta="Podkład — położenie X"
                wartosc={rzut.pos[0]}
                naZatwierdz={(mm) => {
                  zmienRzut((p) => ({ ...p, pos: [mm, p.pos[1]] }));
                  return null;
                }}
              />
              <PoleDlugosci
                etykieta="Podkład — położenie Y"
                wartosc={rzut.pos[1]}
                naZatwierdz={(mm) => {
                  zmienRzut((p) => ({ ...p, pos: [p.pos[0], mm] }));
                  return null;
                }}
              />
            </div>
            <PoleKata
              etykieta="Podkład — obrót"
              wartosc={rzut.rot}
              naZatwierdz={(k) => {
                zmienRzut((p) => ({ ...p, rot: k }));
                return null;
              }}
            />
            <p className="text-sm" data-testid="skala-podkladu" data-skala={rzut.skala}>
              Skala: 1 piksel = {rzut.skala.toFixed(2).replace('.', ',')} mm (obraz{' '}
              {formatujM(Math.round(rzut.szerokoscPx * rzut.skala))} szerokości)
            </p>
            {kalibracja === null ? (
              <Przycisk onClick={() => ustawKalibracje([])}>Kalibruj skalę</Przycisk>
            ) : (
              <div
                className="flex flex-col gap-2 rounded-pole bg-ostrzezenie-tlo p-2 text-sm"
                role="group"
                aria-label="Kalibracja skali"
              >
                <p role="status">
                  {kalibracja.length < 2
                    ? `Kliknij na rzucie punkt ${kalibracja.length + 1} z 2 (na obrazie, np. końce znanej ściany).`
                    : 'Wpisz rzeczywistą odległość między punktami.'}
                </p>
                {kalibracja.length === 2 && (
                  <PoleDlugosci
                    etykieta="Rzeczywista odległość"
                    wartosc={0}
                    naZatwierdz={zastosujKalibracje}
                  />
                )}
                <Przycisk onClick={() => ustawKalibracje(null)}>Anuluj kalibrację</Przycisk>
              </div>
            )}
            <Przycisk
              onClick={() => {
                ustawKalibracje(null);
                zmien((s) => ({ ...s, rzut: null }));
              }}
            >
              Usuń podkład
            </Przycisk>
          </div>
        )}

        <h3 className="mt-5 mb-2 font-semibold">Zdjęcie domu (widok 3D)</h3>
        <div className="flex flex-col gap-2">
          <span id={idZdjecia} className="text-sm">
            Wczytaj zdjęcie elewacji (JPG, PNG)
          </span>
          <Przycisk
            className="self-start max-sm:min-h-11"
            aria-describedby={idZdjecia}
            onClick={() => wejscieZdjecia.current?.click()}
          >
            Wybierz zdjęcie…
          </Przycisk>
          <input
            ref={wejscieZdjecia}
            type="file"
            accept="image/png,image/jpeg"
            hidden
            tabIndex={-1}
            aria-label="Wczytaj zdjęcie elewacji (JPG, PNG)"
            data-testid="wybor-zdjecia"
            onChange={(e) => void wybierzZdjecie(e)}
          />
        </div>
        {zdjecie && (
          <div className="mt-3 flex flex-col gap-2" data-testid="panel-zdjecia">
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={zdjecie.widoczny}
                onChange={(e) => zmienZdjecie((z) => ({ ...z, widoczny: e.target.checked }))}
              />
              Widoczne w 3D
            </label>
            {budynki.length > 0 && (
              <div className="flex flex-col gap-2">
                <label className="flex flex-col gap-1 text-sm">
                  Budynek
                  <select
                    className="rounded-pole border border-obramowanie-mocne bg-powierzchnia px-2 py-1"
                    value={wybrany?.id ?? ''}
                    onChange={(e) => {
                      ustawBudynek(e.target.value);
                      ustawBok(0);
                    }}
                  >
                    {budynki.map((b) => (
                      <option key={b.id} value={b.id}>
                        {`${NAZWA_TYPU[b.type]} (${b.id})`}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex flex-col gap-1 text-sm">
                  Ściana
                  <select
                    className="rounded-pole border border-obramowanie-mocne bg-powierzchnia px-2 py-1"
                    value={bok}
                    onChange={(e) => ustawBok(Number(e.target.value))}
                  >
                    {Array.from({ length: liczbaBokow }, (_, i) => (
                      <option key={i} value={i}>{`Ściana ${i + 1}`}</option>
                    ))}
                  </select>
                </label>
                <Przycisk onClick={przyZscianie}>Ustaw przy ścianie</Przycisk>
              </div>
            )}
            <div className="grid grid-cols-2 gap-2">
              <PoleDlugosci
                etykieta="Zdjęcie — położenie X"
                wartosc={zdjecie.pos[0]}
                naZatwierdz={(mm) => {
                  zmienZdjecie((z) => ({ ...z, pos: [mm, z.pos[1]] }));
                  return null;
                }}
              />
              <PoleDlugosci
                etykieta="Zdjęcie — położenie Y"
                wartosc={zdjecie.pos[1]}
                naZatwierdz={(mm) => {
                  zmienZdjecie((z) => ({ ...z, pos: [z.pos[0], mm] }));
                  return null;
                }}
              />
            </div>
            <PoleKata
              etykieta="Zdjęcie — kierunek (na zewnątrz)"
              wartosc={zdjecie.kierunek}
              naZatwierdz={(k) => {
                zmienZdjecie((z) => ({ ...z, kierunek: k }));
                return null;
              }}
            />
            <PoleDlugosci
              etykieta="Zdjęcie — szerokość"
              wartosc={zdjecie.szerokosc}
              naZatwierdz={(mm) => {
                if (mm <= 0) return 'Szerokość musi być dodatnia';
                zmienZdjecie((z) => ({ ...z, szerokosc: mm }));
                return null;
              }}
            />
            <Przycisk onClick={() => zmien((s) => ({ ...s, zdjecie: null }))}>
              Usuń zdjęcie
            </Przycisk>
          </div>
        )}
      </section>
      {geoportalWlaczony() && (
        <Suspense fallback={null}>
          <PanelGeoportalu geoportal={stan.geo} ustaw={stan.ustawGeo} />
        </Suspense>
      )}
    </>
  );
}
