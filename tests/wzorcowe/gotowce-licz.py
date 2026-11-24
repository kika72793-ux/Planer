#!/usr/bin/env python3
"""Niezależny rachunek metraży gotowych układów (E14-01a, ADR-043) — NIE używa kodu aplikacji.

Czyta tylko surowe pliki dane/gotowce/uklady/*.planer.json. Domy mają prostokątny obrys i rot = 0,
ściany działowe są osiowe (pionowe albo poziome). Pomieszczenia liczymy rachunkiem szkolnym:
wnętrze domu (obrys pomniejszony o grubość ścian zewnętrznych) minus prostokąty ścian działowych
kondygnacji, podzielone na komórki siatki ze współrzędnych krawędzi; komórki sąsiadujące bokiem
tworzą pomieszczenie (przejście przez drzwi nie łączy pomieszczeń — drzwi nie przerywają pasa
ściany w modelu). Pole pomieszczenia z nadpisaniem = pole komórek składowej, w której leży `at`.
Uruchomienie:
    python3 -I tests/wzorcowe/gotowce-licz.py
Zapisuje tests/wzorcowe/gotowce.gotowce.json. Metraż układu = suma pól pomieszczeń bez funkcji
`garage`; zabudowa = suma pól prostokątów obrysu domów.
"""
import json, os, glob, sys

KAT = os.path.dirname(os.path.abspath(__file__))
UKLADY = os.path.join(KAT, '..', '..', 'dane', 'gotowce', 'uklady')
MIN_POLE = 100_000  # składowe mniejsze niż 0,1 m² to szczeliny, nie pomieszczenia


def pas(p, q, gr):
    """Prostokąt (x0, y0, x1, y1) pasa ściany osiowej od p do q o grubości gr."""
    (x0, y0), (x1, y1) = p, q
    if x0 == x1:
        return (x0 - gr // 2, min(y0, y1), x0 + gr // 2, max(y0, y1))
    assert y0 == y1, 'ściana nieosiowa — poza zakresem skryptu'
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
                wolna[(i, j)] = (xs[i + 1] - xs[i]) * (ys[j + 1] - ys[j])
    numer, wynik = {}, []
    for start in wolna:
        if start in numer:
            continue
        k = len(wynik)
        stos, pole = [start], 0
        numer[start] = k
        while stos:
            c = stos.pop()
            pole += wolna[c]
            for d in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                n = (c[0] + d[0], c[1] + d[1])
                if n in wolna and n not in numer:
                    numer[n] = k
                    stos.append(n)
        wynik.append(pole)
    return xs, ys, numer, wynik


def indeks(os_, v):
    for i in range(len(os_) - 1):
        if os_[i] <= v < os_[i + 1]:  # punkt na linii siatki (krawędź obcego pasa) należy do komórki z prawej
            return i
    return None


def licz(projekt):
    domy = [o for o in projekt['objects'] if o['type'] == 'house']
    sciany = [o for o in projekt['objects'] if o['type'] == 'partition']
    wynik = dict(kondygnacje={}, powierzchniaMm2=0, zabudowaMm2=0)
    for dom in domy:
        assert dom['rot'] == 0 and 'outline' not in dom
        w, d = dom['size']
        t = dom['wallThickness']
        px, py = dom['pos']
        wynik['zabudowaMm2'] += w * d
        for kond in dom['floors']:
            pasy = [pas([s['points'][0][0] - px, s['points'][0][1] - py],
                        [s['points'][1][0] - px, s['points'][1][1] - py], s['thickness'])
                    for s in sciany if s['floor'] == kond['id']]
            xs, ys, numer, pola = skladowe((t, t, w - t, d - t), pasy)
            uzyte, pokoje = set(), {}
            for r in kond['rooms']:
                i, j = indeks(xs, r['at'][0]), indeks(ys, r['at'][1])
                assert i is not None and j is not None and (i, j) in numer, f"at poza pokojem: {r['id']}"
                k = numer[(i, j)]
                assert k not in uzyte, f"dwa nadpisania w jednym pokoju: {r['id']}"
                uzyte.add(k)
                pokoje[r['id']] = pola[k]
                if r['use'] != 'garage':
                    wynik['powierzchniaMm2'] += pola[k]
            bez = [pola[k] for k in range(len(pola)) if k not in uzyte and pola[k] >= MIN_POLE]
            assert not bez, f"pomieszczenie bez nadpisania w {kond['id']}: {bez}"
            wynik['kondygnacje'][kond['id']] = dict(pokoje=pokoje, sumaMm2=sum(pokoje.values()))
    return wynik


def main():
    uklady = {}
    for sciezka in sorted(glob.glob(os.path.join(UKLADY, '*.planer.json'))):
        id_ = os.path.basename(sciezka)[: -len('.planer.json')]
        with open(sciezka, encoding='utf8') as f:
            uklady[id_] = licz(json.load(f))
    wyjscie = dict(
        opis='Metraże pokoi gotowych układów policzone niezależnym skryptem gotowce-licz.py '
             '(bez kodu aplikacji): wnętrze domu minus pasy ścian działowych, mm². '
             'powierzchniaMm2 = suma pól pomieszczeń bez garażu; zabudowaMm2 = pole obrysu domów.',
        uklady=uklady)
    with open(os.path.join(KAT, 'gotowce.gotowce.json'), 'w', encoding='utf8') as f:
        json.dump(wyjscie, f, ensure_ascii=False, indent=2)
        f.write('\n')
    for id_, u in uklady.items():
        print(id_, u['powierzchniaMm2'] / 1e6, 'm2', 'zabudowa', u['zabudowaMm2'] / 1e6)
    return 0


if __name__ == '__main__':
    sys.exit(main())
