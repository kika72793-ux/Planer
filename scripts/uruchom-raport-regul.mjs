// Uruchamia raport zmian reguł: npm run raport:reguly -- --stary <zestaw.json> --nowy <zestaw.json> [--wyjscie <plik.md>]
// Moduły TypeScript ładuje Vite (bez nowych zależności). Raport jest informacyjny: kod wyjścia 0.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const korzen = fileURLToPath(new URL('..', import.meta.url));
const arg = (nazwa) => {
  const i = process.argv.indexOf(`--${nazwa}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
};

async function main() {
  const [sciezkaStary, sciezkaNowy] = [arg('stary'), arg('nowy')];
  if (!sciezkaStary || !sciezkaNowy) {
    console.log(
      'Użycie: npm run raport:reguly -- --stary <zestaw.json> --nowy <zestaw.json> [--wyjscie <plik.md>]',
    );
    return;
  }
  const serwer = await createServer({
    root: korzen,
    configFile: false,
    logLevel: 'silent',
    appType: 'custom',
    server: { middlewareMode: true, hmr: false, watch: null },
    resolve: {
      alias: {
        '@': fileURLToPath(new URL('../src', import.meta.url)),
        '@reguly-dane': fileURLToPath(new URL('../reguly', import.meta.url)),
      },
    },
  });
  try {
    const raport = await serwer.ssrLoadModule('/scripts/raport-regul.ts');
    const { wczytajZestaw } = await serwer.ssrLoadModule('/src/reguly/zestaw.ts');
    const { wczytajTekst } = await serwer.ssrLoadModule('/src/zapis/plik.ts');
    const zestaw = (sciezka) => {
      const w = wczytajZestaw(JSON.parse(readFileSync(sciezka, 'utf8')));
      if (!w.ok) throw new Error(`${sciezka}: ${w.blad.join('; ')}`);
      return w.wartosc;
    };
    const katalog = `${korzen}tests/wzorcowe/`;
    const projekty = [];
    for (const plik of readdirSync(katalog)
      .filter((p) => p.endsWith('.planer.json'))
      .sort()) {
      const w = wczytajTekst(readFileSync(katalog + plik, 'utf8'));
      if (w.ok)
        projekty.push({ nazwa: plik.replace('.planer.json', ''), projekt: w.wartosc.projekt });
    }
    const tekst = raport.raportMarkdown(
      raport.porownajZestawy(projekty, zestaw(sciezkaStary), zestaw(sciezkaNowy)),
    );
    console.log(tekst);
    writeFileSync(arg('wyjscie') ?? `${korzen}raport-regul.md`, tekst);
  } finally {
    await serwer.close();
  }
}

main().catch((e) => {
  // Raport jest informacyjny — błąd nie psuje CI, ale jest widoczny.
  console.log(`Raport reguł nie powstał: ${e instanceof Error ? e.message : e}`);
});
