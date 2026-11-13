import { useEffect, useState } from 'react';
import type { Texture } from 'three';
import type { OrtofotoSceny } from './ortofoto';
import { wczytajTeksturaOrto, type ZasobOrto } from './teksturaOrto';

/**
 * Tekstura zdjęcia terenu dla sceny (E11-03c): wczytywana leniwie po włączeniu na poziomie jakości
 * (`maksBok` > 0), zwalniana przy zmianie zdjęcia / działki, wyłączeniu poziomem i odmontowaniu.
 * `null` — brak zdjęcia, jeszcze się wczytuje albo nie udało się (teren zostaje z trawą).
 */
export function useTeksturaOrto(orto: OrtofotoSceny | null, maksBok: number): Texture | null {
  const [stan, ustawStan] = useState<{
    zasob: ZasobOrto;
    adres: string;
    plan: OrtofotoSceny['plan'];
    maksBok: number;
  } | null>(null);
  const adres = orto?.adres;
  const plan = orto?.plan;
  useEffect(() => {
    if (adres === undefined || plan === undefined || !(maksBok > 0)) return;
    let anulowano = false;
    let zasob: ZasobOrto | null = null;
    void wczytajTeksturaOrto(adres, plan, maksBok).then((z) => {
      if (!z) return;
      if (anulowano) z.zwolnij();
      else {
        zasob = z;
        ustawStan({ zasob: z, adres, plan, maksBok });
      }
    });
    return () => {
      anulowano = true;
      zasob?.zwolnij();
    };
  }, [adres, plan, maksBok]);
  return stan && stan.adres === adres && stan.plan === plan && stan.maksBok === maksBok
    ? stan.zasob.tekstura
    : null;
}
