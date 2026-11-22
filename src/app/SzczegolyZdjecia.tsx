import { useId, useRef, useState, type ChangeEvent } from 'react';
import { Przycisk } from '@/ui/Przycisk';
import { ZDJECIA, zLiczba } from '@/wspolne/liczebniki';
import { Miniatura, Podglad, zdjecia } from './ZdjeciaUi';

const DOTYK = 'max-sm:min-h-11 max-sm:min-w-11';

/**
 * Zdjęcia punktu listy (E21-05b): „Zrób zdjęcie” (aparat) i „Dodaj z pliku” przez magazyn zdjęć
 * (`zdjeciaBudowy.ts` — zmniejszanie, bez metadanych), miniatury z podglądem i zastępnikiem „zdjęcie
 * na innym urządzeniu”. Zdjęcie dodane do magazynu zapisuje się w projekcie jedną operacją
 * (`naDodane`), usunięcie z punktu — `naUsun` (zdjęcie czyści dopiero „Sprzątanie zdjęć”).
 */
export function SzczegolyZdjecia({
  nazwa,
  ids,
  maks,
  testid,
  naDodane,
  naUsun,
}: {
  nazwa: string;
  ids: readonly string[];
  maks: number;
  testid: string;
  naDodane: (nowe: string[]) => void;
  naUsun: (id: string) => void;
}) {
  const idEtykiety = useId();
  const aparat = useRef<HTMLInputElement>(null);
  const plik = useRef<HTMLInputElement>(null);
  const [wysyla, ustawWysyla] = useState(false);
  const [komunikat, ustawKomunikat] = useState<string | null>(null);
  const [podglad, ustawPodglad] = useState<string | null>(null);
  const pelno = ids.length >= maks;

  const dodaj = async (e: ChangeEvent<HTMLInputElement>) => {
    const wybrane = [...(e.target.files ?? [])];
    e.target.value = '';
    if (wybrane.length === 0) return;
    const pliki = wybrane.slice(0, Math.max(0, maks - ids.length));
    const pominiete = wybrane.length - pliki.length;
    const limit =
      pominiete > 0 ? `Najwyżej ${zLiczba(maks, ZDJECIA)} — pominięto ${pominiete}.` : null;
    if (pliki.length === 0) return ustawKomunikat(limit);
    ustawWysyla(true);
    const m = await zdjecia();
    void m.zadajTrwalosc();
    const nowe: string[] = [];
    let blad: string | null = null;
    for (const p of pliki) {
      const w = await m.dodajZdjecie(p);
      if (w.ok) nowe.push(w.wartosc.id);
      else blad = w.blad;
    }
    ustawWysyla(false);
    ustawKomunikat(blad ?? limit);
    if (nowe.length > 0) naDodane(nowe);
  };

  return (
    <div className="flex flex-col gap-1" role="group" aria-labelledby={idEtykiety}>
      <span id={idEtykiety} className="text-xs text-tekst-slaby">
        {nazwa} ({ids.length} z {maks})
      </span>
      <div className="flex flex-wrap items-center gap-2">
        <Przycisk
          className={DOTYK}
          disabled={wysyla || pelno}
          aria-label={`Zrób zdjęcie: ${nazwa}`}
          onClick={() => aparat.current?.click()}
        >
          Zrób zdjęcie
        </Przycisk>
        <Przycisk
          className={DOTYK}
          disabled={wysyla || pelno}
          aria-label={`Dodaj zdjęcie z pliku: ${nazwa}`}
          onClick={() => plik.current?.click()}
        >
          Dodaj zdjęcie z pliku
        </Przycisk>
        <input
          ref={aparat}
          type="file"
          accept="image/*"
          capture="environment"
          hidden
          aria-label={`Zdjęcie z aparatu: ${nazwa}`}
          data-testid={`${testid}-aparat`}
          onChange={(e) => void dodaj(e)}
        />
        <input
          ref={plik}
          type="file"
          accept="image/*"
          multiple
          hidden
          aria-label={`Zdjęcie z pliku: ${nazwa}`}
          data-testid={`${testid}-plik`}
          onChange={(e) => void dodaj(e)}
        />
        {wysyla && (
          <span aria-live="polite" className="text-xs text-tekst-slaby">
            Zapisuję zdjęcie…
          </span>
        )}
      </div>
      {komunikat && (
        <p role="alert" className="text-xs text-blad">
          {komunikat}
        </p>
      )}
      {ids.length > 0 && (
        <ul aria-label={nazwa} className="flex flex-wrap gap-2" data-testid={`${testid}-lista`}>
          {ids.map((z) => (
            <li key={z} className="flex items-center gap-1">
              <Miniatura id={z} naPodglad={ustawPodglad} />
              <Przycisk
                className={DOTYK}
                aria-label={`Usuń zdjęcie z punktu (${nazwa})`}
                onClick={() => naUsun(z)}
              >
                ×
              </Przycisk>
            </li>
          ))}
        </ul>
      )}
      {podglad && <Podglad id={podglad} naZamknij={() => ustawPodglad(null)} />}
    </div>
  );
}
