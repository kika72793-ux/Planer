import { useEffect, useState } from 'react';
import { pomocPanelu, type Panel, type PomocPaneli } from '@/asystent/pomoc';
import { Przycisk } from '@/ui/Przycisk';
import { pomocPaneli } from './danePomocy';
import { fabryka, Leniwie } from './Leniwe';
import { Pojecie } from './PojecieLeniwe';
import { poradnikiWlaczone } from './poradnikiFlaga';
import { useEtykietyPojec } from './useEtykietyPojec';

const coDalej = fabryka(
  'CoDalej',
  () => import('./CoDalej'),
  (m) => m.default,
);
const okno = fabryka(
  'PoradnikiOkno',
  () => import('./PoradnikiOkno'),
  (m) => m.PoradnikiOkno,
);

const DOTYK = 'max-sm:min-h-11';

/**
 * Treść pomocy panelu (E12-03c, ADR-046): tytuł, „co tu zrobisz”, kroki, pojęcia, „Więcej w poradniku”
 * i „Co dalej?”. Dane z `pomoc-paneli.json` (leniwie); nie zmienia projektu. Region i przycisk
 * otwierający to `PrzyciskPomocy`.
 */
export default function PomocPanelu({ panel }: { panel: string }) {
  const [pomoc, ustawPomoc] = useState<PomocPaneli | 'brak' | null>(null);
  const [poradnik, ustawPoradnik] = useState(false);
  useEffect(() => {
    let zywy = true;
    void pomocPaneli().then(
      (w) => {
        if (!zywy) return;
        const wpis = w.ok ? pomocPanelu(w.wartosc, panel as Panel) : null;
        ustawPomoc(wpis ?? 'brak');
      },
      () => zywy && ustawPomoc('brak'),
    );
    return () => {
      zywy = false;
    };
  }, [panel]);
  const etykiety = useEtykietyPojec(pomoc !== null && pomoc !== 'brak' ? pomoc.pojecia : undefined);

  if (pomoc === null) return <p aria-live="polite">Ładowanie pomocy…</p>;
  if (pomoc === 'brak') return <p role="alert">Nie udało się wczytać pomocy tego panelu.</p>;
  const pojecia = (pomoc.pojecia ?? []).flatMap((id) => {
    const e = etykiety.get(id);
    return e ? [{ id, etykieta: e }] : [];
  });
  return (
    <div className="flex flex-col gap-1.5" data-testid="pomoc-panelu">
      <h3 className="text-sm font-semibold" data-testid="pomoc-tytul">
        {pomoc.tytul}
      </h3>
      <p data-testid="pomoc-krotko">{pomoc.krotko}</p>
      {pomoc.jak && pomoc.jak.length > 0 && (
        <>
          <p className="font-medium">Co tu zrobisz</p>
          <ol className="list-decimal pl-5">
            {pomoc.jak.map((k) => (
              <li key={k}>{k}</li>
            ))}
          </ol>
        </>
      )}
      {pojecia.length > 0 && (
        <p>
          Pojęcia:{' '}
          {pojecia.map((x, i) => (
            <span key={x.id}>
              {i > 0 && ', '}
              <Pojecie id={x.id}>{x.etykieta}</Pojecie>
            </span>
          ))}
        </p>
      )}
      {pomoc.poradnik !== undefined && poradnikiWlaczone() && (
        <div>
          <Przycisk
            rozmiar="xs"
            className={DOTYK}
            aria-haspopup="dialog"
            data-poradnik={pomoc.poradnik}
            onClick={() => ustawPoradnik(true)}
          >
            Więcej w poradniku
          </Przycisk>
        </div>
      )}
      {poradnik && pomoc.poradnik !== undefined && (
        <Leniwie opis="poradnik">
          {(proba) => {
            const Okno = okno(proba);
            return (
              <Okno poczatkowy={pomoc.poradnik ?? null} naZamknij={() => ustawPoradnik(false)} />
            );
          }}
        </Leniwie>
      )}
      <Leniwie opis="co dalej" cicho zastepczy={null}>
        {(proba) => {
          const CoDalej = coDalej(proba);
          return <CoDalej />;
        }}
      </Leniwie>
    </div>
  );
}
