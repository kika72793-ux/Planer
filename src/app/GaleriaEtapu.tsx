import { useEffect, useId, useMemo, useState } from 'react';
import { proceduraDomu } from '@/budowa/harmonogram';
import { galeriaEtapu, type Zdjecie } from '@/budowa/model3dWCzasie';
import { punktyEtapu } from '@/budowa/postepList';
import { wczytajDaneList, type DaneList } from './daneList';
import { useProjekt } from './kontekst';
import { odmien } from '@/wspolne/liczebniki';
import { Miniatura, Podglad, zdjecia as modulZdjec } from './ZdjeciaUi';

/**
 * „Zdjęcia przed / po” w rozwiniętym etapie planu budowy (E22-08d, ADR-051 p. 9): zdjęcia punktów
 * list i wpisów notatnika z `galeriaEtapu` — przed zakryciem/odbiorem i po, po dacie. Miniatura
 * z magazynu zdjęć tego urządzenia; gdy zdjęcia tu nie ma — zastępczy podpis „na innym urządzeniu”.
 * Bez zdjęć sekcja się nie pokazuje. Tylko czyta projekt.
 */
function Grupa({
  tytul,
  zdjecia,
  brak,
  naPodglad,
}: {
  tytul: string;
  zdjecia: readonly Zdjecie[];
  /** Zdjęcia, których nie ma w magazynie tego urządzenia (zbiorczo opisane w jednej linii sekcji). */
  brak: ReadonlySet<string>;
  naPodglad: (id: string) => void;
}) {
  const id = useId();
  if (zdjecia.length === 0) return null;
  return (
    <div className="mb-1">
      <h4 id={id} className="text-xs font-medium text-tekst-slaby">
        {tytul} ({zdjecia.length})
      </h4>
      <ul aria-labelledby={id} className="mt-1 flex flex-wrap gap-2">
        {zdjecia.map((z) => (
          <li
            key={z.id}
            data-testid="galeria-zdjecie"
            data-id={z.id}
            className="flex flex-col items-start gap-0.5"
          >
            {!brak.has(z.id) && <Miniatura id={z.id} naPodglad={naPodglad} />}
            <span className="text-[11px] text-tekst-slaby">{z.data ?? 'bez daty'}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function GaleriaEtapu({ etapId }: { etapId: string }) {
  const projekt = useProjekt((s) => s.historia.projekt);
  const [dane, ustawDane] = useState<DaneList | null>(null);
  const [podglad, ustawPodglad] = useState<string | null>(null);
  useEffect(() => {
    let zywy = true;
    void wczytajDaneList().then((w) => {
      if (zywy && w.ok) ustawDane(w.wartosc);
    });
    return () => {
      zywy = false;
    };
  }, []);
  const galeria = useMemo(
    () =>
      dane
        ? galeriaEtapu(
            projekt,
            punktyEtapu(dane.listy, projekt, proceduraDomu(projekt), dane.proces),
            etapId,
          )
        : null,
    [dane, projekt, etapId],
  );
  const idy = useMemo(
    () => (galeria ? [...galeria.przed, ...galeria.po].map((z) => z.id) : []),
    [galeria],
  );
  const [brak, ustawBrak] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => {
    let zywy = true;
    void modulZdjec().then(async (m) => {
      const wyniki = await Promise.all(
        idy.map(async (id) => {
          const w = await m.wczytajZdjecie(id);
          return !w.ok || !w.wartosc ? id : null;
        }),
      );
      if (zywy) ustawBrak(new Set(wyniki.filter((x): x is string => x !== null)));
    });
    return () => {
      zywy = false;
    };
  }, [idy]);
  if (!galeria || galeria.przed.length + galeria.po.length === 0) return null;
  return (
    <section
      aria-label="Zdjęcia przed / po"
      data-testid="galeria-etapu"
      className="mb-2 rounded-pole border border-obramowanie p-2"
    >
      <h3 className="mb-1 text-sm font-medium">Zdjęcia przed / po</h3>
      <Grupa
        tytul="Przed zakryciem lub odbiorem"
        zdjecia={galeria.przed}
        brak={brak}
        naPodglad={ustawPodglad}
      />
      <Grupa tytul="Po odbiorze" zdjecia={galeria.po} brak={brak} naPodglad={ustawPodglad} />
      {brak.size > 0 && (
        <p className="text-xs text-tekst-slaby" data-testid="galeria-brak">
          {brak.size} {odmien(brak.size, ['zdjęcie', 'zdjęcia', 'zdjęć'])} na innym urządzeniu
        </p>
      )}
      {podglad !== null && <Podglad id={podglad} naZamknij={() => ustawPodglad(null)} />}
    </section>
  );
}
