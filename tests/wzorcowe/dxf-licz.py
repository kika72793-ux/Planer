#!/usr/bin/env python3
"""Niezależny rachunek DXF wzorca `dxf-maly-projekt` (E22-09a) — NIE używa kodu aplikacji.

Wejście: dxf-maly-projekt.projekt.json (dom 6000 x 4000 w (2000, 1000), obrót 0, ściana 400 mm
w obrysie, jedno okno w ścianie S, garaż 3000 x 3000, jedna ściana działowa z drzwiami, wymiar ręczny).
Kodowanie: kodek `cp1250` Pythona (nie tablica z aplikacji).
Wyprowadzenia (liczone tu, nie z aplikacji):
- pomieszczenia: ściana działowa dzieli wnętrze domu; wnętrze = obrys pomniejszony o grubość ściany
  zewnętrznej z każdej strony (x 2400..7600), pas ściany działowej 2950..3050 -> pokoje
  y 1400..2950 i 3050..4600, pole 5200 x 1550 mm = 8,06 m2, etykieta w środku prostokąta;
- ściana działowa: pas 100 mm, przerwa na drzwi at 1000 szerokość 900 (3000..3900), skrzydło
  zawias w (3000, 3000), promień 900, otwarte w lewo (do +y) -> łuk 0..90 stopni;
- wymiary ścian domu i garażu: linia odsunięta o 500 mm na zewnątrz (normalna zewnętrzna), opis = długość.
Uruchomienie: python3 -I tests/wzorcowe/dxf-licz.py
"""
import json, os
K = os.path.dirname(os.path.abspath(__file__))
p = json.load(open(os.path.join(K, 'dxf-maly-projekt.projekt.json'), encoding='utf8'))
dom, garaz, sc = p['objects'][0], p['objects'][1], p['objects'][2]
wyj = []
g = lambda k, v: wyj.append('%3d\n%s\n' % (k, v))
warstwy = {}
def pt(x, y, k=10):
    g(k, x); g(k + 10, y); g(k + 20, 0)
def ent(rodzaj, w, baza):
    warstwy.setdefault(w, baza)
    g(0, rodzaj); g(8, w)
def linia(w, b, a, c):
    ent('LINE', w, b); pt(*a); pt(*c, 11)
def lam(w, b, pts):
    ent('POLYLINE', w, b); g(66, 1); pt(0, 0); g(70, 1)
    for x, y in pts:
        g(0, 'VERTEX'); g(8, w); pt(x, y)
    g(0, 'SEQEND'); g(8, w)
def tekst(w, b, x, y, h, t, obrot=None):
    ent('TEXT', w, b); pt(x, y); g(40, h); g(1, t)
    if obrot is not None: g(50, '%.2f' % obrot)
def prostokat(o):
    x, y = o['pos']; w, d = o['size']
    return [(x, y), (x + w, y), (x + w, y + d), (x, y + d)]
def m(mm):  # „12,00 m”
    return ('%.2f' % (mm / 1000)).replace('.', ',') + ' m'

b = p['site']['boundary']
lam('DZIALKA', 'DZIALKA', b)
lam('BUDYNKI', 'BUDYNKI', prostokat(dom))
lam('BUDYNKI', 'BUDYNKI', prostokat(garaz))
lam('SCIANY_K0', 'SCIANY', prostokat(dom))
ok = dom['walls'][0]['openings'][0]
linia('OTWORY_K0', 'OTWORY', (dom['pos'][0] + ok['at'], dom['pos'][1]), (dom['pos'][0] + ok['at'] + ok['width'], dom['pos'][1]))
lam('SCIANY_K0', 'SCIANY', prostokat(garaz))  # garaż (bez kondygnacji) = kondygnacja 0, bez otworów
(x0, y0), (x1, y1) = sc['points']
d = sc['doors'][0]; t2 = sc['thickness'] // 2
da, db = x0 + d['at'], x0 + d['at'] + d['width']
lam('SCIANY_K0', 'SCIANY', [(x0, y0 - t2), (da, y0 - t2), (da, y0 + t2), (x0, y0 + t2)])
lam('SCIANY_K0', 'SCIANY', [(db, y0 - t2), (x1, y0 - t2), (x1, y0 + t2), (db, y0 + t2)])
linia('OTWORY_K0', 'OTWORY', (da, y0), (db, y0))
ent('ARC', 'OTWORY_K0', 'OTWORY'); pt(da, y0); g(40, d['width']); g(50, '0.00'); g(51, '90.00')
w = p['dimensions'][0]
linia('WYMIARY', 'WYMIARY', w['a'], w['b'])
# tekst wymiaru ręcznego bez obrotu (odcinek poziomy -> pole 50 pomijane)
tekst('WYMIARY', 'WYMIARY', (w['a'][0] + w['b'][0]) // 2, w['a'][1], 200, m(abs(w['b'][0] - w['a'][0])))
# Ściany budynków: kolejność S, E, N, W (przeciwnie do ruchu wskazówek), normalne zewnętrzne.
def sciany(o):
    (ax, ay), (bx, by), (cx, cy), (ex, ey) = prostokat(o)
    return [((ax, ay), (bx, by), (0, -1)), ((bx, by), (cx, cy), (1, 0)), ((cx, cy), (ex, ey), (0, 1)), ((ex, ey), (ax, ay), (-1, 0))]
for (s, e, n) in sciany(dom) + sciany(garaz):
    s2 = (s[0] + n[0] * 500, s[1] + n[1] * 500); e2 = (e[0] + n[0] * 500, e[1] + n[1] * 500)
    linia('WYMIARY', 'WYMIARY', s2, e2)
    dl = abs(e[0] - s[0]) + abs(e[1] - s[1])
    pionowa = s2[0] == e2[0]
    obrot = 90.0 if pionowa else None  # tekst czytelny: (-90, 90]
    tekst('WYMIARY', 'WYMIARY', (s2[0] + e2[0]) // 2, (s2[1] + e2[1]) // 2, 200, m(dl), obrot)
tekst('OPISY', 'OPISY', dom['pos'][0] + dom['size'][0] // 2, dom['pos'][1] + 2000, 200, 'dom')
tekst('OPISY', 'OPISY', garaz['pos'][0] + 1500, garaz['pos'][1] + 1500, 200, 'garaż')
gr = dom['wallThickness']; xl, xp = dom['pos'][0] + gr, dom['pos'][0] + dom['size'][0] - gr
yd, yg = dom['pos'][1] + gr, dom['pos'][1] + dom['size'][1] - gr
for n, (ya, yb) in enumerate([(yd, y0 - t2), (y0 + t2, yg)], 1):
    pole = (xp - xl) * (yb - ya) / 1e6
    tekst('OPISY', 'OPISY', (xl + xp) // 2, (ya + yb) // 2, 150, 'K0 Pomieszczenie %d %s m2' % (n, ('%.2f' % pole).replace('.', ',')))
tekst('OPISY', 'OPISY', min(q[0] for q in b), min(q[1] for q in b) - 500, 250, 'Jednostki: mm')

glowa = ''.join('%3d\n%s\n' % kv for kv in [(0, 'SECTION'), (2, 'HEADER'), (9, '$ACADVER'), (1, 'AC1009'), (9, '$DWGCODEPAGE'), (3, 'ANSI_1250'), (0, 'ENDSEC')])
KOL = {'DZIALKA': 3, 'BUDYNKI': 5, 'SCIANY': 7, 'OTWORY': 4, 'WYMIARY': 2, 'OPISY': 8, 'MEBLE': 6}
tab = [(0, 'SECTION'), (2, 'TABLES'), (0, 'TABLE'), (2, 'LTYPE'), (70, 1), (0, 'LTYPE'), (2, 'CONTINUOUS'), (70, 0), (3, 'Solid line'), (72, 65), (73, 0), (40, '0.0'), (0, 'ENDTAB'), (0, 'TABLE'), (2, 'LAYER'), (70, len(warstwy))]
for n, bz in warstwy.items():
    tab += [(0, 'LAYER'), (2, n), (70, 0), (62, KOL[bz]), (6, 'CONTINUOUS')]
tab += [(0, 'ENDTAB'), (0, 'ENDSEC')]
tabele = ''.join('%3d\n%s\n' % kv for kv in tab)
tresc = glowa + tabele + '  0\nSECTION\n  2\nENTITIES\n' + ''.join(wyj) + '  0\nENDSEC\n  0\nEOF'
open(os.path.join(K, 'dxf-maly-projekt.oczekiwane.dxf'), 'wb').write(tresc.encode('cp1250'))
