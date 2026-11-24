#!/usr/bin/env python3
"""Niezależny rachunek terenu (E11-03a, ADR-045) — NIE używa kodu aplikacji.

Powierzchnie analityczne (płaszczyzna 5 % w 3 kierunkach, stożek, siodło, plateau na wysokości
warstwicy, wyspa braku danych, komórki siodłowe) i fikstury tekstowe `tests/fikstury/gis/nmt-*.txt`.
Arytmetyka wymierna (`Fraction`) i `Decimal`; kąty `math.atan2`. Wysokości w mm całkowitych.
Wyjście: tests/wzorcowe/gis.teren.json (potem npx prettier --write). Uruchomienie:
  python3 -I tests/wzorcowe/teren-licz.py

Reguły (ADR-045):
- siatka: węzły (i, j) w EPSG:2180: wschód e0 + i·k, północ n0 + j·k; wiersze od południa;
- wysokość w punkcie: dwuliniowo z węzłów komórki, zaokrąglenie połówek od zera RAZ; brak węzła
  o niezerowej wadze → null; poza siatką → null;
- interwał: różnica ≤ 2000 → 250; ≤ 5000 → 500; ≤ 20000 → 1000; więcej → 2000; poziomy = wielokrotności
  interwału w [min, max]; pogrubiona: poziom/interwał podzielne przez 5;
- warstwice: węzeł „wysoki”, gdy h ≥ poziom; komórki z brakiem węzła pomijane; siodło: średnia z czterech
  węzłów ≥ poziom → środek wysoki; punkt przecięcia krawędzi z interpolacji liniowej, lokalne mm
  (EPSG:2180 − origin2180) zaokrąglone raz; długość = suma odcinków między ZAOKRĄGLONYMI punktami;
- różnica wysokości: wierzchołki granicy (dwuliniowo) + węzły w granicy (brzeg włącznie); braki pomijane;
- spadek: komórki z 4 węzłami, środek w granicy (brzeg włącznie); gradient komórki z różnic centralnych;
  średni = MODUŁ ŚREDNIEGO gradientu (szum NMT się uśrednia; E11-09), kierunek z tego samego gradientu; w setnych procenta / setnych stopnia;
- posadowienie: max z wierzchołków obrysu i węzłów w obrysie; brak danych w próbce → null.
"""
import json, math, os
from decimal import Decimal as D, getcontext, ROUND_HALF_UP
from fractions import Fraction as F

getcontext().prec = 60
K = os.path.dirname(os.path.abspath(__file__))
FIKS = os.path.join(K, '..', 'fikstury', 'gis')


def zaokr(x):
    """połówki od zera, x: Fraction/int/Decimal -> int, bez -0"""
    x = F(x)
    m = (abs(x) + F(1, 2)).__floor__()
    return int(m if x >= 0 else -m)


def siatka(e0, n0, krok, kol, wie, h):
    return {'e0': e0, 'n0': n0, 'k': krok, 'kol': kol, 'wie': wie, 'h': h}


def H(s, i, j):
    return s['h'][j * s['kol'] + i]


def wysokosc(s, e, n):
    k = s['k']
    if not (s['e0'] <= e <= s['e0'] + (s['kol'] - 1) * k and s['n0'] <= n <= s['n0'] + (s['wie'] - 1) * k):
        return None
    i = min((F(e - s['e0'], k)).__floor__(), max(s['kol'] - 2, 0))
    j = min((F(n - s['n0'], k)).__floor__(), max(s['wie'] - 2, 0))
    tx = F(e - (s['e0'] + i * k), k)
    ty = F(n - (s['n0'] + j * k), k)
    wagi = {(0, 0): (1 - tx) * (1 - ty), (1, 0): tx * (1 - ty), (0, 1): (1 - tx) * ty, (1, 1): tx * ty}
    suma = F(0)
    for (di, dj), w in wagi.items():
        if w == 0:
            continue
        v = H(s, i + di, j + dj)
        if v is None:
            return None
        suma += w * v
    return zaokr(suma)


def w_poligonie(px, py, poly):
    """brzeg włącznie; arytmetyka wymierna (przecięcie jako Fraction)"""
    n = len(poly)
    for a in range(n):
        (x1, y1), (x2, y2) = poly[a], poly[(a + 1) % n]
        if (x2 - x1) * (py - y1) - (y2 - y1) * (px - x1) == 0 and min(x1, x2) <= px <= max(x1, x2) and min(y1, y2) <= py <= max(y1, y2):
            return True
    w = False
    for a in range(n):
        (x1, y1), (x2, y2) = poly[a], poly[(a + 1) % n]
        if (y1 > py) != (y2 > py):
            xp = x1 + F(py - y1) * (x2 - x1) / (y2 - y1)
            if px < xp:
                w = not w
    return w


def interwal(roznica):
    return 250 if roznica <= 2000 else 500 if roznica <= 5000 else 1000 if roznica <= 20000 else 2000


def warstwice_poziom(s, origin, poziom):
    """zwraca (punkty[], dlugosc, otwarte, zamkniete)"""
    k = s['k']
    kol, wie = s['kol'], s['wie']
    kraw = {}  # (typ, i, j) -> sasiedzi
    pkt = {}

    def punkt(e):
        typ, i, j = e
        h0 = H(s, i, j)
        h1 = H(s, i + 1, j) if typ == 'h' else H(s, i, j + 1)
        t = F(poziom - h0, h1 - h0)
        if typ == 'h':
            return (zaokr(F(s['e0'] - origin[0] + i * k) + t * k), s['n0'] - origin[1] + j * k)
        return (s['e0'] - origin[0] + i * k, zaokr(F(s['n0'] - origin[1] + j * k) + t * k))

    def lacz(a, b):
        kraw.setdefault(a, []).append(b)
        kraw.setdefault(b, []).append(a)

    for j in range(wie - 1):
        for i in range(kol - 1):
            c = [H(s, i, j), H(s, i + 1, j), H(s, i + 1, j + 1), H(s, i, j + 1)]  # SW, SE, NE, NW
            if any(v is None for v in c):
                continue
            wys = [v >= poziom for v in c]
            e = [('h', i, j), ('v', i + 1, j), ('h', i, j + 1), ('v', i, j)]  # dół, prawo, góra, lewo
            # krawędź m leży między narożnikami m i m+1; narożnik m sąsiaduje z krawędziami (m-1) i m
            cross = [m for m in range(4) if wys[m] != wys[(m + 1) % 4]]
            if len(cross) == 2:
                lacz(e[cross[0]], e[cross[1]])
            elif len(cross) == 4:
                srodek_wysoki = sum(c) >= 4 * poziom
                for m in range(4):
                    # odcinamy narożniki o wysokości przeciwnej do środka
                    if wys[m] == (not srodek_wysoki):
                        lacz(e[(m - 1) % 4], e[m])
    for e in kraw:
        pkt[e] = punkt(e)
    # składowe
    odw = set()
    otw = zam = 0
    for e in sorted(kraw):
        if e in odw:
            continue
        stos, skl = [e], []
        odw.add(e)
        while stos:
            x = stos.pop()
            skl.append(x)
            for y in kraw[x]:
                if y not in odw:
                    odw.add(y)
                    stos.append(y)
        if all(len(kraw[x]) == 2 for x in skl):
            zam += 1
        else:
            otw += 1
    dl = 0.0
    for a, nb in kraw.items():
        for b in nb:
            if a < b:
                dl += math.hypot(pkt[a][0] - pkt[b][0], pkt[a][1] - pkt[b][1])
    return sorted([list(p) for p in pkt.values()]), dl, otw, zam


def nodes_in(s, poly_2180):
    for j in range(s['wie']):
        for i in range(s['kol']):
            if w_poligonie(s['e0'] + i * s['k'], s['n0'] + j * s['k'], poly_2180):
                yield i, j


def roznica(s, poly):
    v, brak = [], 0
    for (x, y) in poly:
        h = wysokosc(s, x, y)
        (v.append(h) if h is not None else None)
        brak += h is None
    for i, j in nodes_in(s, poly):
        h = H(s, i, j)
        (v.append(h) if h is not None else None)
        brak += h is None
    if not v:
        return {'blad': True}
    return {'minMm': min(v), 'maxMm': max(v), 'roznicaMm': max(v) - min(v), 'probek': len(v), 'brakujacych': brak}


def kat(gx, gy, north):
    if gx == 0 and gy == 0:
        return None, None
    st = math.degrees(math.atan2(-gx, -gy))
    return zaokr(F(st * 100)) % 36000, zaokr(F(st * 100 - north)) % 36000


def spadek(s, poly, north):
    k = s['k']
    poly2 = [(2 * x, 2 * y) for x, y in poly]
    suma = D(0); sx_t = sy_t = 0; n = 0; maks = D(-1); mx = my = 0
    for j in range(s['wie'] - 1):
        for i in range(s['kol'] - 1):
            c = [H(s, i, j), H(s, i + 1, j), H(s, i, j + 1), H(s, i + 1, j + 1)]
            if any(v is None for v in c):
                continue
            if not w_poligonie(2 * s['e0'] + (2 * i + 1) * k, 2 * s['n0'] + (2 * j + 1) * k, poly2):
                continue
            sx = c[1] + c[3] - c[0] - c[2]
            sy = c[2] + c[3] - c[0] - c[1]
            m = D(sx * sx + sy * sy).sqrt()
            suma += m; sx_t += sx; sy_t += sy; n += 1
            if m > maks:
                maks, mx, my = m, sx, sy
    if n == 0:
        return {'blad': True}
    setne = lambda m: int((m / (2 * k) * 10000).quantize(D(1), rounding=ROUND_HALF_UP))
    a, b = kat(sx_t, sy_t, north)
    c, _ = kat(mx, my, north)
    return {'sredniSetne': setne(D(sx_t * sx_t + sy_t * sy_t).sqrt() / n), 'najwiekszySetne': setne(maks), 'kierunekSiatkiSetne': a,
            'kierunekGeograficznySetne': b, 'kierunekNajwiekszegoSetne': c, 'komorek': n}


def posad(s, poly):
    m = None
    for (x, y) in poly:
        h = wysokosc(s, x, y)
        if h is None:
            return {'blad': True}
        m = h if m is None else max(m, h)
    for i, j in nodes_in(s, poly):
        h = H(s, i, j)
        if h is None:
            return {'blad': True}
        m = max(m, h)
    return {'mm': m}


def przypadek(nazwa, s, origin, boundary, obrys, north=0, interwal_wymuszony=None, sondy=None):
    o = origin
    g2180 = [(x + o[0], y + o[1]) for x, y in boundary]
    ob2180 = [(x + o[0], y + o[1]) for x, y in obrys]
    wartosci = [v for v in s['h'] if v is not None]
    roz = max(wartosci) - min(wartosci)
    iw = interwal_wymuszony or interwal(roz)
    lw = []
    for kk in range(-(-min(wartosci) // iw), max(wartosci) // iw + 1):
        poziom = kk * iw
        p, dl, otw, zam = warstwice_poziom(s, o, poziom)
        if p:
            lw.append({'poziomMm': poziom, 'pogrubiona': kk % 5 == 0, 'punkty': p, 'dlugosc': round(dl, 6),
                       'otwarte': otw, 'zamkniete': zam})
    k = s['k']
    sondy = sondy or []
    sondy = sondy + [(s['e0'], s['n0']), (s['e0'] + (s['kol'] - 1) * k, s['n0'] + (s['wie'] - 1) * k),
                     (s['e0'] + k // 2, s['n0'] + k // 3), (s['e0'] + 3 * k // 7, s['n0'] + 5 * k // 7 + 1),
                     (s['e0'] - 1, s['n0']), (s['e0'], s['n0'] + (s['wie'] - 1) * k + 1),
                     (s['e0'] + (s['kol'] - 1) * k - 1, s['n0'] + (s['wie'] - 1) * k - 1),
                     (s['e0'] + k, s['n0'] + k), (s['e0'] + k + 1, s['n0'] + k + 1),
                     (s['e0'] + (s['kol'] // 2) * k + 123, s['n0'] + (s['wie'] // 2) * k + 456)]
    return {'nazwa': nazwa, 'e0Mm': s['e0'], 'n0Mm': s['n0'], 'krokMm': k, 'kolumny': s['kol'], 'wiersze': s['wie'],
            'h': s['h'], 'origin2180': list(o), 'boundary': [list(p) for p in boundary], 'obrys': [list(p) for p in obrys],
            'north': north, 'interwalMm': iw, 'interwalWymuszony': interwal_wymuszony is not None,
            'zakres': {'minMm': min(wartosci), 'maxMm': max(wartosci)},
            'sondy': [{'e': e, 'n': n, 'h': wysokosc(s, e, n)} for e, n in sondy],
            'warstwice': lw, 'roznica': roznica(s, g2180), 'spadek': spadek(s, g2180, north),
            'posadowienie': posad(s, ob2180)}


def z_tekstu(plik, krok):
    wpisy = []
    for t in open(os.path.join(FIKS, plik), encoding='utf8').read().strip().split(','):
        x, y, h = t.split()  # x = północ, y = wschód
        if h == '-9999':
            v = None
        else:
            mm = (D(h) * 1000)
            v = int(abs(mm).quantize(D(1), rounding=ROUND_HALF_UP)) * (1 if mm >= 0 else -1)
        wpisy.append((int(x) * 1000, int(y) * 1000, v))
    ns = sorted({w[0] for w in wpisy}); es = sorted({w[1] for w in wpisy})
    sl = {(n, e): v for n, e, v in wpisy}
    h = [sl[(n, e)] for n in ns for e in es]
    return siatka(es[0], ns[0], krok, len(es), len(ns), h)


O = (637928125, 487123456)
E0, N0, KOL, WIE = 637920000, 487110000, 41, 31
PROST = [(0, 0), (15000, 0), (15000, 10000), (0, 10000)]
TRAPEZ = [(0, 0), (15000, 0), (11000, 10000), (3000, 10000)]
OBRYS = [(3000, 2000), (8000, 2000), (8000, 6000), (3000, 6000)]


def z_funkcji(f, kol=KOL, wie=WIE):
    return siatka(E0, N0, 1000, kol, wie, [f(i, j) for j in range(wie) for i in range(kol)])


def pierw_zaokr(x):
    return int(D(x).sqrt().quantize(D(1), rounding=ROUND_HALF_UP))


prz = []
prz.append(przypadek('plaszczyzna-5-wschod', z_funkcji(lambda i, j: 100000 + 50 * i), O, PROST, OBRYS, north=350))
prz.append(przypadek('plaszczyzna-5-polnoc', z_funkcji(lambda i, j: 100000 + 50 * j), O, PROST, OBRYS, north=12000))
# płaszczyzna 5 % + deterministyczny szum ±50 mm (spadek średni ≈ nachylenie płaszczyzny)
szum = lambda i, j: (i * 7919 + j * 104729 + i * j * 31) % 101 - 50
prz.append(przypadek('plaszczyzna-5-szum-50mm', z_funkcji(lambda i, j: 100000 + 30 * i + 40 * j + szum(i, j)), O, PROST, OBRYS, north=0))
prz.append(przypadek('plaszczyzna-plaska-szum-50mm', z_funkcji(lambda i, j: 100000 + szum(i, j)), O, PROST, OBRYS, north=0))
prz.append(przypadek('plaszczyzna-5-ukos', z_funkcji(lambda i, j: 100000 + 30 * i + 40 * j), O, PROST, OBRYS, north=0))
prz.append(przypadek('stozek', z_funkcji(lambda i, j: 120000 - int((D(200) * D((i - 20) ** 2 + (j - 15) ** 2).sqrt()).quantize(D(1), rounding=ROUND_HALF_UP))), O, TRAPEZ, OBRYS, north=35000))
prz.append(przypadek('siodlo', z_funkcji(lambda i, j: 100000 + 5 * ((i - 20) ** 2 - (j - 15) ** 2)), O, PROST, OBRYS))
prz.append(przypadek('plateau-na-warstwicy', z_funkcji(lambda i, j: 100500 - 40 * max(0, max(abs(i - 20), abs(j - 15)) - 6)), O, PROST, OBRYS))
prz.append(przypadek('wyspa-braku', z_funkcji(lambda i, j: None if (17 <= i <= 23 and 12 <= j <= 18) else 100000 + 30 * i + 40 * j), O, PROST, OBRYS,
                     sondy=[(E0 + 17 * 1000 - 500, N0 + 15 * 1000), (E0 + 16 * 1000 + 500, N0 + 11 * 1000 + 500), (E0 + 20 * 1000, N0 + 15 * 1000)]))
prz.append(przypadek('wyspa-braku-poza-obrysem', z_funkcji(lambda i, j: None if (30 <= i <= 35 and 22 <= j <= 27) else 100000 + 30 * i + 40 * j), O, PROST, OBRYS))
# komórki siodłowe 2 × 2 węzły (interwał 1000)
sod_wys = siatka(E0, N0, 1000, 2, 2, [101000, 99500, 99500, 101000])   # SW=101000 SE=99500 NW=99500 NE=101000 → środek 100250
sod_nis = siatka(E0, N0, 1000, 2, 2, [100500, 99000, 99000, 100500])   # średnia 99750
BD = [(100, 100), (900, 100), (900, 900), (100, 900)]
o_sod = (E0, N0)
prz.append(przypadek('siodlo-komorka-srodek-wysoki', sod_wys, o_sod, BD, BD, interwal_wymuszony=1000))
prz.append(przypadek('siodlo-komorka-srodek-niski', sod_nis, o_sod, BD, BD, interwal_wymuszony=1000))
# fikstury tekstowe (x = północ, y = wschód; -9999 = brak)
for plik, krok, nazwa in [('nmt-plaszczyzna.txt', 2000, 'fikstura-plaszczyzna'), ('nmt-stozek.txt', 1000, 'fikstura-stozek'),
                          ('nmt-braki.txt', 1000, 'fikstura-braki'), ('nmt-zaokraglenie.txt', 1000, 'fikstura-zaokraglenie')]:
    s = z_tekstu(plik, krok)
    o = (s['e0'], s['n0'])
    szer, wys = (s['kol'] - 1) * krok, (s['wie'] - 1) * krok
    b = [(0, 0), (szer, 0), (szer, wys), (0, wys)] if szer > 0 and wys > 0 else [(0, 0), (max(szer, 1), 0), (max(szer, 1), 1)]
    prz.append(przypadek(nazwa, s, o, b, b, interwal_wymuszony=250 if nazwa == 'fikstura-zaokraglenie' else None))

with open(os.path.join(K, 'gis.teren.json'), 'w', encoding='utf8') as f:
    json.dump({'opis': 'Wzorzec z teren-licz.py (Fraction/Decimal, bez kodu aplikacji). PRZYKŁADOWY — dane syntetyczne.',
               'przypadki': prz}, f, ensure_ascii=False, indent=1)
    f.write('\n')
