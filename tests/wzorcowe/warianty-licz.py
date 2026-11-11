#!/usr/bin/env python3
"""Niezależny rachunek porównania wariantów dla wzorca `kosztorys-dom` (E17-04a) — NIE używa kodu aplikacji.

Dla grupy g-sciany (element sciany-zewnetrzne) liczy brutto elementu przy każdym wariancie:
ilości z budowa-dom-pietrowy.przedmiar.json, ceny z kosztorys-dom.ceny-fikcyjne.json (region 14,
nadpisania użytkownika z costs.prices), stawki z costs.vatRates; zaokrąglenie połowy w górę raz
na pozycję (jak w kosztorys-licz.py). Różnica = brutto wariantu − brutto wybranego (costs.variants).
Uruchomienie: python3 -I tests/wzorcowe/warianty-licz.py
"""
import json, os
K = os.path.dirname(os.path.abspath(__file__))
L = lambda n: json.load(open(os.path.join(K, n), encoding='utf8'))
prz = L('budowa-dom-pietrowy.przedmiar.json')['pozycje']
cen = {c['id']: c for c in L('kosztorys-dom.ceny-fikcyjne.json')['pozycje']}
grupa = L('kosztorys-dom.warianty-fikcyjne.json')['grupy'][0]
costs = L('kosztorys-dom.planer.json')['costs']
DZ = {'m': 1000, 'm2': 10**6, 'm3': 10**9, 'szt': 1, 'kpl': 1}
MIARA = {'m': 'dlugoscMm', 'm2': 'poleMm2', 'm3': 'objetoscMm3', 'szt': 'sztuki'}


def brutto(c, p):
    j = c['jednostka']
    q = p['miary'].get('sztuki', 1) if j == 'kpl' else p['miary'][MIARA[j]]
    reg = [x for x in c['ceny'] if x['region'] == costs['region']]
    x = max(reg, key=lambda x: x['data']) if reg else max(c['ceny'], key=lambda x: x['data'])
    D = 10000 * DZ[j]
    w = (2 * q * 10000 * x['kwotaGr'] + D) // (2 * D)
    st = costs['vatRates'][c['stawkaVat']]
    if x['zawieraVat']:
        return w
    return w + (2 * w * st + 10000) // 20000


wyniki = []
for w in grupa['warianty']:
    suma = sum(brutto(cen[pid], p) for p in prz if p['element'] == grupa['element'] for pid in w['pozycje'])
    wyniki.append(dict(wariantId=w['id'], bruttoGr=suma))
wybrany = costs['variants'][grupa['id']]
ref = next(w['bruttoGr'] for w in wyniki if w['wariantId'] == wybrany)
for w in wyniki:
    w['wybrany'] = w['wariantId'] == wybrany
    w['roznicaDoWybranegoGr'] = w['bruttoGr'] - ref
res = dict(opis='Porównanie wariantów grupy g-sciany na wzorcu kosztorys-dom (wybrany: w-robocizna). Liczone skryptem warianty-licz.py.',
           grupaId=grupa['id'], warianty=wyniki)
with open(os.path.join(K, 'kosztorys-dom.warianty.json'), 'w', encoding='utf8') as f:
    json.dump(res, f, ensure_ascii=False, indent=2); f.write('\n')
print(wyniki)
