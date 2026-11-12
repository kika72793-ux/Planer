#!/usr/bin/env python3
"""Niezależny rachunek siatki kafli WMTS EPSG:2180 (E11-01a, ADR-045) — NIE używa kodu aplikacji.

Wejście: fikstura capabilities `tests/fikstury/gis/orto-capabilities.xml` (PRZYKŁADOWA, nie pobrana
z usługi). Liczy na `Decimal` i liczbach całkowitych (bez liczb zmiennoprzecinkowych):
  - macierz EPSG:2180 z capabilities (TopLeftCorner w kolejności północ, wschód) — test porównuje ją
    z `dane/gis/uslugi.json`,
  - dla przypadków obszarów: spis kafli (wiersz, kolumna) i położenia kafli w mm lokalnych.
Reguły: rozmiar kafla w mm = ScaleDenominator × 0,28 mm × TileWidth; obszar półotwarty [min, max);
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
        'skalaMianownik': m.findtext('w:ScaleDenominator', namespaces=NS),
        'lewyGornyRogPolnocWschod': [polnoc, wschod],
        'kafelPx': [int(m.findtext('w:TileWidth', namespaces=NS)), int(m.findtext('w:TileHeight', namespaces=NS))],
        'szerokoscMacierzy': int(m.findtext('w:MatrixWidth', namespaces=NS)),
        'wysokoscMacierzy': int(m.findtext('w:MatrixHeight', namespaces=NS)),
    })


def mm(tekst):
    return int(D(tekst) * 1000)  # współrzędne w capabilities mają ≤ 3 miejsca — dokładnie


def licz(poziom, obszar, origin):
    m = macierz[poziom]
    span = D(m['skalaMianownik']) * D('0.28') * m['kafelPx'][0]  # mm, dokładnie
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
# Poziom 13: kafel 70 000 mm; kolumna c zaczyna się od 50 000 000 + c·70 000 (wschód),
# wiersz r od 950 000 000 − r·70 000 (północ). Poziom 5: kafel 17 920 000 mm. Poziom 14: 35 000 mm.
PRZYPADKI = [
    ('wnetrze-kafla', 13, [637920000, 487100000, 637950000, 487130000]),
    ('dokladnie-jeden-kafel-na-granicach', 13, [610000000, 599930000, 610070000, 600000000]),
    ('o-1-mm-za-granica-kafla', 13, [609999999, 599930000, 610070000, 600000000]),
    ('naroznik-macierzy-z-obcieciem', 13, [919990000, 89000000, 921000000, 90100000]),
    ('skraj-zakresu-polnocny-zachod', 13, [40000000, 949900000, 50100000, 960000000]),
    ('poza-zakresem', 13, [1000000000, 100000000, 1010000000, 110000000]),
    ('poziom-gruby', 5, [600000000, 400000000, 700000000, 500000000]),
    ('za-duzo-kafli', 14, [600000000, 400000000, 630000000, 430000000]),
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
