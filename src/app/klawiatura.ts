// E20-01b: klawiatura ekranowa nie zasłania pola; > 25 % wysokości = klasa `klawiatura` na <html>.
const v = window.visualViewport as VisualViewport;
let w = v.width;
let m = v.height;
v.addEventListener('resize', () => {
  m = v.width === w ? Math.max(m, v.height) : v.height; // obrót: nowa wysokość odniesienia
  w = v.width;
  // Tylko pole tekstowe w fokusie i bez powiększenia palcami (scale ≠ 1 też zmniejsza viewport).
  const e = document.activeElement as Element;
  const k = v.scale === 1 && e.matches('input,textarea,select,[contenteditable]');
  document.documentElement.classList.toggle('klawiatura', k && v.height < m * 0.75);
  if (k) e.scrollIntoView({ block: 'nearest' });
});
export {};
