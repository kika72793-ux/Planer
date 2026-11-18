import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { utworzMagazyn } from '@/projekt/magazyn';
import { App } from './App';
import { autozapisWylaczony, uruchomAutozapis } from './autozapis';
import { BladTestowy, GranicaBledu } from './GranicaBledu';
import { DostawcaMagazynu } from './kontekst';
import { ZDARZENIE_ZATRZYMAJ_AUTOZAPIS } from './kartyPlanera';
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

try {
  if (
    import.meta.env.MODE === 'e2e' &&
    (window as { __PLANER_BLAD_STARTU__?: unknown }).__PLANER_BLAD_STARTU__
  )
    throw new Error('Błąd startu (test)');
  const start = await projektStartowy();
  const magazyn = utworzMagazyn(start.projekt);
  const autozapis = start.autozapisDozwolony
    ? uruchomAutozapis(magazyn, { znacznik: start.znacznik })
    : autozapisWylaczony('wyłączony, by nie nadpisać poprzedniego stanu');

  // „Usuń wszystkie dane” (ta karta albo inna): autozapis staje, żeby nie zapisał projektu z powrotem.
  addEventListener(ZDARZENIE_ZATRZYMAJ_AUTOZAPIS, autozapis.zatrzymaj, { once: true });

  // Service worker i trwałość danych (E23-05) doczytują się po starcie (leniwe kawałki, poza JS startowym).
  void import('./sw').then((m) => m.zarejestrujSw());
  void import('./trwalosc').then((m) => m.start(magazyn));

  createRoot(korzen).render(
    <StrictMode>
      <GranicaBledu projekt={() => magazyn.getState().historia.projekt}>
        {import.meta.env.MODE === 'e2e' && <BladTestowy />}
        <DostawcaMagazynu magazyn={magazyn}>
          <App
            komunikatStartowy={start.komunikat}
            statusAutozapisu={autozapis.status}
            przyklad={start.przyklad}
          />
        </DostawcaMagazynu>
      </GranicaBledu>
    </StrictMode>,
  );
} catch (e) {
  console.error('Błąd startu', e);
  createRoot(korzen).render(<GranicaBledu blad />);
}
