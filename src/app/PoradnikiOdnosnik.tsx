import { useEffect, useState } from 'react';
import type { Proces } from '@/budowa/proces';
import { Przycisk } from '@/ui/Przycisk';
import type { IndeksPoradnikow } from '@/wiedza/poradnik';
import { poradnikEtapu, poradnikiWariantu, poradnikKroku } from '@/wiedza/powiazania';
import { indeksPoradnikow } from './danePoradnikow';
import { fabryka, Leniwie } from './Leniwe';
import { poradnikiWlaczone } from './poradnikiFlaga';
import { DOTYK } from './PoradnikiTresc';

const okno = fabryka(
  'PoradnikiOkno',
  () => import('./PoradnikiOkno'),
  (m) => m.PoradnikiOkno,
);

/**
 * Odnośnik „Poradnik” przy etapie, kroku planu budowy albo grupie wariantów (E19-01f, ADR-044).
 * Osobny leniwy kawałek z własnym oknem: indeks poradników doczytuje się dopiero, gdy użytkownik
 * rozwinie etap albo porównanie wariantów. Tylko poradniki o widocznym statusie (`do-recenzji`,
 * `gotowy`); `planowany` — brak odnośnika. Krok bez własnego poradnika nie powtarza odnośnika etapu.
 */
export function PoradnikiOdnosnik({
  proces,
  etapId,
  krokId,
  grupaId,
  nazwa,
}: {
  proces?: Proces;
  etapId?: string;
  krokId?: string;
  grupaId?: string;
  nazwa: string;
}) {
  const [indeks, ustaw] = useState<IndeksPoradnikow | null>(null);
  const [otwarte, ustawOtwarte] = useState<string | null>(null);
  useEffect(() => {
    let zywy = true;
    void indeksPoradnikow().then((w) => {
      if (zywy && w.ok) ustaw(w.wartosc);
    });
    return () => {
      zywy = false;
    };
  }, []);
  if (!indeks || !poradnikiWlaczone()) return null;
  let wpisy: { slug: string; etykieta: string; nazwaDostepna: string }[] = [];
  if (grupaId !== undefined) {
    wpisy = poradnikiWariantu(indeks, grupaId).map((p) => ({
      slug: p.slug,
      etykieta: `Poradnik: ${p.tytul}`,
      nazwaDostepna: `Poradnik: ${p.tytul} (${nazwa})`,
    }));
  } else if (proces) {
    const wlasny =
      krokId === undefined ||
      proces.etapy.some((e) => e.kroki.some((k) => k.id === krokId && k.poradnik !== undefined));
    const slug = !wlasny
      ? null
      : krokId !== undefined
        ? poradnikKroku(proces, indeks, krokId)
        : poradnikEtapu(proces, indeks, etapId ?? '');
    if (slug !== null)
      wpisy = [{ slug, etykieta: 'Poradnik', nazwaDostepna: `Poradnik: ${nazwa}` }];
  }
  if (wpisy.length === 0) return null;
  return (
    <>
      {wpisy.map((w) => (
        <Przycisk
          key={w.slug}
          rozmiar="xs"
          className={`mb-1 self-start ${DOTYK}`}
          aria-haspopup="dialog"
          aria-label={w.nazwaDostepna}
          data-poradnik={w.slug}
          onClick={() => ustawOtwarte(w.slug)}
        >
          {w.etykieta}
        </Przycisk>
      ))}
      {otwarte !== null && (
        <Leniwie opis="poradnik">
          {(proba) => {
            const Okno = okno(proba);
            return <Okno poczatkowy={otwarte} naZamknij={() => ustawOtwarte(null)} />;
          }}
        </Leniwie>
      )}
    </>
  );
}
