// E20-03a: odkłada zdarzenie instalacji dla leniwego `Instalacja.tsx` (bez tego Chromium pokazałoby baner).
addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  (window as unknown as { __bip: Event }).__bip = e;
});
