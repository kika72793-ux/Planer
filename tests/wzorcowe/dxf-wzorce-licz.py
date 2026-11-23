#!/usr/bin/env python3
"""Niezależny rachunek punktów DXF dla wzorców `dom-pietrowy-pokoje-schody`, `dzialka-L-dom-i-garaz`,
`ogrodzenie-z-brama-i-furtka` (E22-09a) — NIE używa kodu aplikacji. Wyjście: dxf.oczekiwane.json.

Dla każdego wzorca: zbiór warstw i punkty (całkowite mm) wprost z JSON projektu:
- DZIALKA: granica, punkty ogrodzenia, końce bram i furtek (punkt na łamanej w odległości `at`, `at + width`);
- BUDYNKI: narożniki prostokątów budynków (dom, garaż; obrót 0 — sprawdzane w skrypcie);
- SCIANY_K<n>: narożniki obrysu budynku (dom: każda kondygnacja; garaż: K0) i końce pasów ścian
  działowych (punkt skrajny ± pół grubości w poprzek, ściany działowe osiowe);
- OTWORY_K<n>: końce okien i drzwi w ścianach budynków (ściana 0/S: od (0,0) w +x; 1/E: od (w,0) w +y;
  2/N: od (w,d) w -x; 3/W: od (0,d) w -y), kondygnacja z pola `floor` (brak: parter = K0).
Uruchomienie: python3 -I tests/wzorcowe/dxf-wzorce-licz.py
"""
import json, os
K = os.path.dirname(os.path.abspath(__file__))
BOK = {0: 0, 1: 1, 2: 2, 3: 3, 'S': 0, 'E': 1, 'N': 2, 'W': 3}
def na_lamanej(pts, t):
    for a, b in zip(pts, pts[1:]):
        d = abs(b[0] - a[0]) + abs(b[1] - a[1])  # odcinki osiowe
        if t <= d:
            u = ((b[0] - a[0]) // d, (b[1] - a[1]) // d)
            return [a[0] + u[0] * t, a[1] + u[1] * t]
        t -= d
    raise ValueError
def licz(nazwa):
    p = json.load(open(os.path.join(K, nazwa + '.planer.json'), encoding='utf8'))
    war = {}
    def dodaj(w, pts):
        war.setdefault(w, [])
        for q in pts:
            q = [int(q[0]), int(q[1])]
            if q not in war[w]: war[w].append(q)
    numer = {f['id']: i for o in p['objects'] if o['type'] == 'house' for i, f in enumerate(o.get('floors', []))}
    dodaj('DZIALKA', p['site']['boundary'])
    for o in p['objects']:
        t = o['type']
        if t == 'fence':
            dodaj('DZIALKA', o['points'])
            for g in o['gates']:
                dodaj('DZIALKA', [na_lamanej(o['points'], g['at']), na_lamanej(o['points'], g['at'] + g['width'])])
        elif t in ('house', 'garage'):
            assert o['rot'] == 0
            x, y = o['pos']; w, d = o['size']
            rog = [(x, y), (x + w, y), (x + w, y + d), (x, y + d)]
            dodaj('BUDYNKI', rog)
            piętra = [f['id'] for f in o.get('floors', [])] or [None]
            for n in range(len(piętra) if t == 'house' else 1):
                dodaj('SCIANY_K%d' % n, rog)
            start = {0: ((x, y), (1, 0)), 1: ((x + w, y), (0, 1)), 2: ((x + w, y + d), (-1, 0)), 3: ((x, y + d), (0, -1))}
            for sc in o['walls']:
                (sx, sy), (ux, uy) = start[BOK[sc['side']]]
                for op in sc['openings']:
                    n = piętra.index(op.get('floor')) if op.get('floor') in piętra else 0
                    dodaj('OTWORY_K%d' % n, [(sx + ux * op['at'], sy + uy * op['at']),
                                              (sx + ux * (op['at'] + op['width']), sy + uy * (op['at'] + op['width']))])
        elif t == 'partition':
            a, b = o['points'][0], o['points'][-1]
            assert len(o['points']) == 2 and (a[0] == b[0] or a[1] == b[1])
            h = o['thickness'] // 2
            n = numer.get(o.get('floor'), 0)  # brak `floor` = parter pierwszego domu = K0
            ox, oy = (h, 0) if a[0] == b[0] else (0, h)
            dodaj('SCIANY_K%d' % n, [(a[0] + ox, a[1] + oy), (a[0] - ox, a[1] - oy), (b[0] + ox, b[1] + oy), (b[0] - ox, b[1] - oy)])
    return {'warstwy': sorted(war) + ['OPISY', 'WYMIARY'], 'punkty': war}
nazwy = ['dom-pietrowy-pokoje-schody', 'dzialka-L-dom-i-garaz', 'ogrodzenie-z-brama-i-furtka']
wyj = {n: licz(n) for n in nazwy}
for n in nazwy:
    wyj[n]['warstwy'] = sorted(set(wyj[n]['warstwy']))
json.dump({'opis': 'Punkty i warstwy DXF policzone niezależnie z JSON wzorców (dxf-wzorce-licz.py); mm całkowite.', 'wzorce': wyj},
          open(os.path.join(K, 'dxf.oczekiwane.json'), 'w', encoding='utf8'), indent=1, ensure_ascii=False)
