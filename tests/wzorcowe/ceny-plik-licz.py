#!/usr/bin/env python3
"""Niezależny rachunek pliku bazy cen wzorca `ceny-dom` (E18-01d) — NIE używa kodu aplikacji.

Wejście: ceny-dom.planer.json (`costs.shops/quotes`). Wyjście: ceny-dom.ceny.json — format
`planer-ceny` v1, `exported` 2026-06-01, klucze w stałej kolejności, wcięcie 2, końcowy `\\n`.
Uruchomienie: python3 -I tests/wzorcowe/ceny-plik-licz.py; potem prettier --check na wyniku.
"""
import json, os
K = os.path.dirname(os.path.abspath(__file__))
costs = json.load(open(os.path.join(K, 'ceny-dom.planer.json'), encoding='utf8'))['costs']


def wybierz(d, klucze):
    return {k: d[k] for k in klucze if k in d}


def sklep(s):
    o = wybierz(s, ['id', 'name', 'region', 'kind', 'searchUrl'])
    if 'delivery' in s:
        o['delivery'] = wybierz(s['delivery'], ['amount', 'includesVat'])
    if 'note' in s:
        o['note'] = s['note']
    return o


def notowanie(n):
    o = wybierz(n, ['id'])
    o['target'] = wybierz(n['target'], ['kind', 'id'])
    o.update(wybierz(n, ['shopId', 'amount', 'includesVat', 'unit', 'date']))
    o['source'] = wybierz(n['source'], ['kind', 'note'])
    o.update(wybierz(n, ['product', 'code']))
    return o


plik = dict(format='planer-ceny', version=1, exported='2026-06-01',
            shops=[sklep(s) for s in costs['shops']], quotes=[notowanie(n) for n in costs['quotes']])
with open(os.path.join(K, 'ceny-dom.ceny.json'), 'w', encoding='utf8', newline='\n') as f:
    f.write(json.dumps(plik, ensure_ascii=False, indent=2) + '\n')
print(len(plik['shops']), 'sklepów,', len(plik['quotes']), 'notowań')
