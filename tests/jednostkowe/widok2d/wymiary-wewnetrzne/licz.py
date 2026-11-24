#!/usr/bin/env python3
"""Niezależne wyliczenie łańcuchów wymiarów wewnętrznych (E22-10a) dla trzech wzorców.

Pokoje podane ręcznie (z opisów w *.oczekiwane.json): wierzchołki w układzie lokalnym domu,
przeciwnie do ruchu wskazówek, od lica do lica. Otwory z plików *.planer.json. Bez kodu aplikacji.
Użycie: python3 tests/jednostkowe/widok2d/wymiary-wewnetrzne/licz.py  (zapisuje <wzorzec>.oczekiwane.json obok)
"""
import json, math, os

KAT = os.path.dirname(os.path.abspath(__file__))
WZORCE = os.path.join(KAT, '..', '..', '..', 'wzorcowe')


def prost(x0, y0, x1, y1):
    return [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]


POKOJE = {
    'pomieszczenia-L-z-korytarzem': {'dom-1-parter': [
        ('korytarz', [(400, 400), (11600, 400), (11600, 1950), (400, 1950)]),
        ('reszta', [(400, 2050), (11600, 2050), (11600, 4600), (5600, 4600), (5600, 8600), (400, 8600)], (3000, 6000)),
    ]},
    'pomieszczenia-prostokat-3-pokoje': {'dom-1-parter': [
        ('lewy', prost(400, 400, 3950, 7600)),
        ('prawy-gorny', prost(4050, 4100, 9600, 7600)),
        ('prawy-dolny', prost(4050, 400, 9600, 3900)),
    ]},
    'dom-pietrowy-pokoje-schody': {
        'dom-1-parter': [
            ('LB', prost(400, 3650, 4950, 7600)),
            ('LT', prost(400, 400, 4950, 3550)),
            ('RB', prost(5050, 4475, 9600, 7600)),
            ('RT', prost(5050, 400, 9600, 4325)),
        ],
        'dom-1-pietro': [
            ('hol', prost(400, 400, 3950, 7600)),
            ('R-dol', prost(4050, 400, 9600, 2750)),
            ('R-srodek', prost(4050, 2850, 9600, 5100)),
            ('R-gora', prost(4050, 5300, 9600, 7600)),
        ],
    },
}


def otwory(proj, dom, floor):
    """Odcinki otworów w układzie lokalnym domu: (a, b, odsunięcie od lica)."""
    w, d = dom['size']
    g = dom['wallThickness']
    parter = next((f['id'] for f in dom['floors'] if f['kind'] == 'ground'), dom['floors'][0]['id'])
    wynik = []
    for sc in dom['walls']:
        for o in sc['openings']:
            if o.get('floor', parter) != floor:
                continue
            a, s = o['at'], o['at'] + o['width']
            if sc['side'] == 0:
                seg = ((a, 0), (s, 0))
            elif sc['side'] == 1:
                seg = ((w, a), (w, s))
            elif sc['side'] == 2:
                seg = ((w - a, d), (w - s, d))
            else:
                seg = ((0, d - a), (0, d - s))
            wynik.append((seg[0], seg[1], g))
    for o in proj['objects']:
        if o['type'] != 'partition' or o.get('floor', parter) != floor:
            continue
        p = [(x - dom['pos'][0], y - dom['pos'][1]) for x, y in o['points']]
        poczatek = 0
        for i in range(len(p) - 1):
            dl = math.dist(p[i], p[i + 1])
            u = ((p[i + 1][0] - p[i][0]) / dl, (p[i + 1][1] - p[i][1]) / dl)
            for dr in o['doors']:
                if poczatek <= dr['at'] < poczatek + dl:
                    t0, t1 = dr['at'] - poczatek, dr['at'] + dr['width'] - poczatek
                    wynik.append(((p[i][0] + u[0] * t0, p[i][1] + u[1] * t0),
                                  (p[i][0] + u[0] * t1, p[i][1] + u[1] * t1), o['thickness'] / 2))
            poczatek += dl
    return wynik


def lancuch(dl, otw):
    odc, k = [], 0
    for at, sz in sorted(otw):
        if at > k:
            odc.append(at - k)
        odc.append(sz)
        k = at + sz
    if dl > k:
        odc.append(dl - k)
    return odc


def licz(nazwa):
    proj = json.load(open(os.path.join(WZORCE, nazwa + '.planer.json'), encoding='utf8'))
    dom = next(o for o in proj['objects'] if o['type'] == 'house')
    wynik = {'opis': 'Łańcuchy wymiarów wewnętrznych: boki pokojów od lica do lica (obieg przeciwny do ruchu '
             'wskazówek, wnętrze po lewej), odcinki: przerwa, otwór, przerwa… Pokoje i otwory z *.planer.json, '
             'wyliczone niezależnie skryptem licz.py. Suma odcinków = dlugosc boku.',
             'kondygnacje': {}}
    for floor, pokoje in POKOJE[nazwa].items():
        otw = otwory(proj, dom, floor)
        lista = []
        for imie, w, *punkt in pokoje:
            boki = []
            for i, a in enumerate(w):
                b = w[(i + 1) % len(w)]
                dl = math.dist(a, b)
                ux, uy = (b[0] - a[0]) / dl, (b[1] - a[1]) / dl
                nx, ny = uy, -ux  # na zewnątrz pokoju
                lo = []
                for p, q, off in otw:
                    d0 = (p[0] - a[0]) * nx + (p[1] - a[1]) * ny
                    d1 = (q[0] - a[0]) * nx + (q[1] - a[1]) * ny
                    if abs(d0 - off) > 1e-6 or abs(d1 - off) > 1e-6:
                        continue
                    t0 = (p[0] - a[0]) * ux + (p[1] - a[1]) * uy
                    t1 = (q[0] - a[0]) * ux + (q[1] - a[1]) * uy
                    s0, s1 = max(0, min(t0, t1)), min(dl, max(t0, t1))
                    if s1 - s0 > 0:
                        lo.append((round(s0), round(s1) - round(s0)))
                odc = lancuch(round(dl), lo)
                assert sum(odc) == round(dl)
                boki.append({'od': list(a), 'do': list(b), 'dlugosc': round(dl), 'odcinki': odc})
            sx = sum(p[0] for p in w) / len(w)
            sy = sum(p[1] for p in w) / len(w)
            lista.append({'pokoj': imie, 'punktWewnatrz': list(punkt[0]) if punkt else [round(sx), round(sy)], 'boki': boki})
        wynik['kondygnacje'][floor] = lista
    return wynik


if __name__ == '__main__':
    for n in POKOJE:
        with open(os.path.join(KAT, n + '.oczekiwane.json'), 'w', encoding='utf8') as f:
            json.dump(licz(n), f, ensure_ascii=False, indent=2)
            f.write('\n')
