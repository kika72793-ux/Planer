// E20-01b: klawiatura ekranowa nie zasłania pola; > 25 % wysokości = klasa `klawiatura` na <html>.
// Wysokość odniesienia śledzi od startu skrypt w index.html (ten moduł jest leniwy, E20-07).
const v = window.visualViewport as VisualViewport;
const r = (window as never as { __wysokoscWidoku: { m: number } }).__wysokoscWidoku;
const sprawdz = () => {
  // Tylko pole tekstowe w fokusie i bez powiększenia palcami (scale ≠ 1 też zmniejsza viewport).
  const e = document.activeElement as Element;
  const k = v.scale === 1 && e.matches('input,textarea,select,[contenteditable]');
  document.documentElement.classList.toggle('klawiatura', k && v.height < r.m * 0.75);
  if (k) e.scrollIntoView({ block: 'nearest' });
};
v.addEventListener('resize', sprawdz);
sprawdz(); // klawiatura mogła się wysunąć, zanim moduł się doczytał
export {};
