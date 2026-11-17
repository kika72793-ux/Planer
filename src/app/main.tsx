import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { utworzMagazyn } from '@/projekt/magazyn';
import { App } from './App';
import { autozapisWylaczony, uruchomAutozapis } from './autozapis';
import { DostawcaMagazynu } from './kontekst';
import { wczytajMotyw, zastosujMotyw } from './motyw';
import { projektStartowy } from './start';
import './instalacjaStart';
import './style.css';

// Skrypt w index.html ustawił motyw przed malowaniem; tu tylko pewność, gdyby go zabrakło.
zastosujMotyw(wczytajMotyw());
// Klawiatura ekranowa (E20-01b) i uchwyt panelu (E20-07) od pierwszego dotyku lub fokusu — poza JS startowym.
for (const z of ['pointerdown', 'focusin'])
  addEventListener(z, (e) => import('./uchwytPanelu').then((m) => m.start(e)), { once: true });

const korzen = document.getElementById('root');
if (!korzen) throw new Error('Brak elementu #root w index.html');

const start = await projektStartowy();
const magazyn = utworzMagazyn(start.projekt);
const autozapis = start.autozapisDozwolony
  ? uruchomAutozapis(magazyn, { znacznik: start.znacznik })
  : autozapisWylaczony('wyłączony, by nie nadpisać poprzedniego stanu');

// Service worker rejestruje się po starcie (leniwy kawałek, poza JS startowym).
void import('./sw').then((m) => m.zarejestrujSw());

createRoot(korzen).render(
  <StrictMode>
    <DostawcaMagazynu magazyn={magazyn}>
      <App komunikatStartowy={start.komunikat} statusAutozapisu={autozapis.status} />
    </DostawcaMagazynu>
  </StrictMode>,
);
