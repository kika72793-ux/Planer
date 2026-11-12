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

const KLUCZE: ReadonlyMap<string, Pole> = new Map([
  ['symbol', 'symbol'],
  ['symbol_terenu', 'symbol'],
  ['oznaczenie', 'symbol'],
  ['oznaczenie_terenu', 'symbol'],
  ['przeznaczenie', 'przeznaczenie'],
  ['przeznaczenie_terenu', 'przeznaczenie'],
  ['uchwala', 'numer'],
  ['numer_uchwaly', 'numer'],
  ['uchwala_numer', 'numer'],
  ['numer_aktu', 'numer'],
  ['data_uchwaly', 'data'],
  ['data_uchwalenia', 'data'],
  ['data_aktu', 'data'],
  ['data', 'data'],
  ['url', 'url'],
  ['link', 'url'],
  ['odnosnik', 'url'],
  ['link_do_dokumentu', 'url'],
  ['gmina', 'gmina'],
  ['nazwa_gminy', 'gmina'],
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
type Grupa = Para[];

const HREF = /<a\b[^<>]*?\bhref\s*=\s*(?:"([^"]*)"|'([^']*)')/i;

function grupyHtml(html: string): Grupa[] {
  const bez = html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, ' ')
    .replace(/<(?:script|style)\b[\s\S]*$/i, ' ');
  const grupy: Grupa[] = [];
  for (const tabela of bez.split(/<table\b/i).slice(1)) {
    const g: Grupa = [];
    for (const w of tabela.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr\s*>/gi)) {
      const komorki = [...(w[1] ?? '').matchAll(/<t[hd]\b[^>]*>([\s\S]*?)<\/t[hd]\s*>/gi)];
      const k0 = komorki[0]?.[1];
      const k1 = komorki[1]?.[1];
      if (k0 === undefined || k1 === undefined) continue;
      const a = HREF.exec(k1);
      const para: Para = { klucz: k0, wartosc: k1 };
      const href = a?.[1] ?? a?.[2];
      if (href !== undefined) para.href = href;
      g.push(para);
    }
    if (g.length > 0) grupy.push(g);
  }
  if (grupy.length > 0) return grupy;
  // Bez tabel: HTML jako tekst „klucz: wartość”.
  return grupyTekst(bez.replace(/<(?:br|\/p|\/div|\/li|\/tr)\b[^>]*>/gi, '\n'));
}

function grupyTekst(tekst: string): Grupa[] {
  const grupy: Grupa[] = [];
  let g: Grupa = [];
  for (const linia of tekst.split(/\r?\n/)) {
    if (linia.trim() === '') {
      if (g.length > 0) grupy.push(g);
      g = [];
      continue;
    }
    const m = /^([^:=]{1,80})[:=]\s*(.*)$/.exec(linia.replace(ZNACZNIKI, ' ').trim());
    if (m !== null) g.push({ klucz: m[1] ?? '', wartosc: m[2] ?? '' });
  }
  if (g.length > 0) grupy.push(g);
  return grupy;
}

function grupyXml(xml: string): Grupa[] {
  const bez = xml
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, (_m, c: string) =>
      c.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'),
    );
  const g: Grupa = [];
  for (const m of bez.matchAll(/<(?:[\w.-]+:)?([\w.-]+)\b[^<>]*>([^<>]*)<\/(?:[\w.-]+:)?\1\s*>/g)) {
    g.push({ klucz: m[1] ?? '', wartosc: m[2] ?? '' });
  }
  return g.length > 0 ? [g] : [];
}

/** Para → plany; powtórzone pole w grupie zaczyna nowy plan. */
function planyZGrup(grupy: Grupa[]): PlanMpzp[] {
  const wynik: Map<Pole, string>[] = [];
  for (const g of grupy) {
    let biezacy = new Map<Pole, string>();
    const zamknij = () => {
      if (biezacy.size > 0) wynik.push(biezacy);
      biezacy = new Map();
    };
    for (const p of g) {
      const pole = KLUCZE.get(normalizujKlucz(p.klucz));
      if (pole === undefined) continue;
      let wartosc: string | undefined;
      if (pole === 'url') wartosc = czystyUrl(p.href ?? p.wartosc.replace(ZNACZNIKI, ''));
      else if (pole === 'data') wartosc = czystaData(p.wartosc);
      else wartosc = czysty(p.wartosc, LIMITY.get(pole) ?? 100);
      // Odnośnik przy numerze uchwały (komórka z <a>), gdy nie ma osobnego pola.
      if (pole === 'numer' && p.href !== undefined && !biezacy.has('url')) {
        const u = czystyUrl(p.href);
        if (u !== undefined) biezacy.set('url', u);
      }
      if (wartosc === undefined) continue;
      if (biezacy.has(pole)) zamknij();
      biezacy.set(pole, wartosc);
    }
    zamknij();
  }
  const plany: PlanMpzp[] = [];
  for (const m of wynik) {
    if (!m.has('symbol') && !m.has('przeznaczenie') && !m.has('numer')) continue;
    const plan: PlanMpzp = {};
    const symbol = m.get('symbol');
    const przeznaczenie = m.get('przeznaczenie');
    const gmina = m.get('gmina');
    if (symbol !== undefined) plan.symbol = symbol;
    if (przeznaczenie !== undefined) plan.przeznaczenie = przeznaczenie;
    const uchwala: NonNullable<PlanMpzp['uchwala']> = {};
    const numer = m.get('numer');
    const data = m.get('data');
    const url = m.get('url');
    if (numer !== undefined) uchwala.numer = numer;
    if (data !== undefined) uchwala.data = data;
    if (url !== undefined) uchwala.url = url;
    if (Object.keys(uchwala).length > 0) plan.uchwala = uchwala;
    if (gmina !== undefined) plan.gmina = gmina;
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
