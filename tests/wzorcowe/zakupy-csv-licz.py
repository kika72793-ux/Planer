#!/usr/bin/env python3
"""Niezależny rachunek plików CSV wzorca `ceny-dom` (E18-02d) — NIE używa kodu aplikacji.

Wejście: ceny-dom.planer.json (sklepy, notowania), ceny-dom.materialy-fikcyjne.json (nazwy, jednostki)
i ręczne oczekiwania ceny-dom.zakupy-oczekiwane.json (lista, porównanie, koszyki).
Wyjście (UTF-8 z BOM, `;`, CRLF, przecinek dziesiętny, moduł `csv` Pythona):
  ceny-dom.zakupy.csv      — scenariusz „swieze”, koszyki trybu „najtaniej” (+ wiersze „Dostawa”),
  ceny-dom.porownanie.csv  — scenariusz „stare-bez” (są ceny nieaktualne),
  ceny-dom.notowania.csv   — historia cen (cele-materiały z nazwą, pozycje cennika po id).
Uruchomienie: python3 -I tests/wzorcowe/zakupy-csv-licz.py [wzorzec]
Wzorzec: `ceny-dom` (domyślnie; porównanie ze scenariusza „stare-bez”) albo `ceny-dom-pietrowy` (E18-04; materiały
z wejścia `materialy`, porównanie ze scenariusza „scenariuszPorownania” — tu „swieze”, bo część cen jest nieaktualna).
"""
import csv, io, json, os, sys
K = os.path.dirname(os.path.abspath(__file__))
L = lambda n: json.load(open(os.path.join(K, n), encoding='utf8'))
NAZWA = sys.argv[1] if len(sys.argv) > 1 else 'ceny-dom'
WEJSCIE = L(NAZWA + '.zakupy-wejscie.json')
costs = L(NAZWA + '.planer.json')['costs']
mat = {m['id']: m for m in L(WEJSCIE.get('materialy', 'ceny-dom.materialy-fikcyjne.json'))['materialy']}
oczek = {s['nazwa']: s for s in L(NAZWA + '.zakupy-oczekiwane.json')['scenariusze']}
sklepy = costs['shops']
SK = {s['id']: s['name'] for s in sklepy}
JEDN = {'szt': 'szt.', 'opak': 'opak.', 'kg': 'kg', 't': 't', 'm': 'm', 'm2': 'm²', 'm3': 'm³', 'l': 'l', 'kpl': 'kpl.'}
ZRODLA = {'receipt': 'paragon', 'shelf': 'cena z półki', 'website': 'strona sklepu', 'offer': 'oferta', 'phone': 'telefon', 'other': 'inne'}
BOM = '﻿'
N = lambda s: ('n', s)


def zl(gr):
    return ('-' if gr < 0 else '') + '%d,%02d' % (abs(gr) // 100, abs(gr) % 100)


def guard(t):
    return "'" + t if t[:1] in ('=', '+', '-', '@', '\t', '\r') else t


def zapisz(nazwa, wiersze):
    out = io.StringIO()
    w = csv.writer(out, delimiter=';', lineterminator='\r\n', quoting=csv.QUOTE_MINIMAL)
    for r in wiersze:
        w.writerow([c[1] if isinstance(c, tuple) else guard(c) for c in r])
    with open(os.path.join(K, nazwa), 'w', encoding='utf8', newline='') as f:
        f.write(BOM + out.getvalue())


# --- zakupy: swieze / najtaniej ---
sc = oczek['swieze']
ilosci = {l['materialId']: l['ilosc'] for l in sc['lista']}
kupione = {l['materialId']: l['kupione'] for l in sc['lista']}
sklep_reczny = {l['materialId']: l['sklepId'] for l in sc['lista']}
ceny = {(p['materialId'], c['sklepId']): c['bruttoGr'] for p in sc['porownanie'] for c in p['ceny']}
kosz = sc['koszyki']['najtaniej']['koszyki']
w1 = [['Materiał', 'Ilość', 'Jednostka', 'Sklep', 'Cena brutto (zł)', 'Wartość (zł)', 'Kupione']]
for l in sc['lista']:
    m = mat[l['materialId']]
    q = l['ilosc']
    wk = [k for k in kosz if l['materialId'] in k['pozycje']]
    base = [m['nazwa'], '' if q is None else N(str(q)), JEDN[m['jednostkaZakupu']]]
    kup = 'tak' if l['kupione'] else 'nie'
    if not wk:
        w1.append(base + ['' if l['sklepId'] is None else SK[l['sklepId']], '', '', kup])
    for k in wk:
        c = ceny[(l['materialId'], k['sklepId'])]
        w1.append(base + [SK[k['sklepId']], N(zl(c)), N(zl(c * q)), kup])
for k in kosz:
    if k['dostawaGr']:
        w1.append(['Dostawa', '', '', SK[k['sklepId']], '', N(zl(k['dostawaGr'])), ''])
zapisz(NAZWA + '.zakupy.csv', w1)

# --- porównanie: stare-bez ---
sc = oczek[WEJSCIE.get('scenariuszPorownania', 'stare-bez')]
ilosci = {l['materialId']: l['ilosc'] for l in sc['lista']}
UWAGI = {'netto-bez-stawki': 'netto bez znanej stawki VAT', 'inna-jednostka': 'inna jednostka niż zakup'}
naglowek = ['Materiał', 'Ilość', 'Jednostka']
for s in sklepy:
    naglowek += [s['name'] + ' — cena brutto (zł)', s['name'] + ' — uwaga']
naglowek += ['Najtańszy sklep', 'Najtańsza cena brutto (zł)', 'Różnica do najdroższej (zł)']
w2 = [naglowek]
for p in sc['porownanie']:
    m = mat[p['materialId']]
    q = ilosci[p['materialId']]
    r = [m['nazwa'], '' if q is None else N(str(q)), JEDN[m['jednostkaZakupu']]]
    for s in sklepy:
        c = next((x for x in p['ceny'] if x['sklepId'] == s['id']), None)
        if c is None:
            r += ['', '']
            continue
        uw = UWAGI[c['powodBraku']] if c['powodBraku'] else ('nieaktualna' if c['nieaktualne'] else '')
        r += ['' if c['bruttoGr'] is None else N(zl(c['bruttoGr'])), uw]
    r += [SK[p['najtanszy']] if p['najtanszy'] else '', N(zl(p['najtanszyGr'])) if p['najtanszy'] else '',
          '' if p['roznicaGr'] is None else N(zl(p['roznicaGr']))]
    w2.append(r)
zapisz(NAZWA + '.porownanie.csv', w2)

# --- notowania ---
w3 = [['Rodzaj celu', 'Cel', 'Sklep', 'Data', 'Cena (zł)', 'Cena zawiera VAT', 'Jednostka', 'Źródło', 'Uwaga do źródła', 'Produkt', 'Kod']]
for n in sorted(costs['quotes'], key=lambda n: (n['target']['kind'], n['target']['id'], n['shopId'],
                                                 [-ord(ch) for ch in n['date']], n['id'])):
    t = n['target']
    cel = mat[t['id']]['nazwa'] if t['kind'] == 'material' and t['id'] in mat else t['id']
    w3.append(['materiał' if t['kind'] == 'material' else 'pozycja cennika', cel, SK[n['shopId']], n['date'], N(zl(n['amount'])),
               'tak' if n['includesVat'] else 'nie', JEDN[n['unit']], ZRODLA[n['source']['kind']], n['source'].get('note', ''),
               n.get('product', ''), n.get('code', '')])
zapisz(NAZWA + '.notowania.csv', w3)
