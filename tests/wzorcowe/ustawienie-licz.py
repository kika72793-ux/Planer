#!/usr/bin/env python3
"""Niezależne obliczenie oczekiwanych propozycji ustawienia (E14-02b) — bez kodu aplikacji.

Układy i działki to prostokąty/czworokąty wypukłe, dom układu to jeden prostokąt (pos, size, rot=0).
Algorytm z ADR-043 liczony siłowo:
  * kierunki 0, 9000, 18000, 27000 (bok drogi leży wzdłuż osi x, obieg przeciwny do zegara → kąt bazowy 0);
  * obwiednia domu po obrocie o k: szerokość/głębokość zamienione dla 9000 i 27000;
  * położenia: lewy dolny róg obwiedni = (minX działki + i*500, minY działki + j*500);
  * odrzucone: róg poza działką, nakładanie wnętrz z istniejącym obiektem (styk dozwolony);
  * klucz: największa najmniejsza odległość od granicy (w dół do pełnego mm), potem mniejsza
    odległość od boku drogi (bok 0), potem mniejsze dx, dy; z każdego kierunku jeden najlepszy;
  * kolejność wyniku: odległość malejąco, odległość od drogi rosnąco, kierunek.
  * pos domu po obrocie: 0 → (minX, minY), 9000 → (maxX, minY), 18000 → (maxX, maxY), 27000 → (minX, maxY).
Uruchomienie: python3 tests/wzorcowe/ustawienie-licz.py ; potem npx prettier --write tests/wzorcowe/*.ustawienie.json
"""
import json, math, os
KATALOG = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(KATALOG))

def pt_seg(p, a, b):
    dx, dy = b[0]-a[0], b[1]-a[1]
    t = max(0, min(1, ((p[0]-a[0])*dx + (p[1]-a[1])*dy) / (dx*dx+dy*dy)))
    return math.hypot(p[0]-a[0]-t*dx, p[1]-a[1]-t*dy)

def rect_min_dist_seg(r, a, b):
    # prostokąt wewnątrz wypukłej działki nie przecina boku: odległość = min po wierzchołkach i końcach boku
    cs = [(r[0], r[1]), (r[2], r[1]), (r[2], r[3]), (r[0], r[3])]
    d = [pt_seg(c, a, b) for c in cs]
    for q in (a, b):
        for i in range(4):
            d.append(pt_seg(q, cs[i], cs[(i+1) % 4]))
    return min(d)

def inside(p, poly):  # wielokąt wypukły, obieg przeciwny do zegara, brzeg dozwolony
    for i in range(len(poly)):
        a, b = poly[i], poly[(i+1) % len(poly)]
        if (b[0]-a[0])*(p[1]-a[1]) - (b[1]-a[1])*(p[0]-a[0]) < 0:
            return False
    return True

def propozycje(boundary, istniejace, w, h):
    xs, ys = [p[0] for p in boundary], [p[1] for p in boundary]
    wynik = []
    for idx, k in enumerate([0, 9000, 18000, 27000]):
        sw, sh = (w, h) if k in (0, 18000) else (h, w)
        najl = None
        for x in range(min(xs), max(xs) - sw + 1, 500):
            for y in range(min(ys), max(ys) - sh + 1, 500):
                r = (x, y, x+sw, y+sh)
                if not all(inside(c, boundary) for c in [(r[0], r[1]), (r[2], r[1]), (r[2], r[3]), (r[0], r[3])]):
                    continue
                if any(r[0] < e[2] and e[0] < r[2] and r[1] < e[3] and e[1] < r[3] for e in istniejace):
                    continue
                dist = [math.floor(rect_min_dist_seg(r, boundary[i], boundary[(i+1) % len(boundary)]) + 1e-6) for i in range(len(boundary))]
                klucz = (-min(dist), dist[0], x, y)
                if najl is None or klucz < najl[0]:
                    pos = {0: (r[0], r[1]), 9000: (r[2], r[1]), 18000: (r[2], r[3]), 27000: (r[0], r[3])}[k]
                    najl = (klucz, {"kat": k, "pos": list(pos), "najmniejszaOdlegloscMm": min(dist), "przesuniecie": None, "_r": r}, idx)
        if najl:
            wynik.append((najl[0][0], najl[0][1], idx, najl[1]))
    wynik.sort(key=lambda t: (t[0], t[1], t[2]))
    return [t[3] for t in wynik]

def rect_obiektu(o):
    return (o['pos'][0], o['pos'][1], o['pos'][0]+o['size'][0], o['pos'][1]+o['size'][1])

def main():
    uklady = ['parterowy-3-sypialnie-dwuspadowy', 'pietrowy-4-sypialnie-garaz']
    for dz in ['demo-20x48', 'dzialka-trapez-dom-i-wiata-przy-skosie']:
        p = json.load(open(f'{KATALOG}/{dz}.planer.json'))
        ist = [rect_obiektu(o) for o in p['objects'] if o['type'] != 'partition']
        out = {"opis": "Oczekiwane propozycje ustawienia (bez zestawu reguł, odbicie wyłączone, krok 500 mm) liczone niezależnym skryptem tests/wzorcowe/ustawienie-licz.py bez kodu aplikacji (algorytm w jego nagłówku). Ręczny przykład (demo-20x48, układ parterowy 13000 × 10000, kierunek 0): działka 20800 × 48100, dom 13000 szer., luz poziomy 7800; położenia co 500 od x = 0 → x = 4000 daje odstępy 4000 i 3800, x = 3500 daje 3500, więc najlepsze min. 3800 przy x = 4000; wzdłuż y odstępy od boku 0 (y) i od góry są ≥ 3800 od y = 4000, ale istniejący dom (y 12000…22000, x 5400…15400) blokuje pas, więc dom układu staje za nim: y = 22000 (styk krawędzią dozwolony) i to jest pos [4000, 22000] przy najmniejszej odległości 3800.", "dzialka": dz, "uklady": {}}
        for u in uklady:
            pu = json.load(open(f'{ROOT}/dane/gotowce/uklady/{u}.planer.json'))
            dom = [o for o in pu['objects'] if o['type'] == 'house'][0]
            assert dom['rot'] == 0 and 'outline' not in dom
            res = propozycje(p['site']['boundary'], ist, dom['size'][0], dom['size'][1])
            out['uklady'][u] = [{k: v for k, v in r.items() if k not in ('_r', 'przesuniecie')} for r in res]
        json.dump(out, open(f'{KATALOG}/{dz}.ustawienie.json', 'w'), ensure_ascii=False, indent=2)

main()
