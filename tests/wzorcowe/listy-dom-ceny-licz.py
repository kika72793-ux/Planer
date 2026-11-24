#!/usr/bin/env python3
"""Niezależny rachunek cen punktów list wzorca `listy-dom` (E21-03c) — NIE używa kodu aplikacji.

Wejście: kosztorys-dom.planer.json (`costs`) i kosztorys-dom.kosztorys.json (ręcznie liczony
kosztorys, E17-02b). Nakłada na `costs` powiązania z punktami (`checkItemId`) i zapisuje:
  listy-dom.ceny-koszty.json     — `costs` wzorca (6 wydatków i 2 pozycje własne z checkItemId),
  listy-dom.ceny-oczekiwane.json — pozycjeCennika punktów (wejście testu) i ceny punktów.
Wszystko brutto, zwrot odejmowany; wydatek netto bez stawki liczony jak brutto;
VAT od netto: (2·netto·st + 10⁴) // 2·10⁴. Uruchomienie: python3 -I tests/wzorcowe/listy-dom-ceny-licz.py
"""
import json, os, copy
K = os.path.dirname(os.path.abspath(__file__))
L = lambda n: json.load(open(os.path.join(K, n), encoding='utf8'))
costs = copy.deepcopy(L('kosztorys-dom.planer.json')['costs'])
kosztorys = L('kosztorys-dom.kosztorys.json')['pozycje']

POZYCJE_CENNIKA = {
    'sz-szalunki': ['fundament-komplet'],
    'sz-zbrojenie-uklad': ['okna-material', 'okna-robocizna'],
    't-pr-projektant': ['strop-komplet'],
    't-dz-przylaczenia': ['nie-ma-w-cenniku'],
}
WYDATKI = {'e-01': 't-dz-ocena', 'e-02': 't-dz-ocena', 'e-03': 't-dz-ocena',
           'e-04': 't-fin-budzet', 'e-05': 'sz-szalunki', 'e-06': 'moj-wykop001'}
WLASNE = {'wlasna-1': 't-pr-projektant', 'wlasna-2': 'moj-wykop001'}
for e in costs['expenses']:
    if e['id'] in WYDATKI:
        e['checkItemId'] = WYDATKI[e['id']]
    if e['id'] == 'e-04':
        e['stageId'] = 'finanse'  # wydatek etapu list, nie procesu
for it in costs['items']:
    it['checkItemId'] = WLASNE[it['id']]

brutto_poz = {}
for p in kosztorys:
    if '|' in p['klucz']:
        i = p['klucz'].split('|')[1]
        brutto_poz[i] = brutto_poz.get(i, 0) + p['bruttoGr']
brutto_wl = {p['klucz'].split('/')[1]: p['bruttoGr'] for p in kosztorys if p['klucz'].startswith('wlasna/')}


def brutto_wydatku(e):
    if e['includesVat']:
        return e['amount']
    st = costs['vatRates'].get(e.get('vatKey'))
    return e['amount'] if st is None else e['amount'] + (2 * e['amount'] * st + 10000) // 20000


ceny = {}
def wpis(i):
    return ceny.setdefault(i, {'model': 0, 'wierszy': 0, 'wlasne': 0, 'wlasnych': 0, 'wydatki': 0})
for punkt, poz in POZYCJE_CENNIKA.items():
    for i in poz:
        n = sum(1 for p in kosztorys if p['klucz'].endswith('|' + i))
        if n:
            w = wpis(punkt); w['model'] += brutto_poz[i]; w['wierszy'] += n
for iid, punkt in WLASNE.items():
    w = wpis(punkt); w['wlasne'] += brutto_wl[iid]; w['wlasnych'] += 1
for e in costs['expenses']:
    if 'checkItemId' in e:
        b = brutto_wydatku(e)
        wpis(e['checkItemId'])['wydatki'] += -b if e['kind'] == 'refund' else b
wynik = {}
for i, w in sorted(ceny.items()):
    wynik[i] = {
        'planGr': None if w['wierszy'] + w['wlasnych'] == 0 else w['model'] + w['wlasne'],
        'zModeluGr': w['model'], 'wlasneGr': w['wlasne'], 'wydatkiGr': w['wydatki'],
        'podwojne': w['wierszy'] > 0 and w['wlasnych'] > 0,
    }
json.dump(costs, open(os.path.join(K, 'listy-dom.ceny-koszty.json'), 'w', encoding='utf8'), ensure_ascii=False, indent=2)
json.dump({'pozycjeCennika': POZYCJE_CENNIKA, 'sumaPozycjiWlasnychGr': sum(brutto_wl.values()), 'ceny': wynik},
          open(os.path.join(K, 'listy-dom.ceny-oczekiwane.json'), 'w', encoding='utf8'), ensure_ascii=False, indent=2)
