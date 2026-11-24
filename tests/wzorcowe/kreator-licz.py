#!/usr/bin/env python3
"""Niezależne obliczenie oczekiwanych wyników doboru kreatora (E14-03a) — bez kodu aplikacji.

Reguły (ADR-043): kryteria z wybranych opcji (każde pole osobno) + limit budżetu
powMax = ⌊kwotaGr · 10⁶ / stawkaGr⌋ (liczby całkowite Pythona); punkty = liczba spełnionych kryteriów;
działka: układ mieści się, gdy jego obwiednia a × b mieści się w prostokątnej działce W × H
w którymkolwiek z dwóch ułożeń; kolejność: mieści się, punkty malejąco, |powierzchnia − cel| rosnąco
(cel = środek przedziału metrażu, przy jednej granicy — ona sama, bez granic — 0), potem w remisie
(te same trzy wartości) kolejny rodzaj, jeszcze niewybrany, potem id.
Uruchomienie: python3 tests/wzorcowe/kreator-licz.py ; potem npx prettier --write tests/wzorcowe/kreator.gotowce.json
"""
import json, os
KATALOG = os.path.dirname(os.path.abspath(__file__))

def u(id, rodzaj, syp, gab, garaz, pow_m2, obw):
    return dict(id=id, rodzaj=rodzaj, sypialnie=syp, gabinet=gab, garaz=garaz,
                powierzchniaMm2=int(pow_m2 * 1_000_000), obwiedniaMm=obw)

UKLADY = [
    u('p2-maly', 'parterowy', 2, False, 'brak', 70, [7500, 9000]),
    u('p2-garaz', 'parterowy', 2, False, 'w-bryle', 85, [7500, 11000]),
    u('p3-sredni', 'parterowy', 3, False, 'brak', 100, [7800, 12000]),
    u('p3-gabinet', 'parterowy', 3, True, 'brak', 110, [7800, 13000]),
    u('d3-gabinet', 'poddasze', 3, True, 'brak', 120, [9500, 8000]),
    u('d4-duzy', 'poddasze', 4, False, 'brak', 150, [11000, 9000]),
    u('e3-garaz', 'pietrowy', 3, False, 'w-bryle', 140, [10000, 9000]),
    u('e4-duzy', 'pietrowy', 4, True, 'w-bryle', 175, [12000, 9000]),
    u('b6-para', 'blizniak', 6, True, 'brak', 230, [18000, 7700]),
]

def opcja(id, etykieta, **k): return dict(id=id, etykieta=etykieta, kryteria=k)
KREATOR = dict(id='kreator-domu', wersja='0.0.1', zweryfikowane=False, pytania=[
    dict(id='osoby', tresc='Ile sypialni potrzebujesz?', rodzaj='wybor', opcje=[
        opcja('dwie', 'Dwie', sypialnieMin=2), opcja('trzy', 'Trzy', sypialnieMin=3), opcja('cztery', 'Cztery', sypialnieMin=4)]),
    dict(id='kondygnacje', tresc='Ile kondygnacji?', rodzaj='wybor', opcje=[
        opcja('parter', 'Parter', rodzaje=['parterowy']), opcja('pietro', 'Piętro', rodzaje=['pietrowy']),
        opcja('poddasze', 'Poddasze', rodzaje=['poddasze']), opcja('obojetnie', 'Obojętnie')]),
    dict(id='garaz', tresc='Garaż?', rodzaj='wybor', opcje=[
        opcja('tak', 'Tak', garaz='jest'), opcja('nie', 'Nie', garaz='brak')]),
    dict(id='gabinet', tresc='Gabinet?', rodzaj='wybor', opcje=[
        opcja('tak', 'Tak', gabinet=True), opcja('obojetnie', 'Obojętnie')]),
    dict(id='wielkosc', tresc='Jak duży dom?', rodzaj='wybor', opcje=[
        opcja('maly', 'Mały', powMaxMm2=90_000_000),
        opcja('sredni', 'Średni', powMinMm2=90_000_000, powMaxMm2=130_000_000),
        opcja('duzy', 'Duży', powMinMm2=130_000_000)]),
    dict(id='budzet', tresc='Budżet?', rodzaj='kwota'),
])

def kryteria(wybory):
    """Lista (opis, predykat) z wybranych opcji — każde pole osobno."""
    k = []
    for p in KREATOR['pytania']:
        o = next((o for o in p.get('opcje', []) if o['id'] == wybory.get(p['id'])), None)
        if not o: continue
        c = o['kryteria']
        if 'sypialnieMin' in c: k.append(lambda x, v=c['sypialnieMin']: x['sypialnie'] >= v)
        if 'rodzaje' in c: k.append(lambda x, v=c['rodzaje']: x['rodzaj'] in v)
        if 'garaz' in c: k.append(lambda x, v=c['garaz']: (x['garaz'] != 'brak') if v == 'jest' else x['garaz'] == v)
        if 'gabinet' in c: k.append(lambda x, v=c['gabinet']: x['gabinet'] == v)
        if 'powMinMm2' in c: k.append(lambda x, v=c['powMinMm2']: x['powierzchniaMm2'] >= v)
        if 'powMaxMm2' in c: k.append(lambda x, v=c['powMaxMm2']: x['powierzchniaMm2'] <= v)
    return k

def cel(wybory, pow_max_budzet):
    mins, maxs = [], []
    for p in KREATOR['pytania']:
        o = next((o for o in p.get('opcje', []) if o['id'] == wybory.get(p['id'])), None)
        if o:
            mins += [o['kryteria'].get('powMinMm2', 0)]
            if 'powMaxMm2' in o['kryteria']: maxs.append(o['kryteria']['powMaxMm2'])
    if pow_max_budzet is not None: maxs.append(pow_max_budzet)
    mn = max(mins + [0]); mx = min(maxs) if maxs else None
    if mn > 0 and mx is not None: return (mn + mx) / 2
    if mn > 0: return mn
    return mx

def mieszcza(obw, dz):
    if dz is None: return True
    xs = [p[0] for p in dz['boundary']]; ys = [p[1] for p in dz['boundary']]
    W, H = max(xs) - min(xs), max(ys) - min(ys)
    a, b = obw
    return (a <= W and b <= H) or (b <= W and a <= H)

def dobierz(odp, dz):
    wybory = odp.get('wybory', {})
    pm = None
    if odp.get('kwotaGr') is not None and odp.get('stawkaGrZaM2'):
        pm = odp['kwotaGr'] * 1_000_000 // odp['stawkaGrZaM2']
    k = kryteria(wybory)
    if pm is not None: k.append(lambda x: x['powierzchniaMm2'] <= pm)
    c = cel(wybory, pm)
    rows = []
    for x in UKLADY:
        rows.append((0 if mieszcza(x['obwiedniaMm'], dz) else 1, -sum(1 for f in k if f(x)), (0 if c is None else abs(x['powierzchniaMm2'] - c)), x['id'], x['rodzaj']))
    rows.sort(key=lambda r: (r[0], r[1], r[2], r[3]))
    wybrane, rodzaje = [], set()
    while rows and len(wybrane) < 3:
        t = rows[0][:3]
        grupa = [r for r in rows if r[:3] == t]
        r = next((r for r in grupa if r[4] not in rodzaje), grupa[0])
        rodzaje.add(r[4]); wybrane.append(r); rows.remove(r)
    uwagi = []
    if odp.get('kwotaGr') is not None and pm is None: uwagi.append('Podaj koszt 1 m², żeby uwzględnić budżet.')
    if any('sypialnieMin' in o['kryteria'] for p in KREATOR['pytania'] for o in p.get('opcje', []) if o['id'] == wybory.get(p['id'])):
        uwagi.append('Liczba sypialni z odpowiedzi o osobach to podpowiedź, nie norma.')
    return dict(id=[r[3] for r in wybrane], uwagi=uwagi, powMaxMm2=pm)

WASKA = dict(boundary=[[0, 0], [8000, 0], [8000, 40000], [0, 40000]], road=dict(edge=0))
PRZYPADKI = [
    ('wszystko pasuje: 2 sypialnie, parter, bez garażu, średni', dict(wybory=dict(osoby='dwie', kondygnacje='parter', garaz='nie', wielkosc='sredni')), None),
    ('nic nie pasuje: 4 sypialnie, parter, mały, gabinet', dict(wybory=dict(osoby='cztery', kondygnacje='parter', wielkosc='maly', gabinet='tak')), None),
    ('budżet bez stawki: kwota jest, kosztu 1 m² brak — budżet nie filtruje', dict(wybory=dict(osoby='trzy'), kwotaGr=50_000_000), None),
    ('budżet 500 000,00 zł i 5 000,00 zł/m² → limit 100 m²', dict(wybory=dict(osoby='trzy'), kwotaGr=50_000_000, stawkaGrZaM2=500_000), None),
    ('działka 8 m szerokości: układy piętrowe i szerokie odpadają', dict(wybory=dict(osoby='trzy', kondygnacje='pietro')), WASKA),
    ('remis rodzajów: bez odpowiedzi, trzy różne rodzaje po id', dict(), None),
    ('garaż i duży dom, poddasze: kryteria sprzeczne częściowo', dict(wybory=dict(kondygnacje='poddasze', garaz='tak', wielkosc='duzy', gabinet='tak')), None),
    ('budżet za mały: limit 50 m², nikt nie spełnia, trzy najbliższe celowi', dict(wybory=dict(osoby='dwie'), kwotaGr=25_000_000, stawkaGrZaM2=500_000), None),
]

def main():
    out = dict(
        opis='Oczekiwane wyniki doboru kreatora (E14-03a) na katalogu testowym 9 układów, liczone niezależnym skryptem tests/wzorcowe/kreator-licz.py bez kodu aplikacji (reguły w jego nagłówku). Rachunek ręczny budżetu: 50 000 000 gr · 10^6 / 500 000 gr/m² = 100 000 000 mm² (100 m²).',
        katalog=UKLADY, kreator=KREATOR, przypadki=[])
    for nazwa, odp, dz in PRZYPADKI:
        out['przypadki'].append(dict(nazwa=nazwa, odpowiedzi=odp, dzialka=dz, oczekiwane=dobierz(odp, dz)))
    json.dump(out, open(f'{KATALOG}/kreator.gotowce.json', 'w'), ensure_ascii=False, indent=2)
main()
