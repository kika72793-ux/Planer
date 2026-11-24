#!/usr/bin/env python3
"""Niezależny rachunek wzorca etapu 11 `geoportal-dzialka` (E11-09, ADR-045) — NIE używa kodu aplikacji
ani wyników innych skryptów (kafle-licz.py, mozaika-licz.py, teren-licz.py są tylko wzorem; reguły
liczone tu od nowa z opisu w ADR-045 i PLAN-V2).

Wejście: fikstura capabilities `tests/fikstury/gis/orto-capabilities.xml` (PRAWDZIWE nagranie GUGiK, E11-08), `dane/gis/zrodla.json`
(teksty atrybucji) i definicja działki „z ULDK” niżej: czworokąt (trapez) z `origin2180`, dom, taras, dwa
drzewa i ogrodzenie. Teren NMT to powierzchnia analityczna (stok 6 % w dół na północ + garb stożkowy 1,2 m
o promieniu 6 m), liczona dokładnie (Fraction / Decimal), wysokości w mm całkowitych, połówki od zera.

Wyjścia (potem `npx prettier --write` obu plików):
  tests/wzorcowe/geoportal-dzialka.planer.json      — projekt (schemat 16; bez danych geoportalu)
  tests/wzorcowe/geoportal-dzialka.geoportal.json   — oczekiwane: spis kafli i mozaika (poziom, piksele,
      położenie znaczników), siatka NMT i bloki zapytań, warstwice, różnica wysokości, spadki,
      posadowienie i baza sceny, odczyt planu (punkt, zapytanie, tekst formularza), pomiary, atrybucje PDF.
Uruchomienie: python3 -I tests/wzorcowe/geoportal-licz.py
"""
import json, math, os
import xml.etree.ElementTree as ET
from decimal import Decimal as D, getcontext, ROUND_HALF_UP
from fractions import Fraction as F

getcontext().prec = 60
K = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(K))

# ---------------------------------------------------------------- definicja działki
ORIGIN = (637928125, 487123456)
NORTH = 1250  # setne stopnia: kąt od osi +y do północy geograficznej
BOUNDARY = [(0, 0), (32000, 0), (30000, 38000), (2000, 38000)]
DOM = [(8000, 10000), (16000, 10000), (16000, 18000), (8000, 18000)]
TARAS = [(8000, 19000), (12000, 19000), (12000, 22000), (8000, 22000)]
DATA_POBRANIA = '2026-11-12'
SPADEK_PROC_NA_M = 60     # mm na 1 m (6 %)
GARB = (637944000, 487142000, 1200, 6000)  # środek E, N (mm 2180), wysokość (mm), promień (mm)
N_REF = 487110000

PROJEKT = {
    'schemaVersion': 16,
    'units': 'mm',
    'site': {
        'source': 'uldk', 'parcelId': '146501_8.0101.123/4', 'origin2180': list(ORIGIN),
        'boundary': [list(p) for p in BOUNDARY], 'north': NORTH, 'road': {'edge': 0},
        'rules': {'preset': 'WT-2024', 'overrides': {}},
    },
    'objects': [
        {'id': 'dom-1', 'type': 'house', 'pos': [8000, 10000], 'rot': 0, 'size': [8000, 8000], 'height': 2800,
         'roof': {'type': 'gable', 'ridge': 'x', 'pitch': 3500, 'overhang': 500, 'windows': []},
         'walls': [{'side': 0, 'openings': [{'id': 'drzwi-1', 'kind': 'door', 'at': 3000, 'width': 1000, 'height': 2100,
                                             'sill': 0, 'floor': 'dom-1-parter'}]}],
         'wallThickness': 400,
         'floors': [{'id': 'dom-1-parter', 'name': 'Parter', 'kind': 'ground', 'height': 2500, 'slab': 300,
                     'rooms': [], 'stairs': [], 'furniture': []}]},
        {'id': 'taras-1', 'type': 'terrace', 'pos': [8000, 19000], 'rot': 0, 'size': [4000, 3000], 'elevation': 0},
        {'id': 'drzewo-1', 'type': 'tree', 'pos': [4000, 30000], 'rot': 0, 'size': [4000, 4000], 'kind': 'deciduous', 'height': 6000},
        {'id': 'drzewo-2', 'type': 'tree', 'pos': [24000, 8000], 'rot': 0, 'size': [3000, 3000], 'kind': 'conifer', 'height': 9000},
        {'id': 'ogrodzenie-1', 'type': 'fence', 'points': [[0, 0], [32000, 0], [30000, 38000], [2000, 38000], [0, 0]],
         'height': 1500, 'gates': [{'id': 'brama-1', 'kind': 'gate', 'at': 10000, 'width': 4000}]},
    ],
    'dimensions': [],
    'history': [],
}


def zaokr(x):
    """połówki od zera -> int (bez -0)"""
    x = F(x)
    m = (abs(x) + F(1, 2)).__floor__()
    return int(m if x >= 0 else -m)


def liczba(d):
    return int(d) if d == d.to_integral_value() else float(d)


# ---------------------------------------------------------------- kafle i mozaika (capabilities)
NS = {'w': 'http://www.opengis.net/wmts/1.0', 'ows': 'http://www.opengis.net/ows/1.1'}
drzewo = ET.parse(os.path.join(ROOT, 'tests', 'fikstury', 'gis', 'orto-capabilities.xml'))
zestaw = next(s for s in drzewo.getroot().iterfind('.//w:TileMatrixSet', NS)
              if s.findtext('ows:Identifier', namespaces=NS) == 'EPSG:2180')
M = []
for m in zestaw.iterfind('w:TileMatrix', NS):
    polnoc, wschod = m.findtext('w:TopLeftCorner', namespaces=NS).split()
    M.append({'piksel': D(m.findtext('w:ScaleDenominator', namespaces=NS)) * D('0.28'),
              'px': int(m.findtext('w:TileWidth', namespaces=NS)),
              'lewy': int(D(wschod) * 1000), 'gora': int(D(polnoc) * 1000),
              'w': int(m.findtext('w:MatrixWidth', namespaces=NS)),
              'h': int(m.findtext('w:MatrixHeight', namespaces=NS))})


def w_dol(a, k): return a - (a % k)
def w_gore(a, k): return -w_dol(-a, k)


def obszar(margines, krok):
    xs = [p[0] + ORIGIN[0] for p in BOUNDARY]
    ys = [p[1] + ORIGIN[1] for p in BOUNDARY]
    return (w_dol(min(xs) - margines, krok), w_dol(min(ys) - margines, krok),
            w_gore(max(xs) + margines, krok), w_gore(max(ys) + margines, krok))


def kafle_poziomu(ob, poziom):
    m = M[poziom]
    span = m['piksel'] * m['px']
    k0 = math.floor((D(ob[0]) - m['lewy']) / span)
    k1 = max(k0, math.ceil((D(ob[2]) - m['lewy']) / span) - 1)
    w0 = math.floor((D(m['gora']) - ob[3]) / span)
    w1 = max(w0, math.ceil((D(m['gora']) - ob[1]) / span) - 1)
    k0, k1 = max(k0, 0), min(k1, m['w'] - 1)
    w0, w1 = max(w0, 0), min(w1, m['h'] - 1)
    if k0 > k1 or w0 > w1:
        return None
    if (k1 - k0 + 1) * (w1 - w0 + 1) > 400:
        return 'duzo'
    return w0, w1, k0, k1, span


def mozaika(maks_piksel, margines):
    ob = obszar(margines, 2000)
    poziom = next((i for i, m in enumerate(M) if m['piksel'] <= maks_piksel), len(M) - 1)
    while poziom >= 0:
        r = kafle_poziomu(ob, poziom)
        if r is None:
            raise SystemExit('obszar poza macierzą')
        if r != 'duzo':
            w0, w1, k0, k1, span = r
            m = M[poziom]
            ik, iw = k1 - k0 + 1, w1 - w0 + 1
            if ik * m['px'] <= 4096 and iw * m['px'] <= 4096:
                return {
                    'obszar2180': list(ob), 'poziom': poziom, 'mmNaPx': liczba(m['piksel']),
                    'kafle': [[w, k] for w in range(w0, w1 + 1) for k in range(k0, k1 + 1)],
                    'szerokoscPx': ik * m['px'], 'wysokoscPx': iw * m['px'],
                    'prostokat': {'x': liczba(m['lewy'] + k0 * span - ORIGIN[0]),
                                  'y': liczba(m['gora'] - w0 * span - ORIGIN[1]),
                                  'szerokosc': liczba(ik * span), 'wysokosc': liczba(iw * span)},
                    '_span': span, '_lewy': m['lewy'], '_gora': m['gora'], '_px': m['px'],
                }
        poziom -= 1
    raise SystemExit('za duża')


def znacznik(moz, p):
    """położenie punktu lokalnego w mozaice: piksel (Decimal -> 6 miejsc), kafel i piksel w kaflu"""
    pr = moz['prostokat']
    px = (D(p[0]) - D(pr['x'])) * moz['szerokoscPx'] / D(pr['szerokosc'])
    py = (D(pr['y']) - D(p[1])) * moz['wysokoscPx'] / D(pr['wysokosc'])
    e, n = p[0] + ORIGIN[0], p[1] + ORIGIN[1]
    k = math.floor((D(e) - moz['_lewy']) / moz['_span'])
    w = math.floor((D(moz['_gora']) - n) / moz['_span'])
    q = lambda d: float(d.quantize(D('0.000001')))
    return {'lokalne': list(p), 'pikselX': q(px), 'pikselY': q(py), 'kafel': [w, k]}


roboczy = mozaika(250, 20000)
przeglad = mozaika(1000, 100000)
znaczniki = [znacznik(roboczy, p) for p in BOUNDARY + DOM + [(16000, 19000)]]
spis = {'roboczy': {k: v for k, v in roboczy.items() if not k.startswith('_')},
        'przeglad': {k: v for k, v in przeglad.items() if not k.startswith('_')},
        'znacznikiRoboczy': znaczniki}

# ---------------------------------------------------------------- NMT: siatka, bloki, powierzchnia
ob_nmt = obszar(20000, 1000)
E0, N0 = ob_nmt[0], ob_nmt[1]
KOL, WIE = (ob_nmt[2] - E0) // 1000 + 1, (ob_nmt[3] - N0) // 1000 + 1
assert KOL * WIE <= 10000


def bump(e, n):
    r = (D((e - GARB[0]) ** 2 + (n - GARB[1]) ** 2)).sqrt()
    v = D(GARB[2]) - r * D(GARB[2]) / D(GARB[3])
    return max(0, int(v.quantize(D(1), rounding=ROUND_HALF_UP)))


def wys_wezla(e, n):
    return 150000 - SPADEK_PROC_NA_M * ((n - N_REF) // 1000) + bump(e, n)


H = [wys_wezla(E0 + i * 1000, N0 + j * 1000) for j in range(WIE) for i in range(KOL)]
S = {'e0': E0, 'n0': N0, 'k': 1000, 'kol': KOL, 'wie': WIE, 'h': H}
BOK = 50 * 1000
bloki = [[e, n] for n in range(w_dol(N0, BOK), N0 + (WIE - 1) * 1000 + 1, BOK)
         for e in range(w_dol(E0, BOK), E0 + (KOL - 1) * 1000 + 1, BOK)]
probki_powierzchni = [{'e': e, 'n': n, 'h': wys_wezla(e, n)} for e, n in [
    (E0, N0), (637944000, 487142000), (637945000, 487142000), (637944000, 487146000), (637950000, 487150000),
    (637980000, 487181000), (637944000, 487143000), (637941000, 487139000)]]


def Hn(i, j): return H[j * KOL + i]


def wysokosc(e, n):
    k = 1000
    if not (E0 <= e <= E0 + (KOL - 1) * k and N0 <= n <= N0 + (WIE - 1) * k):
        return None
    i = min((F(e - E0, k)).__floor__(), KOL - 2)
    j = min((F(n - N0, k)).__floor__(), WIE - 2)
    tx, ty = F(e - (E0 + i * k), k), F(n - (N0 + j * k), k)
    return zaokr((1 - tx) * (1 - ty) * Hn(i, j) + tx * (1 - ty) * Hn(i + 1, j)
                 + (1 - tx) * ty * Hn(i, j + 1) + tx * ty * Hn(i + 1, j + 1))


def w_poligonie(px, py, poly):
    """brzeg włącznie, arytmetyka wymierna"""
    n = len(poly)
    for a in range(n):
        (x1, y1), (x2, y2) = poly[a], poly[(a + 1) % n]
        if (x2 - x1) * (py - y1) - (y2 - y1) * (px - x1) == 0 and min(x1, x2) <= px <= max(x1, x2) and min(y1, y2) <= py <= max(y1, y2):
            return True
    w = False
    for a in range(n):
        (x1, y1), (x2, y2) = poly[a], poly[(a + 1) % n]
        if (y1 > py) != (y2 > py):
            if px < x1 + F(py - y1) * (x2 - x1) / (y2 - y1):
                w = not w
    return w


def na2180(poly): return [(x + ORIGIN[0], y + ORIGIN[1]) for x, y in poly]


# ---- warstwice
def interwal(r): return 250 if r <= 2000 else 500 if r <= 5000 else 1000 if r <= 20000 else 2000


def warstwice_poziomu(poziom):
    kraw, pkt = {}, {}

    def punkt(e):
        typ, i, j = e
        h0 = Hn(i, j)
        h1 = Hn(i + 1, j) if typ == 'h' else Hn(i, j + 1)
        t = F(poziom - h0, h1 - h0)
        if typ == 'h':
            return (zaokr(F(E0 - ORIGIN[0] + i * 1000) + t * 1000), N0 - ORIGIN[1] + j * 1000)
        return (E0 - ORIGIN[0] + i * 1000, zaokr(F(N0 - ORIGIN[1] + j * 1000) + t * 1000))

    def lacz(a, b):
        kraw.setdefault(a, []).append(b)
        kraw.setdefault(b, []).append(a)

    for j in range(WIE - 1):
        for i in range(KOL - 1):
            c = [Hn(i, j), Hn(i + 1, j), Hn(i + 1, j + 1), Hn(i, j + 1)]  # SW, SE, NE, NW
            wys = [v >= poziom for v in c]
            e = [('h', i, j), ('v', i + 1, j), ('h', i, j + 1), ('v', i, j)]  # dół, prawo, góra, lewo
            cross = [m for m in range(4) if wys[m] != wys[(m + 1) % 4]]
            if len(cross) == 2:
                lacz(e[cross[0]], e[cross[1]])
            elif len(cross) == 4:
                srodek_wysoki = sum(c) >= 4 * poziom
                for m in range(4):
                    if wys[m] == (not srodek_wysoki):
                        lacz(e[(m - 1) % 4], e[m])
    for e in kraw:
        pkt[e] = punkt(e)
    odw, otw, zam = set(), 0, 0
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


mn, mx = min(H), max(H)
IW = interwal(mx - mn)
linie = []
for kk in range(-(-mn // IW), mx // IW + 1):
    poziom = kk * IW
    p, dl, otw, zam = warstwice_poziomu(poziom)
    if p:
        linie.append({'poziomMm': poziom, 'pogrubiona': kk % 5 == 0, 'punkty': p, 'dlugosc': round(dl, 6),
                      'otwarte': otw, 'zamkniete': zam})

# ---- różnica wysokości, spadek, posadowienie
G = na2180(BOUNDARY)


def wezly_w(poly):
    for j in range(WIE):
        for i in range(KOL):
            if w_poligonie(E0 + i * 1000, N0 + j * 1000, poly):
                yield i, j


proby = [wysokosc(x, y) for x, y in G] + [Hn(i, j) for i, j in wezly_w(G)]
roznica = {'minMm': min(proby), 'maxMm': max(proby), 'roznicaMm': max(proby) - min(proby),
           'probek': len(proby), 'brakujacych': 0}


def roznica_pod(poly):
    p2180 = na2180(poly)
    v = [wysokosc(x, y) for x, y in p2180] + [Hn(i, j) for i, j in wezly_w(p2180)]
    return {'minMm': min(v), 'maxMm': max(v), 'roznicaMm': max(v) - min(v), 'probek': len(v)}


def kat(gx, gy):
    if gx == 0 and gy == 0:
        return None, None
    st = math.degrees(math.atan2(-gx, -gy))
    return zaokr(F(st * 100)) % 36000, zaokr(F(st * 100 - NORTH)) % 36000


def spadek():
    poly2 = [(2 * x, 2 * y) for x, y in G]
    suma, sx_t, sy_t, n, maks, mxx, myy = D(0), 0, 0, 0, D(-1), 0, 0
    for j in range(WIE - 1):
        for i in range(KOL - 1):
            if not w_poligonie(2 * E0 + (2 * i + 1) * 1000, 2 * N0 + (2 * j + 1) * 1000, poly2):
                continue
            c = [Hn(i, j), Hn(i + 1, j), Hn(i, j + 1), Hn(i + 1, j + 1)]
            sx, sy = c[1] + c[3] - c[0] - c[2], c[2] + c[3] - c[0] - c[1]
            m = D(sx * sx + sy * sy).sqrt()
            suma += m; sx_t += sx; sy_t += sy; n += 1
            if m > maks:
                maks, mxx, myy = m, sx, sy
    setne = lambda m: int((m / 2000 * 10000).quantize(D(1), rounding=ROUND_HALF_UP))
    a, b = kat(sx_t, sy_t)
    c, _ = kat(mxx, myy)
    return {'sredniSetne': setne(D(sx_t * sx_t + sy_t * sy_t).sqrt() / n), 'najwiekszySetne': setne(maks), 'kierunekSiatkiSetne': a,
            'kierunekGeograficznySetne': b, 'kierunekNajwiekszegoSetne': c, 'komorek': n}


def posad(poly):
    p2180 = na2180(poly)
    m = max(wysokosc(x, y) for x, y in p2180)
    for i, j in wezly_w(p2180):
        m = max(m, Hn(i, j))
    return m


srodek_sceny = (round((0 + 32000) / 2), round((0 + 38000) / 2))
baza = wysokosc(srodek_sceny[0] + ORIGIN[0], srodek_sceny[1] + ORIGIN[1])
pos_dom, pos_taras = posad(DOM), posad(TARAS)
teren = {
    'siatka': {'e0Mm': E0, 'n0Mm': N0, 'krokMm': 1000, 'kolumny': KOL, 'wiersze': WIE},
    'bloki': bloki, 'probkiPowierzchni': probki_powierzchni,
    'zakres': {'minMm': mn, 'maxMm': mx}, 'interwalMm': IW, 'warstwice': linie,
    'roznica': roznica, 'spadek': spadek(),
    'roznicaPodDomem': roznica_pod(DOM), 'ostrzezeniePodDomem': roznica_pod(DOM)['roznicaMm'] >= 1000,
    'posadowienieDomuMm': pos_dom, 'posadowienieTarasuMm': pos_taras,
    'bazaScenyMm': baza, 'poziomDomuWzgledemBazyMm': pos_dom - baza, 'poziomTarasuWzgledemBazyMm': pos_taras - baza,
    'wysokoscPodSrodkiemMm': baza,
}

# ---------------------------------------------------------------- odczyt planu z mapy
a2 = cx = cy = F(0)
for i, (x0, y0) in enumerate(BOUNDARY):
    x1, y1 = BOUNDARY[(i + 1) % len(BOUNDARY)]
    kk = x0 * y1 - x1 * y0
    a2 += kk; cx += (x0 + x1) * kk; cy += (y0 + y1) * kk
punkt_odczytu = [zaokr(cx / (3 * a2)), zaokr(cy / (3 * a2))]
assert w_poligonie(punkt_odczytu[0], punkt_odczytu[1], BOUNDARY)
mm_na_tekst = lambda v: str((D(v) / 1000).quantize(D('0.001')))
plan = {
    'punktLokalny': punkt_odczytu,
    'punkt2180Mm': [punkt_odczytu[0] + ORIGIN[0], punkt_odczytu[1] + ORIGIN[1]],
    'zapytanie': 'usluga=mpzp-info&e=%s&n=%s' % (mm_na_tekst(punkt_odczytu[0] + ORIGIN[0]), mm_na_tekst(punkt_odczytu[1] + ORIGIN[1])),
    # fikstura mpzp-info-tabela.html: symbol 1MN, uchwała „Nr XII/34/2019” z 2019-03-28 (numer nie zaczyna się od „Uchwa…”)
    'fikstura': 'mpzp-info-tabela.html',
    'kind': 'MPZP', 'reference': 'Uchwała Nr XII/34/2019 — teren 1MN', 'date': '2019-03-28',
}

# ---------------------------------------------------------------- pomiar
def dl(a, b): return int(D((b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2).sqrt().quantize(D(1), rounding=ROUND_HALF_UP))


pole2 = sum(BOUNDARY[i][0] * BOUNDARY[(i + 1) % 4][1] - BOUNDARY[(i + 1) % 4][0] * BOUNDARY[i][1] for i in range(4))
# obwód: suma dokładnych długości, zaokrąglona RAZ na końcu (ADR-045), nie suma zaokrąglonych boków
obwod = int(sum(D((BOUNDARY[(i + 1) % 4][0] - BOUNDARY[i][0]) ** 2 + (BOUNDARY[(i + 1) % 4][1] - BOUNDARY[i][1]) ** 2).sqrt()
               for i in range(4)).quantize(D(1), rounding=ROUND_HALF_UP))
boki = [dl(BOUNDARY[i], BOUNDARY[(i + 1) % 4]) for i in range(4)]
pom_a, pom_b = (0, 0), (32100, 0)
roznica_setne = zaokr(F((dl(pom_a, pom_b) - boki[0]) * 10000, boki[0]))
pomiar = {
    'bokiMm': boki, 'obwodMm': obwod, 'poleMm2': abs(pole2) // 2,
    'odcinek': {'a': list(pom_a), 'b': list(pom_b), 'dlugoscMm': dl(pom_a, pom_b), 'bok': 0,
                'dlugoscBokuMm': boki[0], 'roznicaSetnePromila': roznica_setne,
                'tekst': 'Bok granicy 32,00 m; różnica +0,%02d %%' % roznica_setne},
}

# ---------------------------------------------------------------- PDF: atrybucje z danych
zrodla = json.load(open(os.path.join(ROOT, 'dane', 'gis', 'zrodla.json'), encoding='utf8'))
atr = {z['id']: z['atrybucja'].replace('{dataPobrania}', DATA_POBRANIA) for z in zrodla['zrodla']}
pdf = {'dataPobrania': DATA_POBRANIA, 'atrybucje': [atr['orto'], atr['nmt']], 'tylkoZdjecie': [atr['orto']],
       'tylkoTeren': [atr['nmt']]}

# liczba zapytań pełnego pobrania (zdjęcie roboczy + teren)
zapytania = {'kafle': len(roboczy['kafle']), 'bloki': len(bloki)}

wynik = {
    'opis': 'Wzorzec z geoportal-licz.py (Fraction/Decimal, bez kodu aplikacji) na fiksturze capabilities. '
            'PRZYKŁADOWY — dane syntetyczne: stok 6 % w dół na północ + garb 1,2 m (promień 6 m).',
    'origin2180': list(ORIGIN), 'north': NORTH, 'boundary': [list(p) for p in BOUNDARY],
    'obrysDomu': [list(p) for p in DOM], 'obrysTarasu': [list(p) for p in TARAS],
    'powierzchnia': {'opis': 'h = 150000 − 60·((N − N_REF)/1000) + garb; N_REF = 487110000', 'nRef': N_REF,
                     'spadekMmNa1m': SPADEK_PROC_NA_M, 'garb': {'e': GARB[0], 'n': GARB[1], 'wysokosc': GARB[2], 'promien': GARB[3]}},
    'zdjecie': spis, 'teren': teren, 'planZMapy': plan, 'pomiar': pomiar, 'pdf': pdf, 'zapytania': zapytania,
}
with open(os.path.join(K, 'geoportal-dzialka.geoportal.json'), 'w', encoding='utf8') as f:
    json.dump(wynik, f, ensure_ascii=False, indent=1)
    f.write('\n')
with open(os.path.join(K, 'geoportal-dzialka.planer.json'), 'w', encoding='utf8') as f:
    json.dump(PROJEKT, f, ensure_ascii=False, indent=1)
    f.write('\n')
