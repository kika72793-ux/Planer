import { zlozMozaike, type PlanMozaiki, type PlotnoMozaiki } from '@/gis/ortofoto';

/**
 * Składanie mozaiki zdjęcia na płótnie (E11-02c): kafle JPEG → jeden obraz (adres blob) dla warstwy
 * rzutu. Luki rysowane szarym polem. Błąd (brak płótna, dekodowania) → `null`, nie wyjątek.
 */
export async function zlozObrazMozaiki(
  plan: PlanMozaiki,
  bufory: ReadonlyMap<string, ArrayBuffer>,
): Promise<string | null> {
  const bitmapy = new Map<string, ImageBitmap>();
  try {
    for (const [klucz, bufor] of bufory) {
      try {
        bitmapy.set(klucz, await createImageBitmap(new Blob([bufor], { type: 'image/jpeg' })));
      } catch {
        /* uszkodzony kafel — zostanie luką */
      }
    }
    const plotno = document.createElement('canvas');
    const ctx = plotno.getContext('2d');
    if (!ctx) return null;
    const rysownik: PlotnoMozaiki<ImageBitmap> = {
      rozmiar(szer, wys) {
        plotno.width = szer;
        plotno.height = wys;
      },
      rysuj: (o, x, y, szer, wys) => ctx.drawImage(o, x, y, szer, wys),
      luka(x, y, szer, wys) {
        ctx.fillStyle = '#9aa0a6';
        ctx.fillRect(x, y, szer, wys);
      },
    };
    zlozMozaike(plan, rysownik, (k) => bitmapy.get(`${k.wiersz}/${k.kolumna}`));
    const blob = await new Promise<Blob | null>((ok) => plotno.toBlob(ok, 'image/jpeg', 0.9));
    return blob ? URL.createObjectURL(blob) : null;
  } catch {
    return null;
  } finally {
    for (const b of bitmapy.values()) b.close();
  }
}
