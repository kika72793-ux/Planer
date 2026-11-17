// E20-01b: klawiatura ekranowa nie zasłania pola; > 25 % wysokości = klasa `klawiatura` na <html>.
const v = window.visualViewport as VisualViewport;
let w = v.width;
let m = v.height;
v.addEventListener('resize', () => {
  m = v.width === w ? Math.max(m, v.height) : v.height; // obrót: nowa wysokość odniesienia
  w = v.width;
  document.documentElement.classList.toggle('klawiatura', v.height < m * 0.75);
  document.activeElement?.scrollIntoView({ block: 'nearest' });
});
