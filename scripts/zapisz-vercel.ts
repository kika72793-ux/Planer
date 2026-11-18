// Przepisuje vercel.json z naglowki.json i index.html (E23-07): `npm run naglowki:vercel`.
import { readFileSync, writeFileSync } from 'node:fs';
import { hasheSkryptow, konfiguracjaVercel, wczytajNaglowki } from '../naglowki.ts';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const json = JSON.stringify(konfiguracjaVercel(wczytajNaglowki(), hasheSkryptow(html)), null, 2);
writeFileSync(new URL('../vercel.json', import.meta.url), json + '\n');
