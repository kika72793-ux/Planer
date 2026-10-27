import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { utworzMagazyn } from '@/projekt/magazyn';
import { App } from './App';
import { uruchomAutozapis } from './autozapis';
import { DostawcaMagazynu } from './kontekst';
import { projektStartowy } from './start';
import './style.css';

const korzen = document.getElementById('root');
if (!korzen) throw new Error('Brak elementu #root w index.html');

const { projekt, komunikat } = await projektStartowy();
const magazyn = utworzMagazyn(projekt);
const autozapis = uruchomAutozapis(magazyn);

createRoot(korzen).render(
  <StrictMode>
    <DostawcaMagazynu magazyn={magazyn}>
      <App komunikatStartowy={komunikat} statusAutozapisu={autozapis.status} />
    </DostawcaMagazynu>
  </StrictMode>,
);
