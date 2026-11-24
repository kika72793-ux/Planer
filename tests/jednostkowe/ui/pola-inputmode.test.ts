import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/* E20-01b — każde pole liczbowe w `src/app` i `src/ui` ma `inputmode` (klawiatura ekranowa). */

const pliki = (katalog: string): string[] =>
  readdirSync(katalog, { withFileTypes: true }).flatMap((w) =>
    w.isDirectory()
      ? pliki(join(katalog, w.name))
      : w.name.endsWith('.tsx')
        ? [join(katalog, w.name)]
        : [],
  );

const znaczniki = (zrodlo: string): string[] => zrodlo.match(/<input\b[^>]*?\/?>/gs) ?? [];

describe('pola liczbowe — inputmode', () => {
  const wszystkie = [...pliki('src/app'), ...pliki('src/ui')].flatMap((p) =>
    znaczniki(readFileSync(p, 'utf8')).map((z) => ({ p, z })),
  );

  it('każde input type="number" ma inputMode', () => {
    const braki = wszystkie.filter(
      ({ z }) => /type=["']number["']/.test(z) && !/inputMode=/.test(z),
    );
    expect(braki.map((b) => b.p)).toEqual([]);
  });

  it('pole liczbowe z jednostką (PoleLiczbowe) ma inputMode i enterKeyHint', () => {
    const zrodlo = readFileSync('src/ui/PoleLiczbowe.tsx', 'utf8');
    expect(zrodlo).toContain('inputMode="decimal"');
    expect(zrodlo).toContain('enterKeyHint=');
  });
});
