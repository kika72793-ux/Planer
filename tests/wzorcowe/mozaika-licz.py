#!/usr/bin/env python3
"""Niezależny rachunek planu mozaiki zdjęcia (E11-02a, ADR-045) — NIE używa kodu aplikacji.

Wejście: fikstura capabilities `tests/fikstury/gis/orto-capabilities.xml` (PRAWDZIWE nagranie GUGiK, E11-08) i 5 działek
zdefiniowanych niżej (prostokąt, trapez, „L”, działka na styku 4 kafli, działka za duża). Na `Decimal`.
Reguły (ADR-045, PLAN-V2 E11-02a): obszar = obwiednia granicy w EPSG:2180 + margines, wyrównana na
zewnątrz do 2000 mm; cel „roboczy” — margines 20 000 mm, najgrubszy poziom o pikselu ≤ 250 mm;
cel „przeglad” — margines 100 000 mm, ≤ 1000 mm; piksel = ScaleDenominator × 0,28 mm; kafle jak w
`kafle-licz.py` (obszar półotwarty, indeksy od północnego zachodu); gdy mozaika > 4096 px na bok
albo > 400 kafli → poziom niżej (ostrzezenie = true). Prostokąt mozaiki w mm lokalnych
(= EPSG:2180 − origin2180), lewy górny róg i rozmiar.
Wyjście: tests/wzorcowe/gis.mozaika.json (potem npx prettier --write).
Uruchomienie: python3 -I tests/wzorcowe/mozaika-licz.py
"""
import json, math, os
import xml.etree.ElementTree as ET
from decimal import Decimal as D, getcontext

getcontext().prec = 60
K = os.path.dirname(os.path.abspath(__file__))
NS = {'w': 'http://www.opengis.net/wmts/1.0', 'ows': 'http://www.opengis.net/ows/1.1'}
drzewo = ET.parse(os.path.join(K, '..', 'fikstury', 'gis', 'orto-capabilities.xml'))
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


def w_dol(a, k): return a - (a % k)          # a % k >= 0 w Pythonie
def w_gore(a, k): return -w_dol(-a, k)


def obszar(boundary, origin, margines):
    xs = [p[0] + origin[0] for p in boundary]; ys = [p[1] + origin[1] for p in boundary]
    return (w_dol(min(xs) - margines, 2000), w_dol(min(ys) - margines, 2000),
            w_gore(max(xs) + margines, 2000), w_gore(max(ys) + margines, 2000))


def kafle(ob, poziom):
    m = M[poziom]
    span = m['piksel'] * m['px']
    k0 = math.floor((D(ob[0]) - m['lewy']) / span); k1 = max(k0, math.ceil((D(ob[2]) - m['lewy']) / span) - 1)
    w0 = math.floor((D(m['gora']) - ob[3]) / span); w1 = max(w0, math.ceil((D(m['gora']) - ob[1]) / span) - 1)
    k0, k1 = max(k0, 0), min(k1, m['w'] - 1)
    w0, w1 = max(w0, 0), min(w1, m['h'] - 1)
    if k0 > k1 or w0 > w1: return 'poza'
    if (k1 - k0 + 1) * (w1 - w0 + 1) > 400: return 'duzo'
    return (w0, w1, k0, k1, span)


def liczba(d):
    return int(d) if d == d.to_integral_value() else float(d)


def plan(boundary, origin, maks, margines):
    ob = obszar(boundary, origin, margines)
    poziom = next((i for i, m in enumerate(M) if m['piksel'] <= maks), len(M) - 1)
    ostrz = False
    while poziom >= 0:
        r = kafle(ob, poziom)
        if r == 'poza': return {'blad': True}
        if r != 'duzo':
            w0, w1, k0, k1, span = r
            m = M[poziom]
            ik, iw = k1 - k0 + 1, w1 - w0 + 1
            if ik * m['px'] <= 4096 and iw * m['px'] <= 4096:
                return {'poziom': poziom, 'mmNaPx': liczba(m['piksel']),
                        'kafle': [[w, k] for w in range(w0, w1 + 1) for k in range(k0, k1 + 1)],
                        'szerokoscPx': ik * m['px'], 'wysokoscPx': iw * m['px'],
                        'prostokat': {'x': liczba(m['lewy'] + k0 * span - origin[0]),
                                      'y': liczba(m['gora'] - w0 * span - origin[1]),
                                      'szerokosc': liczba(ik * span), 'wysokosc': liczba(iw * span)},
                        'ostrzezenie': ostrz}
        ostrz = True
        poziom -= 1
    return {'blad': True}


O = [637928125, 487123456]
# „styk 4 kafli” na poziomie roboczym 15 (kafel 512 px ≈ 67,7 m; krawędzie kafli NIE leżą na pełnych mm):
# róg kafla (kolumna 8398, wiersz 5357) zaokrąglony do mm leży w lokalnym punkcie (10000, 10000).
m15 = M[15]
span15 = m15['piksel'] * m15['px']
rog_e = int((m15['lewy'] + 8398 * span15).to_integral_value())
rog_n = int((m15['gora'] - 5357 * span15).to_integral_value())
DZIALKI = [
    ('prostokat', O, [[0, 0], [40000, 0], [40000, 25000], [0, 25000]]),
    ('trapez', O, [[0, 0], [90000, 0], [70000, 30000], [20000, 30000]]),
    ('L', O, [[0, 0], [40000, 0], [40000, 15000], [15000, 15000], [15000, 120000], [0, 120000]]),
    ('styk-4-kafli', [rog_e - 10000, rog_n - 10000], [[0, 0], [20000, 0], [20000, 20000], [0, 20000]]),
    ('za-duza', O, [[0, 0], [600000, 0], [600000, 400000], [0, 400000]]),
]
wynik = {'opis': 'Wzorzec z mozaika-licz.py (Decimal, bez kodu aplikacji) na fiksturze capabilities. PRZYKŁADOWY — dane syntetyczne.',
         'dzialki': [{'nazwa': n, 'origin2180': o, 'boundary': b,
                      'roboczy': plan(b, o, 250, 20000), 'przeglad': plan(b, o, 1000, 100000)}
                     for n, o, b in DZIALKI]}
with open(os.path.join(K, 'gis.mozaika.json'), 'w', encoding='utf8') as f:
    json.dump(wynik, f, ensure_ascii=False, indent=1); f.write('\n')
