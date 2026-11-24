import { wczytajZrodla, zrodloPoId } from '@/gis/uslugi';
import zrodlaDane from '@dane/gis/zrodla.json';

/**
 * Atrybucje źródeł terenu 3D (ADR-045): NMT — zawsze, gdy scena lub plik glTF ma teren z NMT (także bez zdjęcia);
 * zdjęcie — tekst podaje wywołujący (z datą). Teksty z `dane/gis/zrodla.json`.
 */

const ZRODLA = (() => {
  const w = wczytajZrodla(zrodlaDane);
  return w.ok ? w.wartosc : null;
})();
const BEZ_DATY = /,? pobrano \{dataPobrania\}$/;

/**
 * Tekst atrybucji NMT: z datą pobrania (`RRRR-MM-DD`), gdy znana; inaczej bez zdania o dacie.
 * `null` tylko przy uszkodzonych danych źródeł.
 */
export function atrybucjaNmt(dataPobrania?: string | null): string | null {
  const z = ZRODLA ? zrodloPoId(ZRODLA, 'nmt') : undefined;
  if (!z) return null;
  return dataPobrania
    ? z.atrybucja.replace('{dataPobrania}', dataPobrania)
    : z.atrybucja.replace(BEZ_DATY, '');
}

/** Połączenie tekstów atrybucji bez pustych i powtórzeń; `null` — nic do pokazania. */
export function polaczAtrybucje(...teksty: readonly (string | null | undefined)[]): string | null {
  const t = [...new Set(teksty.map((x) => x?.trim() ?? '').filter((x) => x !== ''))];
  return t.length > 0 ? t.join(' · ') : null;
}
