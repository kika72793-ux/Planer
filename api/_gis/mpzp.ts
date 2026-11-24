/**
 * Parser odpowiedzi GetFeatureInfo KIMPZP (E11-04a, ADR-045): tabela HTML, tekst, XML → biała lista
 * pól (symbol, przeznaczenie, uchwała: numer/data/url, gmina). Wszystko inne jest odrzucane; tekst
 * jest czysty (bez znaczników), przycięty; odnośnik tylko https, host nie jest adresem IP.
 * Mapy kluczy to `Map` (klucze `constructor` / `__proto__` z odpowiedzi nie mają znaczenia).
 */

export interface PlanMpzp {
  symbol?: string;
  przeznaczenie?: string;
  uchwala?: { numer?: string; data?: string; url?: string };
  gmina?: string;
  uwaga?: string;
}

export const UWAGA_KILKA_PLANOW = 'kilka planów — sprawdź w gminie';
export const MAKS_ODPOWIEDZ_INFO_B = 64 * 1024;

type Pole = 'symbol' | 'przeznaczenie' | 'numer' | 'data' | 'url' | 'gmina';

const LIMITY: ReadonlyMap<Pole, number> = new Map([
  ['symbol', 20],
  ['przeznaczenie', 200],
  ['numer', 100],
  ['gmina', 100],
]);

/** Pole planu i priorytet (wyższy nadpisuje niższy w jednym planie). */
const KLUCZE: ReadonlyMap<string, readonly [Pole, number]> = new Map<
  string,
  readonly [Pole, number]
>([
  ['symbol', ['symbol', 0]],
  ['symbol_terenu', ['symbol', 0]],
  ['oznaczenie', ['symbol', 0]],
  ['oznaczenie_terenu', ['symbol', 0]],
  ['fun_symb', ['symbol', 0]],
  ['przeznaczenie', ['przeznaczenie', 1]],
  ['przeznaczenie_terenu', ['przeznaczenie', 1]],
  ['fun_nazwa', ['przeznaczenie', 0]],
  ['opis_oznac', ['przeznaczenie', 0]],
  ['opis', ['przeznaczenie', 0]],
  ['uchwala', ['numer', 0]],
  ['uchwalenie', ['numer', 1]],
  ['numer_uchwaly', ['numer', 1]],
  ['uchwala_numer', ['numer', 1]],
  ['numer_aktu', ['numer', 1]],
  ['data_uchwaly', ['data', 1]],
  ['data_uchwalenia', ['data', 1]],
  ['data_aktu', ['data', 1]],
  ['data', ['data', 0]],
  ['url', ['url', 1]],
  ['www', ['url', 1]],
  ['link', ['url', 1]],
  ['odnosnik', ['url', 1]],
  ['link_do_dokumentu', ['url', 1]],
  ['gmina', ['gmina', 0]],
  ['nazwa_gminy', ['gmina', 0]],
]);

const ENCJE: ReadonlyMap<string, string> = new Map([
  ['amp', '&'],
  ['lt', '<'],
  ['gt', '>'],
  ['quot', '"'],
  ['apos', "'"],
  ['nbsp', ' '],
]);

function dekoduj(t: string): string {
  return t.replace(/&(?:#(\d{1,6})|#x([0-9a-f]{1,5})|([a-z]{2,6}));/gi, (_m, d, h, n) => {
    if (d !== undefined || h !== undefined) {
      const kod = d !== undefined ? Number(d) : parseInt(h as string, 16);
      return kod > 0 && kod < 0x110000 ? String.fromCodePoint(kod) : ' ';
    }
    return ENCJE.get((n as string).toLowerCase()) ?? ' ';
  });
}

/** Znaki sterujące i niewidoczne (w tym separatory wierszy) → spacja. */
function zamienSterujace(t: string): string {
  let w = '';
  for (const z of t) {
    const k = z.codePointAt(0) ?? 0;
    const zly =
      k < 32 ||
      (k >= 0x7f && k <= 0x9f) ||
      (k >= 0x200b && k <= 0x200f) ||
      k === 0x2028 ||
      k === 0x2029 ||
      k === 0xfeff;
    w += zly ? ' ' : z;
  }
  return w;
}

const ZNACZNIKI = /<[^<>]*>/g;
const NIEBEZPIECZNY = /javascript:|vbscript:|\bon[a-z]+\s*=/i;

/** Tekst bez znaczników i znaków sterujących, zwinięte odstępy; niebezpieczny lub pusty → `undefined`. */
export function czysty(surowy: string, maks: number): string | undefined {
  let t = dekoduj(surowy.replace(ZNACZNIKI, ' '));
  t = t.replace(ZNACZNIKI, ' ').replace(/[<>]/g, '');
  t = zamienSterujace(t);
  t = t.replace(/\s+/g, ' ').trim();
  if (t === '' || NIEBEZPIECZNY.test(t)) return undefined;
  return t.length > maks ? t.slice(0, maks).trimEnd() : t;
}

const IPV4 = /^\d{1,3}(?:\.\d{1,3}){3}$/;

/** Odnośnik do dokumentu: tylko https, host z nazwą (nie IP), bez danych logowania, ≤ 500 znaków. */
export function czystyUrl(surowy: string): string | undefined {
  const t = dekoduj(surowy).trim();
  if (t.length === 0 || t.length > 500 || zamienSterujace(t) !== t || /\s/.test(t))
    return undefined;
  let u: URL;
  try {
    u = new URL(t);
  } catch {
    return undefined;
  }
  const host = u.hostname;
  if (
    u.protocol !== 'https:' ||
    u.username !== '' ||
    u.password !== '' ||
    host === '' ||
    !host.includes('.') ||
    host.startsWith('[') ||
    IPV4.test(host) ||
    /^(?:\d+|0x[0-9a-f]+)$/i.test(host.split('.').pop() ?? '')
  ) {
    return undefined;
  }
  return u.toString();
}

/** Data „RRRR-MM-DD” albo „DD.MM.RRRR” → ISO; inaczej `undefined`. */
export function czystaData(surowa: string): string | undefined {
  const t = czysty(surowa, 20) ?? '';
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(t) ?? /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(t);
  if (m === null) return undefined;
  const [rok, mies, dzien] = t.includes('.') ? [m[3], m[2], m[1]] : [m[1], m[2], m[3]];
  const d = new Date(`${rok}-${mies}-${dzien}T00:00:00Z`);
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== `${rok}-${mies}-${dzien}`
    ? undefined
    : `${rok}-${mies}-${dzien}`;
}

function normalizujKlucz(k: string): string {
  return (czysty(k, 80) ?? '')
    .toLowerCase()
    .replace(/ł/g, 'l')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '');
}

interface Para {
  klucz: string;
  wartosc: string;
  /** Odnośnik z komórki HTML (`<a href>`), gdy był. */
  href?: string;
}
/** Grupa par = jeden plan (lub jego część); `warstwa` — nazwa warstwy w odpowiedzi MapServer. */
interface Grupa {
  pary: Para[];
  warstwa?: string;
}

const HREF = /<a\b[^<>]*?\bhref\s*=\s*(?:"([^"]*)"|'([^']*)')/i;

function grupyHtml(html: string): Grupa[] {
  const bez = html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, ' ')
    .replace(/<(?:script|style)\b[\s\S]*$/i, ' ');
  const grupy: Grupa[] = [];
  let biezaca: Grupa | undefined;
  let warstwa: string | undefined;
  let naglowki: string[] | undefined;
  const nowa = (): Grupa => {
    const g: Grupa = warstwa === undefined ? { pary: [] } : { pary: [], warstwa };
    grupy.push(g);
    return g;
  };
  for (const m of bez.matchAll(/(<table\b)|<tr\b[^>]*>([\s\S]*?)<\/tr\s*>/gi)) {
    if (m[1] !== undefined) {
      biezaca = nowa();
      naglowki = undefined;
      continue;
    }
    const komorki = [...(m[2] ?? '').matchAll(/<(t[hd])\b[^>]*>([\s\S]*?)<\/\1\s*>/gi)];
    const tresci = komorki.map((k) => k[2] ?? '');
    if (komorki.length >= 3 && komorki.every((k) => (k[1] ?? '').toLowerCase() === 'th')) {
      // Tabela kolumnowa (np. ArcGIS): wiersz nagłówków, potem wiersze danych.
      naglowki = tresci;
      continue;
    }
    if (komorki.length >= 3 && naglowki?.length === komorki.length) {
      // Każdy wiersz danych to osobny plan.
      const g = nowa();
      tresci.forEach((t, i) => g.pary.push(paraZKomorki(naglowki?.[i] ?? '', t)));
      continue;
    }
    const k0 = tresci[0];
    const k1 = tresci[1];
    if (komorki.length !== 2 || k0 === undefined || k1 === undefined) continue;
    if (normalizujKlucz(k0) === 'layer') {
      warstwa = normalizujKlucz(k1);
      continue;
    }
    biezaca ??= nowa();
    biezaca.pary.push(paraZKomorki(k0, k1));
  }
  const znane = grupy.filter((g) => g.warstwa !== undefined);
  if (znane.length > 0) {
    // Odpowiedź z listą warstw (MapServer): tylko warstwy planu (`mpzp`, `mpzp_meta`), jako jeden plan.
    const pary = znane.filter((g) => /^mpzp/.test(g.warstwa ?? '')).flatMap((g) => g.pary);
    return pary.length > 0 ? [{ pary }] : [];
  }
  const dane = grupy.filter((g) => g.pary.length > 0);
  if (dane.length > 0) return dane;
  // Bez tabel: HTML jako tekst „klucz: wartość”.
  return grupyTekst(bez.replace(/<(?:br|\/p|\/div|\/li|\/tr)\b[^>]*>/gi, '\n'));
}

function paraZKomorki(klucz: string, wartosc: string): Para {
  const para: Para = { klucz, wartosc };
  const a = HREF.exec(wartosc);
  const href = a?.[1] ?? a?.[2];
  if (href !== undefined) para.href = href;
  return para;
}

function grupyTekst(tekst: string): Grupa[] {
  const grupy: Grupa[] = [];
  let g: Grupa = { pary: [] };
  for (const linia of tekst.split(/\r?\n/)) {
    if (linia.trim() === '') {
      if (g.pary.length > 0) grupy.push(g);
      g = { pary: [] };
      continue;
    }
    const m = /^([^:=]{1,80})[:=]\s*(.*)$/.exec(linia.replace(ZNACZNIKI, ' ').trim());
    if (m !== null) g.pary.push({ klucz: m[1] ?? '', wartosc: m[2] ?? '' });
  }
  if (g.pary.length > 0) grupy.push(g);
  return grupy;
}

const LISC_XML = /<(?:[\w.-]+:)?([\w.-]+)\b[^<>]*>([^<>]*)<\/(?:[\w.-]+:)?\1\s*>/g;

function grupyXml(xml: string): Grupa[] {
  const bez = xml
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, (_m, c: string) =>
      c.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'),
    );
  // Odpowiedzi z wierszami (`<ROW>`): każdy wiersz to osobny plan.
  const wiersze = bez.split(/<row\b[^>]*>/i);
  const zrodla = wiersze.length > 1 ? wiersze.slice(1) : [bez];
  const grupy: Grupa[] = [];
  for (const z of zrodla) {
    const pary: Para[] = [];
    for (const m of z.matchAll(LISC_XML)) pary.push({ klucz: m[1] ?? '', wartosc: m[2] ?? '' });
    if (pary.length > 0) grupy.push({ pary });
  }
  return grupy;
}

const PUSTE = /^(?:null|nil|brak|nie dotyczy|-+)$/i;

/** Pary → plany; powtórzone pole o tym samym priorytecie i innej wartości zaczyna nowy plan. */
function planyZGrup(grupy: Grupa[]): PlanMpzp[] {
  const wynik: Map<Pole, { w: string; p: number }>[] = [];
  for (const g of grupy) {
    let biezacy = new Map<Pole, { w: string; p: number }>();
    const zamknij = () => {
      if (biezacy.size > 0) wynik.push(biezacy);
      biezacy = new Map();
    };
    const ustaw = (pole: Pole, w: string, p: number) => {
      const stare = biezacy.get(pole);
      if (stare !== undefined) {
        if (p > stare.p) {
          biezacy.set(pole, { w, p });
          return;
        }
        if (p < stare.p || stare.w === w) return;
        zamknij();
      }
      biezacy.set(pole, { w, p });
    };
    for (const para of g.pary) {
      const wpis = KLUCZE.get(normalizujKlucz(para.klucz));
      if (wpis === undefined) continue;
      const [pole, priorytet] = wpis;
      let wartosc: string | undefined;
      if (pole === 'url') wartosc = czystyUrl(para.href ?? para.wartosc.replace(ZNACZNIKI, ''));
      else if (pole === 'data') wartosc = czystaData(para.wartosc);
      else wartosc = czysty(para.wartosc, LIMITY.get(pole) ?? 100);
      if (wartosc !== undefined && PUSTE.test(wartosc)) wartosc = undefined;
      // Odnośnik przy numerze uchwały (komórka z <a>), gdy nie ma osobnego pola.
      if (pole === 'numer' && para.href !== undefined) {
        const u = czystyUrl(para.href);
        if (u !== undefined && !biezacy.has('url')) ustaw('url', u, 0);
      }
      if (wartosc !== undefined) ustaw(pole, wartosc, priorytet);
    }
    zamknij();
  }
  const plany: PlanMpzp[] = [];
  const widziane = new Set<string>();
  for (const m of wynik) {
    if (!m.has('symbol') && !m.has('przeznaczenie') && !m.has('numer')) continue;
    const plan: PlanMpzp = {};
    const symbol = m.get('symbol')?.w;
    const przeznaczenie = m.get('przeznaczenie')?.w;
    const gmina = m.get('gmina')?.w;
    if (symbol !== undefined) plan.symbol = symbol;
    if (przeznaczenie !== undefined) plan.przeznaczenie = przeznaczenie;
    const uchwala: NonNullable<PlanMpzp['uchwala']> = {};
    const numer = m.get('numer')?.w;
    const data = m.get('data')?.w;
    const url = m.get('url')?.w;
    if (numer !== undefined) uchwala.numer = numer;
    if (data !== undefined) uchwala.data = data;
    if (url !== undefined) uchwala.url = url;
    if (Object.keys(uchwala).length > 0) plan.uchwala = uchwala;
    if (gmina !== undefined) plan.gmina = gmina;
    // Usługa często powtarza ten sam plan (warstwy w kilku skalach) — duplikaty usuwamy.
    const klucz = JSON.stringify(plan);
    if (widziane.has(klucz)) continue;
    widziane.add(klucz);
    plany.push(plan);
  }
  if (plany.length > 1) for (const p of plany) p.uwaga = UWAGA_KILKA_PLANOW;
  return plany;
}

/** `typ` = typ treści bez parametrów (małe litery). Pusta lista = brak planu. */
export function parsujInfo(tresc: string, typ: string): PlanMpzp[] {
  const grupy =
    typ === 'text/html'
      ? grupyHtml(tresc)
      : typ === 'text/plain'
        ? grupyTekst(tresc)
        : grupyXml(tresc);
  return planyZGrup(grupy);
}
