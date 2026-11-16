#!/usr/bin/env python3
"""Niezależny rachunek siatki kafli WMTS EPSG:2180 (E11-01a, ADR-045) — NIE używa kodu aplikacji.

Wejście: fikstura capabilities `tests/fikstury/gis/orto-capabilities.xml` (PRAWDZIWE nagranie z usługi
GUGiK z 2026-11-13, E11-08; bez danych kontaktowych). Liczy na `Decimal` i liczbach całkowitych (bez liczb zmiennoprzecinkowych):
  - macierz EPSG:2180 z capabilities (TopLeftCorner w kolejności północ, wschód) — test porównuje ją
    z `dane/gis/uslugi.json`,
  - dla przypadków obszarów: spis kafli (wiersz, kolumna) i położenia kafli w mm lokalnych.
Reguły: rozmiar kafla w mm = ScaleDenominator (pełna precyzja z capabilities) × 0,28 mm × TileWidth; obszar półotwarty [min, max);
indeksy kolumn od zachodu, wierszy od północy; część poza macierzą obcinana, całkowicie poza → błąd;
więcej niż 400 kafli → błąd; lokalne = EPSG:2180 − origin2180.
Wyjście: tests/wzorcowe/gis.kafle.json. Uruchomienie: python3 -I tests/wzorcowe/kafle-licz.py
i potem npx prettier --write tests/wzorcowe/gis.kafle.json (format zapisu).
"""
import json, math, os
import xml.etree.ElementTree as ET
from decimal import Decimal as D, getcontext

getcontext().prec = 60
K = os.path.dirname(os.path.abspath(__file__))
NS = {'w': 'http://www.opengis.net/wmts/1.0', 'ows': 'http://www.opengis.net/ows/1.1'}
MAKS_KAFLI = 400

drzewo = ET.parse(os.path.join(K, '..', 'fikstury', 'gis', 'orto-capabilities.xml'))
zestaw = next(s for s in drzewo.getroot().iterfind('.//w:TileMatrixSet', NS)
              if s.findtext('ows:Identifier', namespaces=NS) == 'EPSG:2180')
macierz = []
for m in zestaw.iterfind('w:TileMatrix', NS):
    polnoc, wschod = m.findtext('w:TopLeftCorner', namespaces=NS).split()
    macierz.append({
        'id': m.findtext('ows:Identifier', namespaces=NS),
        # w capabilities zapis wykładniczy (3.0238155714285716E7); w danych aplikacji — 8 miejsc po kropce
        'skalaMianownik': format(D(m.findtext('w:ScaleDenominator', namespaces=NS)).quantize(D('0.00000001')), 'f'),
        'lewyGornyRogPolnocWschod': [polnoc, wschod],
        'kafelPx': [int(m.findtext('w:TileWidth', namespaces=NS)), int(m.findtext('w:TileHeight', namespaces=NS))],
        'szerokoscMacierzy': int(m.findtext('w:MatrixWidth', namespaces=NS)),
        'wysokoscMacierzy': int(m.findtext('w:MatrixHeight', namespaces=NS)),
    })


PELNE = [m.findtext('w:ScaleDenominator', namespaces=NS) for m in zestaw.iterfind('w:TileMatrix', NS)]


def mm(tekst):
    return int(D(tekst) * 1000)  # współrzędne w capabilities mają ≤ 3 miejsca — dokładnie


def licz(poziom, obszar, origin):
    m = macierz[poziom]
    span = D(PELNE[poziom]) * D('0.28') * m['kafelPx'][0]  # mm, z pełnej precyzji ScaleDenominator
    lewy, gora = mm(m['lewyGornyRogPolnocWschod'][1]), mm(m['lewyGornyRogPolnocWschod'][0])
    min_e, min_n, max_e, max_n = obszar
    k0 = math.floor((D(min_e) - lewy) / span)
    k1 = max(k0, math.ceil((D(max_e) - lewy) / span) - 1)
    w0 = math.floor((D(gora) - max_n) / span)
    w1 = max(w0, math.ceil((D(gora) - min_n) / span) - 1)
    k0, k1 = max(k0, 0), min(k1, m['szerokoscMacierzy'] - 1)
    w0, w1 = max(w0, 0), min(w1, m['wysokoscMacierzy'] - 1)
    if k0 > k1 or w0 > w1 or (k1 - k0 + 1) * (w1 - w0 + 1) > MAKS_KAFLI:
        return {'blad': True}
    kafle, polozenia = [], []
    for w in range(w0, w1 + 1):
        for k in range(k0, k1 + 1):
            kafle.append([w, k])
            x = lewy + k * span - origin[0]
            y = gora - w * span - origin[1]
            polozenia.append({'wiersz': w, 'kolumna': k, 'x': liczba(x), 'y': liczba(y), 'szerokosc': liczba(span), 'wysokosc': liczba(span)})
    return {'kafle': kafle, 'polozenia': polozenia}


def liczba(d):
    return int(d) if d == d.to_integral_value() else float(d)


ORIGIN = [637928125, 487123456]


def granica_kolumny(poziom, c):
    """wschód (mm, Decimal) lewej krawędzi kolumny c"""
    m = macierz[poziom]
    return mm(m['lewyGornyRogPolnocWschod'][1]) + c * D(PELNE[poziom]) * D('0.28') * m['kafelPx'][0]


def rozmiar(poziom):
    return D(PELNE[poziom]) * D('0.28') * macierz[poziom]['kafelPx'][0]


def ulamkowa(x):
    f = x - x.to_integral_value(rounding='ROUND_FLOOR')
    assert D('0.01') < f < D('0.99'), 'krawędź kafla zbyt blisko pełnego mm — zmień kolumnę'
    return x


# Poziom 15: piksel 132,29 mm, kafel 512 px (≈ 67,7 m). Granice kafli NIE są pełnymi mm.
P = 15
KOL = 8398                                   # kolumna ze „styku” w pobliżu ORIGIN
xb = ulamkowa(granica_kolumny(P, KOL))       # lewa krawędź kolumny KOL
xb = int(xb.to_integral_value(rounding='ROUND_CEILING'))   # pierwszy pełny mm należący do kolumny KOL
m15 = macierz[P]
lewy15, gora15 = mm(m15['lewyGornyRogPolnocWschod'][1]), mm(m15['lewyGornyRogPolnocWschod'][0])
sz15 = rozmiar(P)
prawy = lewy15 + m15['szerokoscMacierzy'] * sz15      # prawa krawędź macierzy (mm)
dolny = gora15 - m15['wysokoscMacierzy'] * sz15       # dolna krawędź macierzy (mm)
PRZYPADKI = [
    ('wnetrze-kafla', P, [637920000, 487100000, 637950000, 487130000]),
    ('pierwszy-pelny-mm-kolumny', P, [xb, 487100000, xb + 10000, 487110000]),
    ('o-1-mm-przed-krawedzia-kafla', P, [xb - 1, 487100000, xb + 10000, 487110000]),
    ('naroznik-macierzy-z-obcieciem', P, [int(prawy) - 5000, int(dolny) - 5000, int(prawy) + 5000, int(dolny) + 5000]),
    ('skraj-zakresu-polnocny-zachod', P, [lewy15 - 10000, gora15 - 10000, lewy15 + 10000, gora15 + 10000]),
    ('poza-zakresem', P, [2000000000, 100000000, 2010000000, 110000000]),
    ('poziom-gruby', 8, [600000000, 400000000, 700000000, 500000000]),
    ('poziom-zerowy-jeden-kafel', 0, [600000000, 400000000, 700000000, 500000000]),
    ('za-duzo-kafli', 16, [600000000, 400000000, 630000000, 430000000]),
]

przypadki = []
for nazwa, poziom, obszar in PRZYPADKI:
    p = {'nazwa': nazwa, 'poziom': poziom, 'origin2180': ORIGIN,
         'obszar': {'minWschod': obszar[0], 'minPolnoc': obszar[1], 'maxWschod': obszar[2], 'maxPolnoc': obszar[3]}}
    p.update(licz(poziom, obszar, ORIGIN))
    przypadki.append(p)

wynik = {'opis': 'Wzorzec z kafle-licz.py (Decimal, bez kodu aplikacji) na fiksturze capabilities. PRZYKŁADOWY — dane syntetyczne.',
         'macierz': macierz, 'przypadki': przypadki}
with open(os.path.join(K, 'gis.kafle.json'), 'w', encoding='utf8') as f:
    json.dump(wynik, f, ensure_ascii=False, indent=1)
    f.write('\n')
