import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFRawStream,
  PDFRef,
  decodePDFRawStream,
} from 'pdf-lib';

/** Tekst stron PDF łącznie: strumienie treści + mapy ToUnicode osadzonych czcionek. */
export async function tekstPdf(bajty: Buffer): Promise<string> {
  return (await tekstStronPdf(bajty)).join('');
}

/** Tekst każdej strony PDF osobno (E23-09a: tabliczka na każdym arkuszu). */
export async function tekstStronPdf(bajty: Buffer): Promise<string[]> {
  const dok = await PDFDocument.load(bajty);
  const utf16 = (hex: string) =>
    (hex.match(/.{4}/g) ?? []).map((c) => String.fromCharCode(parseInt(c, 16))).join('');
  const strumien = (o: unknown): string => {
    const r = o instanceof PDFRef ? dok.context.lookup(o) : o;
    return r instanceof PDFRawStream
      ? Buffer.from(decodePDFRawStream(r).decode()).toString('latin1')
      : '';
  };
  const strony: string[] = [];
  for (const strona of dok.getPages()) {
    let wszystko = '';
    const fonty = strona.node.Resources()?.lookup(PDFName.of('Font'), PDFDict);
    const mapy = new Map<string, Map<number, string>>();
    for (const [nazwa, ref] of fonty?.entries() ?? []) {
      const cmap = strumien(dok.context.lookup(ref, PDFDict).get(PDFName.of('ToUnicode')));
      const m = new Map<number, string>();
      for (const [, blok] of cmap.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) {
        for (const [, g, u] of (blok ?? '').matchAll(/<([0-9a-f]+)>\s*<([0-9a-f]+)>/gi)) {
          m.set(parseInt(g ?? '', 16), utf16(u ?? ''));
        }
      }
      for (const [, blok] of cmap.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) {
        for (const [, a, b, u] of (blok ?? '').matchAll(
          /<([0-9a-f]+)>\s*<([0-9a-f]+)>\s*<([0-9a-f]+)>/gi,
        )) {
          for (let g = parseInt(a ?? '', 16); g <= parseInt(b ?? '', 16); g++) {
            m.set(g, String.fromCharCode(parseInt(u ?? '', 16) + g - parseInt(a ?? '', 16)));
          }
        }
      }
      mapy.set(nazwa.decodeText(), m);
    }
    const tresc = strona.node.Contents();
    const kod = (tresc instanceof PDFArray ? tresc.asArray() : [tresc]).map(strumien).join('\n');
    let biezacy = new Map<number, string>();
    for (const [, font, hex] of Array.from(kod.matchAll(/\/(\S+) [\d.]+ Tf|<([0-9a-f]+)> Tj/gi))) {
      if (font !== undefined) biezacy = mapy.get(font) ?? new Map();
      else if (hex !== undefined) {
        for (let i = 0; i < hex.length; i += 4) {
          wszystko += biezacy.get(parseInt(hex.slice(i, i + 4), 16)) ?? '?';
        }
      }
    }
    strony.push(wszystko);
  }
  return strony;
}
