/**
 * Ruch koła wśród przeszkód w rzucie (ADR-024): odległości, indeks przestrzenny i przesuwanie
 * ze ślizganiem bez tunelowania. Czysta geometria w mm (liczby rzeczywiste, ADR-009) — bez
 * wiedzy o projekcie; co jest przeszkodą, ustala wywołujący (`scena3d/przeszkody.ts`).
 *
 * Niezmiennik `przesunKolo`: jeśli start jest wolny (`czyWolne`), każda zwrócona pozycja też
 * jest wolna, a środek nie przechodzi przez żadną przeszkodę — niezależnie od jej grubości
 * (odcinek ma grubość 0).
 */
import { najblizszyPunktNaOdcinku, odlegloscPunktOdcinek, type Punkt } from './odcinki';
import { boki, obwiednia, polozeniePunktu, type Obwiednia } from './wielokat';

export type Przeszkoda =
  /** Wielokąt prosty, dowolny obieg; wnętrze i brzeg są zajęte. */
  | { rodzaj: 'wielokat'; punkty: readonly Punkt[] }
  /** Koło pełne. */
  | { rodzaj: 'kolo'; srodek: Punkt; promien: number }
  /** Odcinek o zerowej grubości (np. bok granicy działki). */
  | { rodzaj: 'odcinek'; a: Punkt; b: Punkt };

/** Domyślny bok komórki siatki indeksu (mm). */
export const KOMORKA_INDEKSU = 2000;
/** Najdłuższy podkrok ruchu (mm); faktyczny to min(MAKS_PODKROK, r / 2), zawsze < r. */
export const MAKS_PODKROK = 100;
/** Liczba iteracji wypychania po każdym podkroku. */
export const ITERACJE_WYPCHNIECIA = 4;
/** Największe przesunięcie w podkroku (względem pozycji sprzed podkroku), jako ułamek r. */
export const MAKS_PRZESUNIECIE_PODKROKU = 0.9;
/** Tolerancja wolnej pozycji: odległość ≥ r − TOLERANCJA_WOLNEGO. */
export const TOLERANCJA_WOLNEGO = 1e-6;
/** Przeszkoda zajmująca więcej komórek trafia na listę sprawdzaną zawsze (obwiednią). */
const MAKS_KOMOREK_PRZESZKODY = 4096;

/** Indeks przeszkód: obwiednie i jednolita siatka komórek. Tylko do odczytu. */
export interface IndeksPrzeszkod {
  readonly przeszkody: readonly Przeszkoda[];
  readonly obwiednie: readonly Obwiednia[];
  readonly komorka: number;
  /** Klucz komórki „ix,iy” → numery przeszkód, których obwiednia ją dotyka (rosnąco). */
  readonly komorki: ReadonlyMap<string, readonly number[]>;
  /** Numery przeszkód zbyt rozległych na siatkę — sprawdzane w każdym zapytaniu. */
  readonly rozlegle: readonly number[];
}

/**
 * Licznik do testów wydajności (deterministyczny, zamiast milisekund): `zapytania` — wywołania
 * indeksu, `sprawdzone` — łączna liczba przeszkód zwróconych przez indeks (kandydatów, dla
 * których liczono odległość).
 */
export interface LicznikSprawdzen {
  zapytania: number;
  sprawdzone: number;
}

function czySkonczony(p: Punkt): boolean {
  return Number.isFinite(p[0]) && Number.isFinite(p[1]);
}

function obwiedniaPrzeszkody(o: Przeszkoda): Obwiednia {
  switch (o.rodzaj) {
    case 'wielokat':
      if (o.punkty.length < 3 || !o.punkty.every(czySkonczony)) {
        throw new Error('Przeszkoda-wielokąt wymaga co najmniej 3 skończonych punktów');
      }
      return obwiednia(o.punkty);
    case 'kolo':
      if (!czySkonczony(o.srodek) || !Number.isFinite(o.promien) || o.promien < 0) {
        throw new Error('Przeszkoda-koło wymaga skończonego środka i promienia ≥ 0');
      }
      return {
        min: [o.srodek[0] - o.promien, o.srodek[1] - o.promien],
        max: [o.srodek[0] + o.promien, o.srodek[1] + o.promien],
      };
    case 'odcinek':
      if (!czySkonczony(o.a) || !czySkonczony(o.b)) {
        throw new Error('Przeszkoda-odcinek wymaga skończonych końców');
      }
      return {
        min: [Math.min(o.a[0], o.b[0]), Math.min(o.a[1], o.b[1])],
        max: [Math.max(o.a[0], o.b[0]), Math.max(o.a[1], o.b[1])],
      };
  }
}

/** Buduje indeks raz dla zestawu przeszkód (np. na projekt). `komorka` w mm, > 0. */
export function indeksPrzeszkod(
  przeszkody: readonly Przeszkoda[],
  komorka: number = KOMORKA_INDEKSU,
): IndeksPrzeszkod {
  if (!Number.isFinite(komorka) || komorka <= 0) {
    throw new Error('Komórka indeksu musi być dodatnia');
  }
  const obwiednie = przeszkody.map(obwiedniaPrzeszkody);
  const komorki = new Map<string, number[]>();
  const rozlegle: number[] = [];
  obwiednie.forEach((ob, n) => {
    const x0 = Math.floor(ob.min[0] / komorka);
    const x1 = Math.floor(ob.max[0] / komorka);
    const y0 = Math.floor(ob.min[1] / komorka);
    const y1 = Math.floor(ob.max[1] / komorka);
    if ((x1 - x0 + 1) * (y1 - y0 + 1) > MAKS_KOMOREK_PRZESZKODY) {
      rozlegle.push(n);
      return;
    }
    for (let ix = x0; ix <= x1; ix++) {
      for (let iy = y0; iy <= y1; iy++) {
        const klucz = `${ix},${iy}`;
        const lista = komorki.get(klucz);
        if (lista) lista.push(n);
        else komorki.set(klucz, [n]);
      }
    }
  });
  return { przeszkody, obwiednie, komorka, komorki, rozlegle };
}

function obwiedniaBlisko(ob: Obwiednia, p: Punkt, zasieg: number): boolean {
  return (
    ob.min[0] <= p[0] + zasieg &&
    ob.max[0] >= p[0] - zasieg &&
    ob.min[1] <= p[1] + zasieg &&
    ob.max[1] >= p[1] - zasieg
  );
}

/**
 * Przeszkody, których obwiednia przecina kwadrat p ± zasieg — nadzbiór przeszkód
 * w odległości ≤ zasieg od p. Kolejność jak na wejściu indeksu, bez powtórzeń.
 */
export function przeszkodyWPoblizu(
  i: IndeksPrzeszkod,
  p: Punkt,
  zasieg: number,
  licznik?: LicznikSprawdzen,
): readonly Przeszkoda[] {
  const k = i.komorka;
  const x0 = Math.floor((p[0] - zasieg) / k);
  const x1 = Math.floor((p[0] + zasieg) / k);
  const y0 = Math.floor((p[1] - zasieg) / k);
  const y1 = Math.floor((p[1] + zasieg) / k);
  let numery: number[];
  if ((x1 - x0 + 1) * (y1 - y0 + 1) > i.komorki.size) {
    // Zapytanie szersze niż zajęta część siatki — taniej przejrzeć wszystkie obwiednie.
    numery = i.obwiednie.map((_, n) => n);
  } else {
    const zebrane = new Set<number>(i.rozlegle);
    for (let ix = x0; ix <= x1; ix++) {
      for (let iy = y0; iy <= y1; iy++) {
        for (const n of i.komorki.get(`${ix},${iy}`) ?? []) zebrane.add(n);
      }
    }
    numery = [...zebrane].sort((a, b) => a - b);
  }
  const wynik = numery
    .filter((n) => obwiedniaBlisko(i.obwiednie[n] as Obwiednia, p, zasieg))
    .map((n) => i.przeszkody[n] as Przeszkoda);
  if (licznik) {
    licznik.zapytania++;
    licznik.sprawdzone += wynik.length;
  }
  return wynik;
}

/**
 * Najbliższy punkt przeszkody do p albo null, gdy p leży w przeszkodzie (wnętrze lub brzeg
 * wielokąta, wnętrze lub brzeg koła, punkt odcinka) — wtedy kierunek wypchnięcia jest
 * nieokreślony.
 */
function najblizszyPunktPrzeszkody(p: Punkt, o: Przeszkoda): Punkt | null {
  switch (o.rodzaj) {
    case 'wielokat': {
      if (polozeniePunktu(p, o.punkty) !== 'na-zewnatrz') return null;
      let najblizszy: Punkt = o.punkty[0] as Punkt;
      let min = Infinity;
      for (const [a, b] of boki(o.punkty)) {
        const q = najblizszyPunktNaOdcinku(p, a, b);
        const d = Math.hypot(p[0] - q[0], p[1] - q[1]);
        if (d < min) {
          min = d;
          najblizszy = q;
        }
      }
      return min > 0 ? najblizszy : null;
    }
    case 'kolo': {
      const dx = p[0] - o.srodek[0];
      const dy = p[1] - o.srodek[1];
      const d = Math.hypot(dx, dy);
      if (d <= o.promien) return null;
      return [o.srodek[0] + (dx / d) * o.promien, o.srodek[1] + (dy / d) * o.promien];
    }
    case 'odcinek': {
      const q = najblizszyPunktNaOdcinku(p, o.a, o.b);
      return q[0] === p[0] && q[1] === p[1] ? null : q;
    }
  }
}

/**
 * Odległość punktu od przeszkody (mm). Wewnątrz wielokąta lub koła (i na brzegu) — 0, nigdy
 * wartość ujemna: głębokość wejścia nie jest potrzebna, bo pozycja w przeszkodzie jest
 * zawsze odrzucana.
 */
export function odlegloscOdPrzeszkody(p: Punkt, o: Przeszkoda): number {
  switch (o.rodzaj) {
    case 'wielokat': {
      if (polozeniePunktu(p, o.punkty) !== 'na-zewnatrz') return 0;
      return Math.min(...boki(o.punkty).map(([a, b]) => odlegloscPunktOdcinek(p, a, b)));
    }
    case 'kolo':
      return Math.max(0, Math.hypot(p[0] - o.srodek[0], p[1] - o.srodek[1]) - o.promien);
    case 'odcinek':
      return odlegloscPunktOdcinek(p, o.a, o.b);
  }
}

function czyWolneWsrod(lista: readonly Przeszkoda[], p: Punkt, r: number): boolean {
  return lista.every((o) => odlegloscOdPrzeszkody(p, o) >= r - TOLERANCJA_WOLNEGO);
}

function sprawdzPromien(r: number): void {
  if (!Number.isFinite(r) || r <= 0) throw new Error('Promień koła musi być dodatni');
}

/** Czy koło o środku p i promieniu r nie wchodzi w żadną przeszkodę (odległość ≥ r − 1e-6). */
export function czyWolne(
  i: IndeksPrzeszkod,
  p: Punkt,
  r: number,
  licznik?: LicznikSprawdzen,
): boolean {
  sprawdzPromien(r);
  return czyWolneWsrod(przeszkodyWPoblizu(i, p, r, licznik), p, r);
}

/**
 * Jeden podkrok: z wolnej pozycji `z` do `z + d` (|d| < r), potem do ITERACJE_WYPCHNIECIA
 * rund wypychania. Zwraca nową pozycję albo null (podkrok odrzucony).
 */
function podkrok(lista: readonly Przeszkoda[], z: Punkt, d: Punkt, r: number): Punkt | null {
  let x = z[0] + d[0];
  let y = z[1] + d[1];
  for (let it = 0; it < ITERACJE_WYPCHNIECIA; it++) {
    let ruszone = false;
    for (const o of lista) {
      const q = najblizszyPunktPrzeszkody([x, y], o);
      if (!q) return null;
      const vx = x - q[0];
      const vy = y - q[1];
      const odl = Math.hypot(vx, vy);
      if (odl >= r) continue;
      x += (vx / odl) * (r - odl);
      y += (vy / odl) * (r - odl);
      ruszone = true;
    }
    if (!ruszone) break;
  }
  const nowa: Punkt = [x, y];
  if (Math.hypot(x - z[0], y - z[1]) > MAKS_PRZESUNIECIE_PODKROKU * r) return null;
  return czyWolneWsrod(lista, nowa, r) ? nowa : null;
}

/**
 * Tor koła: pozycje po kolejnych przyjętych podkrokach, od `start` (pierwszy element) do
 * pozycji końcowej (ostatni). Odcinek między kolejnymi pozycjami ma długość ≤ 0,9 r, więc
 * przy wolnym starcie nie przecina żadnej przeszkody. Odrzucony podkrok kończy tor.
 */
export function torKola(
  i: IndeksPrzeszkod,
  start: Punkt,
  ruch: Punkt,
  r: number,
  licznik?: LicznikSprawdzen,
): Punkt[] {
  sprawdzPromien(r);
  const tor: Punkt[] = [start];
  const dlugosc = Math.hypot(ruch[0], ruch[1]);
  if (!(dlugosc > 0) || !Number.isFinite(dlugosc)) return tor;
  const krok = Math.min(MAKS_PODKROK, r / 2);
  const n = Math.ceil(dlugosc / krok);
  const d: Punkt = [ruch[0] / n, ruch[1] / n];
  // Kandydaci z zapasem: pozycja po podkroku i wypchnięciach leży w odległości
  // ≤ |d| + 0,9 r od pozycji wyjściowej, a kolizję liczymy w promieniu r od niej.
  const zasieg = r + krok + MAKS_PRZESUNIECIE_PODKROKU * r;
  let z = start;
  for (let k = 0; k < n; k++) {
    const nowa = podkrok(przeszkodyWPoblizu(i, z, zasieg, licznik), z, d, r);
    if (!nowa) break;
    z = nowa;
    tor.push(z);
  }
  return tor;
}

/**
 * Przesuwa koło o promieniu r ze `start` o wektor `ruch` (mm) ze ślizganiem wzdłuż przeszkód.
 * Zwraca pozycję końcową; przy zajętym podkroku — ostatnią wolną (reszta ruchu przepada).
 */
export function przesunKolo(
  i: IndeksPrzeszkod,
  start: Punkt,
  ruch: Punkt,
  r: number,
  licznik?: LicznikSprawdzen,
): Punkt {
  const tor = torKola(i, start, ruch, r, licznik);
  return tor[tor.length - 1] as Punkt;
}
