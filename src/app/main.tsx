import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './style.css';

const korzen = document.getElementById('root');
if (!korzen) throw new Error('Brak elementu #root w index.html');

createRoot(korzen).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
