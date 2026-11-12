#!/usr/bin/env python3
"""Niezależne obliczenie wzorca `gotowiec-na-dzialce` (E14-04, ADR-043) — BEZ kodu aplikacji.

Czyta tylko surowy plik układu dane/gotowce/uklady/pietrowy-4-sypialnie-garaz.planer.json oraz
tablicę wykończeń dane/wnetrza/wykonczenia.json (dane, nie kod), a zapisuje:
  * gotowiec-na-dzialce-przed.planer.json — działka trapezowa z drogą, MPZP (linie zabudowy i wskaźniki),
    istniejący garaż i dom do zastąpienia (1 kondygnacja, 1 ściana działowa, 2 nazwane pokoje, okno i drzwi);
  * gotowiec-na-dzialce.planer.json       — stan po wstawieniu układu piętrowego z odbiciem i obrotem
    (propozycja 1 → „R” → „Odbij” → „Zastąp dom”);
  * gotowiec-na-dzialce.ustawienie.json   — propozycje ustawienia (bez i z odbiciem) liczone siłowo;
  * gotowiec-na-dzialce.gotowce.json      — pos/rot, metraże pokoi, odległości od boków granicy, wskaźniki
    MPZP, linie zabudowy, przedmiar posadzek, liczby usuwane przy „Zastąp dom”.
Wszystko arytmetyką całkowitą (poza tangensem kąta dachu i odległością od skośnego boku — tam z
zaokrągleniem w dół do pełnego mm, jak odległości w interfejsie).

Reguły przekształcenia (ADR-043): odbicie względem osi x = (minX + maxX)/2 obwiedni układu → obrót
wokół środka obwiedni → przesunięcie. Wnętrze domu przy odbiciu (układ lokalny x → W − x): pokoje `at`,
schody (pos = obraz punktu (0, szerokość), rot = 18000 − rot, zakręt przeciwny), ściany zewnętrzne
(bok S→S, E↔W, N→N; otwór at → długość − at − szerokość; zawias start↔end), ściany działowe (punkty
w układzie działki; strona zawiasów swing left↔right).
Uruchomienie: python3 -I tests/wzorcowe/gotowiec-na-dzialce-licz.py ; potem npx prettier --write tests/wzorcowe/gotowiec-na-dzialce*.json
"""
import copy, json, math, os

KAT = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(KAT))
UKLAD = 'pietrowy-4-sypialnie-garaz'
GRUBOSC_DACHU = 200  # pokrycie nad kalenicą (jak w opisie wskaźników MPZP, ADR-030/ADR-014)

BOUNDARY = [[0, 0], [40000, 0], [34000, 32000], [6000, 32000]]  # obieg przeciwny do zegara, bok 0 = droga
GARAZ = {'id': 'garaz-1', 'type': 'garage', 'pos': [30000, 9000], 'rot': 0, 'size': [6000, 6000], 'height': 2800,
         'roof': {'type': 'flat', 'pitch': 0, 'overhang': 0, 'windows': []}, 'walls': []}
LOCAL = {'kind': 'MPZP', 'reference': 'Uchwała nr TEST/14/2026 (fikcyjna)', 'date': '2026-01-15',
         'maxCoverage': 1330, 'minBiological': 8700, 'maxIntensity': 6000, 'maxHeight': 8000,
         'minRoofPitch': 2000, 'maxRoofPitch': 4500,
         'buildingLines': [{'edge': 0, 'distance': 8000}, {'edge': 3, 'distance': 4000}]}
KROK = 500
KIERUNKI = [0, 9000, 18000, 27000]


# --------------------------------------------------------------------------------------------- geometria
def pt_seg(p, a, b):
    dx, dy = b[0] - a[0], b[1] - a[1]
    t = max(0, min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy)))
    return math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy)


def rect_min_dist_seg(r, a, b):
    cs = [(r[0], r[1]), (r[2], r[1]), (r[2], r[3]), (r[0], r[3])]
    d = [pt_seg(c, a, b) for c in cs]
    for q in (a, b):
        for i in range(4):
            d.append(pt_seg(q, cs[i], cs[(i + 1) % 4]))
    return min(d)


def w_dol(x):
    return math.floor(x + 1e-6)


def inside(p, poly):
    for i in range(len(poly)):
        a, b = poly[i], poly[(i + 1) % len(poly)]
        if (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) < 0:
            return False
    return True


def odleglosc_od_prostej(r, bok):
    """Najmniejsza odległość narożników prostokąta od PROSTEJ boku, w głąb działki (obieg przeciwny → lewa strona)."""
    a, b = BOUNDARY[bok], BOUNDARY[(bok + 1) % len(BOUNDARY)]
    ex, ey = b[0] - a[0], b[1] - a[1]
    dl = math.hypot(ex, ey)
    cs = [(r[0], r[1]), (r[2], r[1]), (r[2], r[3]), (r[0], r[3])]
    return min((ex * (c[1] - a[1]) - ey * (c[0] - a[0])) / dl for c in cs)


def odleglosci_od_bokow(r):
    return [w_dol(rect_min_dist_seg(r, BOUNDARY[i], BOUNDARY[(i + 1) % 4])) for i in range(4)]


# --------------------------------------------------------------------------------------------- przekształcenie
def uklad_obrotu(k, c2):
    """Obrót wokół środka obwiedni c2/2; t całkowite (przy nieparzystej sumie ±1 wg parzystości — nie występuje tu)."""
    a, b = c2
    q = k // 9000
    if q == 0:
        return (1, 0, (0, 0))
    cos, sin = {1: (0, 1), 2: (-1, 0), 3: (0, -1)}[q]
    if q == 2:
        return (cos, sin, (a, b))
    t2 = (a + b, b - a) if q == 1 else (a - b, a + b)
    assert t2[0] % 2 == 0 and t2[1] % 2 == 0, 'środek obwiedni o połówkowych współrzędnych — poza zakresem skryptu'
    return (cos, sin, (t2[0] // 2, t2[1] // 2))


class Przeksztalcenie:
    def __init__(self, bbox, odbicie, obrot, przesuniecie):
        minx, maxx, miny, maxy = bbox
        self.s = minx + maxx
        self.odbicie, self.k, self.d = odbicie, obrot, przesuniecie
        self.cos, self.sin, self.t = uklad_obrotu(obrot, (self.s, miny + maxy))

    def p(self, pt):
        x, y = pt
        qx = self.s - x if self.odbicie else x
        return [qx * self.cos - y * self.sin + self.t[0] + self.d[0], qx * self.sin + y * self.cos + self.t[1] + self.d[1]]


def narozniki_domu(o):
    w, d = o['size']
    px, py = o['pos']
    assert o['rot'] == 0 and 'outline' not in o
    return [(px, py), (px + w, py), (px + w, py + d), (px, py + d)]


def bbox_ukladu(obiekty):
    pts = [c for o in obiekty if o['type'] == 'house' for c in narozniki_domu(o)]
    xs, ys = [p[0] for p in pts], [p[1] for p in pts]
    return (min(xs), max(xs), min(ys), max(ys))


def zastosuj(uklad, odbicie, obrot, przes):
    """Obiekty układu po przekształceniu (wg reguł z nagłówka)."""
    bb = bbox_ukladu(uklad)
    z = Przeksztalcenie(bb, odbicie, obrot, przes)
    wynik = []
    for o in uklad:
        o = copy.deepcopy(o)
        if o['type'] == 'partition':
            o['points'] = [z.p(p) for p in o['points']]
            if odbicie:
                for dr in o['doors']:
                    if 'swing' in dr:
                        dr['swing'] = 'right' if dr['swing'] == 'left' else 'left'
        elif o['type'] == 'house':
            W, D = o['size']
            zrodlo = (o['pos'][0] + W, o['pos'][1]) if odbicie else tuple(o['pos'])
            o['pos'] = z.p(zrodlo)
            o['rot'] = ((-o['rot'] if odbicie else o['rot']) + obrot) % 36000
            if odbicie:
                dl = {0: W, 1: D, 2: W, 3: D}
                mapa = {0: 0, 1: 3, 2: 2, 3: 1}
                for s in o['walls']:
                    for ot in s['openings']:
                        ot['at'] = max(0, dl[s['side']] - ot['at'] - ot['width'])
                        if 'hinge' in ot:
                            ot['hinge'] = 'end' if ot['hinge'] == 'start' else 'start'
                    s['side'] = mapa[s['side']]
                for f in o['floors']:
                    for r in f['rooms']:
                        r['at'] = [W - r['at'][0], r['at'][1]]
                    for st in f['stairs']:
                        # obraz punktu (0, szerokość) układu schodów; rot = 18000 − rot; zakręt przeciwny
                        assert st['rot'] == 0
                        st['pos'] = [W - st['pos'][0], st['pos'][1] + st['width']]
                        st['rot'] = (18000 - st['rot']) % 36000
                        st['turn'] = 'left' if st['turn'] == 'right' else 'right'
            else:
                pass
            # punkty zaokrąglamy raz, na końcu
            o['pos'] = [round(o['pos'][0]), round(o['pos'][1])]
        wynik.append(o)
    for o in wynik:
        if o['type'] == 'partition':
            o['points'] = [[round(x), round(y)] for x, y in o['points']]
    return wynik


# --------------------------------------------------------------------------------------------- metraże (jak gotowce-licz)
def pas(p, q, gr):
    (x0, y0), (x1, y1) = p, q
    if x0 == x1:
        return (x0 - gr // 2, min(y0, y1), x0 + gr // 2, max(y0, y1))
    assert y0 == y1
    return (min(x0, x1), y0 - gr // 2, max(x0, x1), y0 + gr // 2)


def skladowe(wnetrze, pasy):
    ax, ay, bx, by = wnetrze
    xs = sorted({ax, bx} | {v for r in pasy for v in (r[0], r[2]) if ax < v < bx})
    ys = sorted({ay, by} | {v for r in pasy for v in (r[1], r[3]) if ay < v < by})
    wolna = {}
    for i in range(len(xs) - 1):
        for j in range(len(ys) - 1):
            cx, cy = (xs[i] + xs[i + 1]) / 2, (ys[j] + ys[j + 1]) / 2
            if not any(r[0] < cx < r[2] and r[1] < cy < r[3] for r in pasy):
                wolna[(i, j)] = (xs[i], ys[j], xs[i + 1], ys[j + 1])
    numer, wynik = {}, []
    for start in wolna:
        if start in numer:
            continue
        k = len(wynik)
        stos, kom = [start], []
        numer[start] = k
        while stos:
            c = stos.pop()
            kom.append(wolna[c])
            for d in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                n = (c[0] + d[0], c[1] + d[1])
                if n in wolna and n not in numer:
                    numer[n] = k
                    stos.append(n)
        wynik.append(kom)
    return xs, ys, numer, wynik


def idx(os_, v):
    for i in range(len(os_) - 1):
        if os_[i] <= v < os_[i + 1]:
            return i
    return None


def pole_kom(kom):
    return sum((c[2] - c[0]) * (c[3] - c[1]) for c in kom)


def do_lokalnych(dom, p):
    """Punkt z układu działki do układu lokalnego domu: R(−rot)(p − pos)."""
    k = dom['rot'] // 9000
    dx, dy = p[0] - dom['pos'][0], p[1] - dom['pos'][1]
    return [(dx, dy), (dy, -dx), (-dx, -dy), (-dy, dx)][k]


def prostokaty_schodow(st):
    """Rzut schodów L (otwór): bieg 1 + (spocznik + bieg 2); w układzie lokalnym domu (rot schodów wielokrotność 9000)."""
    W, g, n, split = st['width'], st['going'], st['risers'], st['split']
    x0 = (split - 1) * g
    l2 = (n - (split + 1)) * g
    surowe = [(0, 0, x0, W), (x0, 0, x0 + W, W + l2)]  # (u0, v0, u1, v1)
    wynik = []
    k = st['rot'] // 9000
    for u0, v0, u1, v1 in surowe:
        if st['turn'] == 'right':
            v0, v1 = W - v1, W - v0
        pts = []
        for (u, v) in ((u0, v0), (u1, v1)):
            du, dv = [(u, v), (-v, u), (-u, -v), (v, -u)][k]
            pts.append((st['pos'][0] + du, st['pos'][1] + dv))
        wynik.append((min(pts[0][0], pts[1][0]), min(pts[0][1], pts[1][1]),
                      max(pts[0][0], pts[1][0]), max(pts[0][1], pts[1][1])))
    return wynik


def przeciecie(a, b):
    return max(0, min(a[2], b[2]) - max(a[0], b[0])) * max(0, min(a[3], b[3]) - max(a[1], b[1]))


def metraze(obiekty):
    """Pokoje, posadzki per kondygnacja i materiał (domyślne wykończenia z danych), odliczenie otworu schodów."""
    wyk = json.load(open(f'{ROOT}/dane/wnetrza/wykonczenia.json', encoding='utf8'))['domyslne']
    dom = [o for o in obiekty if o['type'] == 'house'][0]
    sciany = [o for o in obiekty if o['type'] == 'partition']
    w, d = dom['size']
    t = dom['wallThickness']
    # rozmiar w układzie lokalnym: W × D niezależnie od obrotu
    pokoje, posadzki = {}, {}
    otwory_nizej = []
    for kond in dom['floors']:
        pasy = []
        for s in sciany:
            if s['floor'] != kond['id']:
                continue
            a, b = (do_lokalnych(dom, p) for p in s['points'])
            pasy.append(pas(a, b, s['thickness']))
        xs, ys, numer, kom = skladowe((t, t, w - t, d - t), pasy)
        uzyte = {}
        for r in kond['rooms']:
            i, j = idx(xs, r['at'][0]), idx(ys, r['at'][1])
            assert i is not None and j is not None and (i, j) in numer, f"at poza pokojem: {r['id']}"
            k = numer[(i, j)]
            assert k not in uzyte
            uzyte[k] = r
        pokoje[kond['id']] = {}
        for k, r in uzyte.items():
            pole = pole_kom(kom[k])
            odj = 0
            for ot in otwory_nizej:
                odj += sum(przeciecie(c, o) for c in kom[k] for o in ot)
            pokoje[kond['id']][r['id']] = pole
            mat = wyk[r['use']]['floor']
            klucz = f"{dom['id']}/posadzka/{kond['id']}/{mat}"
            posadzki[klucz] = posadzki.get(klucz, 0) + pole - odj
        assert all(pole_kom(kom[k]) < 100_000 for k in range(len(kom)) if k not in uzyte)
        otwory_nizej = [prostokaty_schodow(s) for s in kond['stairs']]
    return pokoje, posadzki


# --------------------------------------------------------------------------------------------- propozycje
def propozycje(istniejace, w, h, odbicie, uklad):
    xs, ys = [p[0] for p in BOUNDARY], [p[1] for p in BOUNDARY]
    bb = bbox_ukladu(uklad)
    wynik = []
    for idx_k, k in enumerate(KIERUNKI):
        sw, sh = (w, h) if k in (0, 18000) else (h, w)
        najl = None
        for x in range(min(xs), max(xs) - sw + 1, KROK):
            for y in range(min(ys), max(ys) - sh + 1, KROK):
                r = (x, y, x + sw, y + sh)
                if not all(inside(c, BOUNDARY) for c in [(r[0], r[1]), (r[2], r[1]), (r[2], r[3]), (r[0], r[3])]):
                    continue
                if any(r[0] < e[2] and e[0] < r[2] and r[1] < e[3] and e[1] < r[3] for e in istniejace):
                    continue
                dist = odleglosci_od_bokow(r)
                naruszenia = sum(1 for ln in LOCAL['buildingLines'] if odleglosc_od_prostej(r, ln['edge']) < ln['distance'] - 1e-6)
                klucz = (naruszenia, -min(dist), dist[0], x, y)
                if najl is None or klucz < najl[0]:
                    najl = (klucz, r, dist)
        if najl:
            klucz, r, dist = najl
            # pos domu po przekształceniu: obwiednia układu → prostokąt r (przesunięcie z obrotu przy zerowym przesunięciu)
            z0 = Przeksztalcenie(bb, odbicie, k, [0, 0])
            nar = [z0.p(c) for c in [(bb[0], bb[2]), (bb[1], bb[2]), (bb[1], bb[3]), (bb[0], bb[3])]]
            mx, my = min(c[0] for c in nar), min(c[1] for c in nar)
            przes = [r[0] - mx, r[1] - my]
            wynik.append({'kat': k, 'przesuniecie': przes, 'rect': list(r), 'dist': dist, 'naruszenia': klucz[0], 'idx': idx_k})
    wynik.sort(key=lambda t: (t['naruszenia'], -min(t['dist']), t['dist'][0], t['idx']))
    return wynik


def pos_domu(uklad, odbicie, kat, przes):
    dom = [o for o in zastosuj(uklad, odbicie, kat, przes) if o['type'] == 'house'][0]
    return dom['pos']


# --------------------------------------------------------------------------------------------- budowa wzorca
def przed():
    s = {'source': 'manual', 'boundary': BOUNDARY, 'north': 0, 'road': {'edge': 0},
         'rules': {'preset': 'WT-2024', 'overrides': {}, 'local': LOCAL}}
    dom = {'id': 'dom-1', 'type': 'house', 'pos': [10000, 8000], 'rot': 0, 'size': [10000, 8000], 'height': 2700,
           'roof': {'type': 'gable', 'ridge': 'x', 'pitch': 3500, 'overhang': 500, 'windows': []},
           'wallThickness': 300,
           'walls': [{'side': 0, 'openings': [
               {'id': 'drzwi-1', 'kind': 'door', 'at': 1000, 'width': 1000, 'height': 2100, 'floor': 'dom-1-parter'},
               {'id': 'okno-1', 'kind': 'window', 'at': 4000, 'width': 1200, 'height': 1200, 'sill': 900,
                'floor': 'dom-1-parter'}]}],
           'floors': [{'id': 'dom-1-parter', 'name': 'Parter', 'kind': 'ground', 'height': 2400, 'slab': 300,
                       'rooms': [{'id': 'pokoj-1', 'at': [2000, 2000], 'name': 'Salon', 'use': 'living'},
                                 {'id': 'pokoj-2', 'at': [7000, 2000], 'name': 'Sypialnia', 'use': 'bedroom'}],
                       'stairs': [], 'furniture': []}]}
    zast = {'id': 'sciana-1', 'type': 'partition', 'points': [[15000, 8300], [15000, 15700]], 'thickness': 100,
            'height': 2400, 'doors': [{'id': 'drzwi-d-1', 'at': 3000, 'width': 800}], 'floor': 'dom-1-parter'}
    return {'schemaVersion': 16, 'units': 'mm', 'site': s, 'objects': [dom, copy.deepcopy(GARAZ), zast],
            'dimensions': [], 'history': []}


def main():
    uklad = json.load(open(f'{ROOT}/dane/gotowce/uklady/{UKLAD}.planer.json', encoding='utf8'))
    obiekty = uklad['objects']
    dom_u = [o for o in obiekty if o['type'] == 'house'][0]
    w, h = dom_u['size']
    p_przed = przed()
    dom_old = p_przed['objects'][0]
    zast = p_przed['objects'][2]
    garaz_rect = (GARAZ['pos'][0], GARAZ['pos'][1], GARAZ['pos'][0] + GARAZ['size'][0], GARAZ['pos'][1] + GARAZ['size'][1])
    # przed: istniejący dom i garaż (dom jest zastępowany → nie przeszkadza w propozycjach)
    ist = [garaz_rect]
    prop = {str(o).lower(): propozycje(ist, w, h, o, obiekty) for o in (False, True)}
    wyjscie_prop = {'opis': 'Propozycje ustawienia układu pietrowy-4-sypialnie-garaz na działce gotowiec-na-dzialce-przed '
                    '(zastąpienie domu dom-1: jego obrys nie przeszkadza), krok 500 mm, liczone siłowo skryptem '
                    'gotowiec-na-dzialce-licz.py bez kodu aplikacji. Klucz: najmniej naruszonych linii zabudowy, '
                    'największa najmniejsza odległość od granicy (w dół do mm), bliżej drogi, kierunek. '
                    '„rect” = obwiednia domu po ustawieniu, „pos” = pos domu, „przesuniecie” = przesunięcie układu.',
                    'dzialka': 'gotowiec-na-dzialce-przed', 'uklad': UKLAD, 'zastap': 'dom-1',
                    'propozycje': {}}
    for odb in (False, True):
        wyjscie_prop['propozycje']['odbicie' if odb else 'bez-odbicia'] = [
            {'kat': p['kat'], 'pos': pos_domu(obiekty, odb, p['kat'], p['przesuniecie']), 'rect': p['rect'],
             'najmniejszaOdlegloscMm': min(p['dist']), 'odlegloscOdBokow': p['dist'],
             'naruszeniaLinii': p['naruszenia'], 'przesuniecie': p['przesuniecie']}
            for p in prop[str(odb).lower()]]
    # scenariusz e2e: propozycja 1 (bez odbicia) → „R” (+9000) → „Odbij”; środek obwiedni domu zostaje
    p1 = prop['false'][0]
    kat_koncowy = (p1['kat'] + 9000) % 36000
    odb = True
    z0 = Przeksztalcenie(bbox_ukladu(obiekty), odb, kat_koncowy, [0, 0])
    r1 = p1['rect']
    srodek = ((r1[0] + r1[2]) / 2, (r1[1] + r1[3]) / 2)
    nar = [z0.p(c) for c in [(5000, 8000), (17000, 8000), (17000, 17000), (5000, 17000)]]
    sw = max(c[0] for c in nar) - min(c[0] for c in nar)
    sh = max(c[1] for c in nar) - min(c[1] for c in nar)
    # prostokąt końcowy o tym samym środku
    rx0, ry0 = round(srodek[0] - sw / 2), round(srodek[1] - sh / 2)
    przes = [rx0 - round(min(c[0] for c in nar)), ry0 - round(min(c[1] for c in nar))]
    po_obiekty = zastosuj(obiekty, odb, kat_koncowy, przes)
    dom_new = [o for o in po_obiekty if o['type'] == 'house'][0]
    nowe_obiekty = [copy.deepcopy(GARAZ)] + po_obiekty
    p_po = {'schemaVersion': 16, 'units': 'mm', 'site': p_przed['site'], 'objects': nowe_obiekty,
            'dimensions': [], 'history': []}
    rect_dom = (rx0, ry0, rx0 + sw, ry0 + sh)
    # sprawdzenie samo-spójności skryptu
    assert all(inside(c, BOUNDARY) for c in [(rect_dom[0], rect_dom[1]), (rect_dom[2], rect_dom[1]), (rect_dom[2], rect_dom[3]), (rect_dom[0], rect_dom[3])])
    assert not (rect_dom[0] < garaz_rect[2] and garaz_rect[0] < rect_dom[2] and rect_dom[1] < garaz_rect[3] and garaz_rect[1] < rect_dom[3])

    # metraże po wstawieniu (z danych po przekształceniu) i kontrola niezmienniczości względem układu
    pokoje_po, posadzki_po = metraze(po_obiekty)
    pokoje_u, posadzki_u = metraze(obiekty)
    assert pokoje_po == pokoje_u, 'metraże pokoi muszą być niezmiennicze względem odbicia i obrotu'
    assert posadzki_po == posadzki_u

    # wskaźniki MPZP
    pole_dz = (40000 + 28000) * 32000 // 2
    zabudowa = w * h + GARAZ['size'][0] * GARAZ['size'][1]
    biol = pole_dz - zabudowa
    udz = lambda x: x * 10000 / pole_dz
    kalenica = dom_u['height'] + (min(w, h) / 2) * math.tan(math.radians(dom_u['roof']['pitch'] / 100))
    wys_dom = math.ceil(kalenica + GRUBOSC_DACHU - 1e-6)
    wys_garaz = GARAZ['height'] + GRUBOSC_DACHU
    wskazniki = {
        'poleDzialkiMm2': pole_dz, 'powierzchniaZabudowyMm2': zabudowa, 'powierzchniaBiologicznieCzynnaMm2': biol,
        'udzialZabudowy': math.ceil(udz(zabudowa) - 1e-6), 'udzialBiologicznieCzynnej': math.floor(udz(biol) + 1e-6),
        'intensywnosc': math.ceil(udz(zabudowa) - 1e-6),
        'wysokosc': {'dom-1': wys_dom, 'garaz-1': wys_garaz},
        'katDachu': {'dom-1': dom_u['roof']['pitch'], 'garaz-1': 0},
        'obliczenia': (f'działka (40 000 + 28 000)/2 · 32 000 = {pole_dz} mm² (1088 m²); zabudowa dom {w}·{h} + garaż 6000·6000 = {zabudowa} mm² '
                       f'→ {zabudowa / pole_dz * 100:.4f} %, ceil w setnych = {math.ceil(udz(zabudowa) - 1e-6)}; PBC = {biol} mm² '
                       f'→ {biol / pole_dz * 100:.4f} %, floor = {math.floor(udz(biol) + 1e-6)}; intensywność (rzut × 1) jak zabudowa; '
                       f'kalenica dachu czterospadowego {dom_u["height"]} + {min(w, h) // 2}·tg 25° = {kalenica:.3f}, + pokrycie {GRUBOSC_DACHU} → {wys_dom}'),
        'porownanie': {
            'zabudowa': 'spelnia', 'biologicznie-czynna': 'nie-spelnia', 'intensywnosc': 'wymaga-sprawdzenia',
            'wysokosc': {'dom-1': 'spelnia', 'garaz-1': 'spelnia'},
            'kat-dachu': {'dom-1': 'spelnia', 'garaz-1': 'nie-spelnia'}}}
    assert wskazniki['udzialZabudowy'] <= LOCAL['maxCoverage'] and wskazniki['udzialBiologicznieCzynnej'] < LOCAL['minBiological']
    assert wys_dom <= LOCAL['maxHeight'] and wys_garaz <= LOCAL['maxHeight']
    odl = {'dom-1': odleglosci_od_bokow(rect_dom), 'garaz-1': odleglosci_od_bokow(garaz_rect)}
    linie = [{'bok': ln['edge'], 'minMm': ln['distance'],
              'najblizszyBudynek': min(((o, odleglosc_od_prostej(r, ln['edge'])) for o, r in (('dom-1', rect_dom), ('garaz-1', garaz_rect))), key=lambda t: t[1])[0],
              'odlegloscMm': w_dol(min(odleglosc_od_prostej(r, ln['edge']) for r in (rect_dom, garaz_rect))),
              'status': 'spelnia' if min(odleglosc_od_prostej(r, ln['edge']) for r in (rect_dom, garaz_rect)) >= ln['distance'] - 1e-6 else 'nie-spelnia'}
             for ln in LOCAL['buildingLines']]
    # liczby usuwane przy „Zastąp dom”
    usuwane = {'ids': ['dom-1', 'sciana-1'], 'otwory': sum(len(s['openings']) for s in dom_old['walls']),
               'pokoje': sum(len(f['rooms']) for f in dom_old['floors']),
               'pokojeZNazwa': sum(1 for f in dom_old['floors'] for r in f['rooms'] if 'name' in r),
               'schody': 0, 'meble': 0, 'scianyDzialowe': 1}
    wyj = {
        'opis': ('Wzorzec gotowiec-na-dzialce liczony niezależnym skryptem gotowiec-na-dzialce-licz.py (bez kodu aplikacji): '
                 'działka trapezowa 1088 m² z drogą (bok 0), MPZP fikcyjny (linie zabudowy 8000 od drogi i 4000 od boku 3, wskaźniki), '
                 'istniejący garaż 6000×6000 i dom 10000×8000 do zastąpienia; układ piętrowy 12000×9000 wstawiony po „Zastąp dom”: '
                 'propozycja 1 (bez odbicia) → „R” (+90°) → „Odbij”, środek obwiedni zostaje.'),
        'uklad': UKLAD,
        'przeksztalcenie': {'odbicie': odb, 'obrot': kat_koncowy, 'przesuniecie': przes, 'propozycja1': {'kat': p1['kat'], 'rect': p1['rect']}},
        'dom': {'id': 'dom-1', 'pos': dom_new['pos'], 'rot': dom_new['rot'], 'size': dom_new['size'], 'rect': list(rect_dom)},
        'garaz': {'id': 'garaz-1', 'pos': GARAZ['pos'], 'rot': 0},
        'schody': {k: v for k, v in dom_new['floors'][0]['stairs'][0].items()},
        'pokoje': pokoje_po,
        'powierzchniaUzytkowaMm2': sum(pole for f in pokoje_po.values() for pole in f.values()) -
                                   sum(pokoje_po['dom-1-parter'][r['id']] for r in dom_u['floors'][0]['rooms'] if r['use'] == 'garage'),
        'odlegloscOdBokowMm': odl,
        'linieZabudowy': linie,
        'wskazniki': wskazniki,
        'przedmiarPosadzek': posadzki_po,
        'zastap': usuwane,
        'ocenaBezPrzepisow': {'miesciSie': True, 'kolizje': 0},
    }
    json.dump(p_przed, open(f'{KAT}/gotowiec-na-dzialce-przed.planer.json', 'w', encoding='utf8'), ensure_ascii=False, indent=2)
    json.dump(p_po, open(f'{KAT}/gotowiec-na-dzialce.planer.json', 'w', encoding='utf8'), ensure_ascii=False, indent=2)
    json.dump(wyjscie_prop, open(f'{KAT}/gotowiec-na-dzialce.ustawienie.json', 'w', encoding='utf8'), ensure_ascii=False, indent=2)
    json.dump(wyj, open(f'{KAT}/gotowiec-na-dzialce.gotowce.json', 'w', encoding='utf8'), ensure_ascii=False, indent=2)
    print(json.dumps(wyjscie_prop['propozycje'], indent=1)[:3000])
    print('przeksztalcenie', wyj['przeksztalcenie'], 'dom', wyj['dom'])
    print('posadzki', posadzki_po)
    print('odleglosci', odl, linie)
    print(wskazniki['obliczenia'])


main()
