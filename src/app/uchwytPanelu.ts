// E20-07: przeciąganie uchwytu panelu (przycisk „Zwiń/Rozwiń panel”). Doczytywane przy pierwszym
// dotyku, poza JS startowym. Moduł nie zna stanu Reacta: o zmianie decyduje programowe kliknięcie
// przycisku (to samo, co robi użytkownik), więc stan zwinięcia i dostępność zostają w App.
import './klawiatura';

const SEL = 'button[aria-controls="panel-tresc"]';
let sesja: { e: PointerEvent; p: HTMLElement; y: number; t: number; d: number } | null = null;

const ruch = (z: PointerEvent) => {
  // Mysz bez wciśniętego przycisku: dotyk zakończył się, zanim kawałek się doczytał.
  if (z.pointerType === 'mouse' && !z.buttons) return void (sesja = null);
  if (sesja && z.pointerId === sesja.e.pointerId) {
    sesja.d = z.clientY - sesja.y;
    // Tylko transformacja — bez przeliczania układu przy każdym zdarzeniu.
    if (Math.abs(sesja.d) >= 8) sesja.p.style.transform = `translateY(${zakres(sesja.d)}px)`;
  }
};

const zakres = (d: number) => {
  const s = sesja as NonNullable<typeof sesja>;
  const otwarty = s.e.target instanceof Element && s.e.target.closest(SEL)?.ariaExpanded === 'true';
  return Math.round(
    otwarty ? Math.min(Math.max(d, 0), droga(s)) : Math.max(Math.min(d, 0), -droga(s)),
  );
};

/** Droga uchwytu między stanami: wysokość panelu otwartego bez paska (jak max-h w App). */
const droga = (s: NonNullable<typeof sesja>) =>
  Math.max(
    1,
    innerHeight * (innerWidth >= 640 ? 0.4 : 0.55) -
      (s.e.target as Element).getBoundingClientRect().height,
  );

const koniec = (z: PointerEvent) => {
  const s = sesja;
  if (!s || z.pointerId !== s.e.pointerId) return;
  sesja = null;
  removeEventListener('pointermove', ruch);
  removeEventListener('pointerup', koniec);
  removeEventListener('pointercancel', koniec);
  s.p.style.transform = '';
  const b = (s.e.target as Element).closest<HTMLElement>(SEL);
  const dy = (z.type === 'pointerup' ? z.clientY - s.y : 0) || 0;
  if (!b || z.type !== 'pointerup' || Math.abs(dy) < 8) return; // stuknięcie: zwykłe kliknięcie
  const otwarty = b.ariaExpanded === 'true';
  const szybki = Math.abs(dy) / Math.max(1, z.timeStamp - s.t) > 0.3; // px/ms
  const chce = szybki ? dy < 0 : otwarty ? dy <= droga(s) / 2 : dy < -droga(s) / 2;
  if (chce !== otwarty) b.click();
  // Mysz po przeciągnięciu też wyśle „click” — nie przełączaj drugi raz.
  const cisza = (c: Event) => c.stopImmediatePropagation();
  addEventListener('click', cisza, { capture: true, once: true });
  setTimeout(() => removeEventListener('click', cisza, true), 50);
};

/** Początek dotyku uchwytu; wołane z pierwszego zdarzenia (main.tsx) i z kolejnych. */
export function start(e: Event) {
  const z = e as PointerEvent;
  sesja = null; // każdy nowy dotyk kończy ewentualną nieaktualną sesję
  const b = z.type === 'pointerdown' && z.target instanceof Element ? z.target.closest(SEL) : null;
  const p = b?.closest('aside');
  // Pierwszy dotyk mógł się już skończyć, zanim kawałek się doczytał — wtedy nic nie robimy.
  if (!b || !p || (z.pointerType !== 'mouse' && !b.hasPointerCapture(z.pointerId))) return;
  sesja = { e: z, p, y: z.clientY, t: z.timeStamp, d: 0 };
  addEventListener('pointermove', ruch);
  addEventListener('pointerup', koniec);
  addEventListener('pointercancel', koniec);
}
addEventListener('pointerdown', start);
