#!/usr/bin/env python3
"""Budowa WEJŚCIA wzorca `ceny-dom-pietrowy` (E18-04) — NIE używa kodu aplikacji i niczego nie oczekuje.

Bierze `kosztorys-dom-pietrowy.planer.json` (E17-06) i dopisuje do `costs` bazę cen z danych poniżej
(deterministycznie, bez losowania): 5 sklepów z kosztem dostawy w 3 regionach (14, 12, PL), 120 notowań
(16 materiałów i 6 pozycji cennika; historia ≥ 5 notowań dla każdego celu), decyzje zakupowe z
`ceny-dom-pietrowy.zakupy-wejscie.json` (10 norm `usage`, 6 ilości, 8 „kupione”) i 6 cen „Użyj w kosztorysie”
(nadpisanie ceny z `quoteId`; źródło = „<sklep>, <rodzaj źródła>” jak w aplikacji). Sklepy i notowania są FIKCYJNE.
Dzień wzorca: 2027-09-15 (jak „dziś” w kosztorys-dom-pietrowy). Oczekiwane wyniki liczą osobne skrypty `*-licz.py`.
Uruchomienie: python3 -I tests/wzorcowe/ceny-dom-pietrowy-buduj.py; potem prettier --write na wyniku.
"""
import datetime, json, os
K = os.path.dirname(os.path.abspath(__file__))
L = lambda n: json.load(open(os.path.join(K, n), encoding='utf8'))
DZIEN = datetime.date(2027, 9, 15)
proj = L('kosztorys-dom-pietrowy.planer.json')
wej = L('ceny-dom-pietrowy.zakupy-wejscie.json')
cennik = {x['id']: x['jednostka'] for x in L('kosztorys-dom-pietrowy.ceny-fikcyjne.json')['pozycje']}
mater = {x['id']: x['jednostkaZakupu'] for x in L('../../dane/ceny/materialy.json')['materialy']}

SKLEPY = [
    dict(id='sklep-a', name='Sklep A (fikcyjny)', region='14', kind='store', delivery=dict(amount=2000, includesVat=True)),
    dict(id='hurtownia-b', name='Hurtownia B (fikcyjna)', region='14', kind='wholesale', delivery=dict(amount=15000, includesVat=False)),
    dict(id='sklep-online-c', name='Sklep online C (fikcyjny)', region='PL', kind='online', delivery=dict(amount=2500, includesVat=True),
         note='dostawa kurierem'),
    dict(id='sklep-d', name='Sklep D (fikcyjny)', region='12', kind='other', delivery=dict(amount=1000, includesVat=True)),
    dict(id='hurtownia-e', name='Hurtownia E (fikcyjna)', region='12', kind='wholesale', delivery=dict(amount=9900, includesVat=True)),
]
ZRODLA = ['receipt', 'shelf', 'website', 'offer', 'phone', 'other']
ETYKIETY = dict(receipt='paragon', shelf='cena z półki', website='strona sklepu', offer='oferta', phone='telefon', other='inne')
# (rodzaj celu, id, cena brutto bazowa w gr, liczba notowań) — kolejność = kolejność id notowań
CELE = ([('material', m, c, n) for m, c, n in [
    ('beton-fundamentowy', 31000, 8), ('stal-zbrojeniowa', 450, 8), ('bloczki-scienne', 650, 8),
    ('zaprawa-murarska', 80, 4), ('bloczki-dzialowe', 520, 4), ('plyta-gipsowo-kartonowa', 2800, 4), ('farba-wewnetrzna', 3200, 4),
    ('tynk-gipsowy', 120, 4), ('klej-do-plytek', 180, 4), ('plytki-podlogowe', 9500, 4), ('okno-pcv', 85000, 4),
    ('drzwi-zewnetrzne', 190000, 4), ('drzwi-wewnetrzne', 42000, 4), ('blacha-dachowa', 6800, 4), ('siatka-ogrodzeniowa', 1900, 4),
    ('slupki-ogrodzeniowe', 3500, 4)]] +
    [('price-item', m, c, n) for m, c, n in [
        ('fundament-komplet', 120000, 8), ('strop-komplet', 38000, 8), ('posadzka-robocizna', 6500, 7),
        ('sciany-wewnetrzne-komplet', 9000, 7), ('drzwi-wewnetrzne-material', 42000, 7), ('schody-komplet', 1500000, 7)]])
assert sum(n for *_, n in CELE) == 120
# wyjątki (indeks celu, k): inna jednostka (świeże notowanie), ten sam dzień w tym samym sklepie (remis rozstrzyga id)
INNA_JEDNOSTKA = {('zaprawa-murarska', 1): ('t', 2), ('plyta-gipsowo-kartonowa', 2): ('szt', 3)}
REMIS = ('beton-fundamentowy', 6, 1)  # k=6 w tym samym dniu co k=1 (ten sam sklep)

quotes, nr = [], 0
for i, (rodzaj, cel, baza, n) in enumerate(CELE):
    jedn = mater[cel] if rodzaj == 'material' else cennik[cel]
    dni = []
    for k in range(n):
        d = (3 + 11 * i + 37 * k) % 130 + 1
        if (cel, k) in INNA_JEDNOSTKA:
            d = INNA_JEDNOSTKA[(cel, k)][1]
        dni.append(d)
    if cel == REMIS[0]:
        dni[REMIS[1]] = dni[REMIS[2]]
    for k in range(n):
        s = (i + k) % 5
        brutto = baza * (85 + (7 * i + 5 * s) % 13 + (130 - dni[k]) // 15) // 100 + k
        netto = (i + s + k) % 5 == 3
        kwota = brutto * 100 // 111 if netto else brutto
        nr += 1
        zr = dict(kind=ZRODLA[(i + 2 * k) % 6])
        if (i + k) % 7 == 0:
            zr['note'] = 'uwaga %d' % nr
        n_ = dict(id='notow-%03d' % nr, target=dict(kind=rodzaj, id=cel), shopId=SKLEPY[s]['id'], amount=kwota, includesVat=not netto,
                  unit=INNA_JEDNOSTKA[(cel, k)][0] if (cel, k) in INNA_JEDNOSTKA else jedn,
                  date=(DZIEN - datetime.timedelta(days=dni[k])).isoformat(), source=zr)
        if (i * 3 + k) % 11 == 0:
            n_['product'] = 'Produkt %d' % nr
            n_['code'] = 'K-%03d' % nr
        quotes.append(n_)
assert len({(q['target']['id'], q['shopId'], q['date'], q['amount'], q['unit']) for q in quotes}) == 120


def najnowsze(cel, sklep):
    h = [q for q in quotes if q['target']['id'] == cel and q['shopId'] == sklep]
    return sorted(h, key=lambda q: (-datetime.date.fromisoformat(q['date']).toordinal(), q['id']))[0]


# 6 cen „Użyj w kosztorysie”: najnowsze notowanie wybranego sklepu dla pozycji cennika
prices = dict(proj['costs']['prices'])
for j, (rodzaj, cel, _, _) in enumerate(c for c in CELE if c[0] == 'price-item'):
    sklep = SKLEPY[(j * 2) % 5]
    q = najnowsze(cel, sklep['id']) if any(x['target']['id'] == cel and x['shopId'] == sklep['id'] for x in quotes) else None
    if q is None:  # sklep bez notowania tej pozycji → następny sklep
        sklep = next(s for s in SKLEPY if any(x['target']['id'] == cel and x['shopId'] == s['id'] for x in quotes))
        q = najnowsze(cel, sklep['id'])
    prices[cel] = dict(amount=q['amount'], includesVat=q['includesVat'], date=q['date'],
                       source=sklep['name'] + ', ' + ETYKIETY[q['source']['kind']], quoteId=q['id'])
assert len(prices) == len(proj['costs']['prices']) + 6

costs = dict(proj['costs'])
costs['prices'] = prices
costs['shops'] = SKLEPY
costs['quotes'] = quotes
costs['purchases'] = wej['purchases']
proj['costs'] = costs
with open(os.path.join(K, 'ceny-dom-pietrowy.planer.json'), 'w', encoding='utf8') as f:
    json.dump(proj, f, ensure_ascii=False, indent=2)
    f.write('\n')
print(len(SKLEPY), 'sklepów,', len(quotes), 'notowań,', len(prices), 'cen użytkownika,', len(wej['purchases']), 'decyzji')
