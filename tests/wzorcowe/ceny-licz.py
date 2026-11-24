#!/usr/bin/env python3
"""Niezależny rachunek bazy cen wzorca `ceny-dom` (E18-01c) — NIE używa kodu aplikacji.

Wejście: ceny-dom.planer.json (`costs.shops/quotes/prices/vatRates`), kosztorys-dom.ceny-fikcyjne.json
(cennik), ../../dane/ceny/materialy.json i baza-cen.json (próg nieaktualności). Dzień: 2026-06-01.
Reguły: historia = data malejąco, potem id rosnąco; aktualne = najnowsze z datą <= dzień per sklep
(kolejność sklepów jak w costs.shops), nieaktualne gdy wiek w dniach > próg; brutto: z VAT = kwota,
netto = kwota + (2·kwota·st + 10⁴) // 2·10⁴, netto bez stawki → null; zmiana = dwa najnowsze
notowania jednego sklepu i celu (ta sama jednostka i podstawa VAT), połowa od zera w pb.
Uruchomienie: python3 -I tests/wzorcowe/ceny-licz.py [wzorzec]; potem prettier --write na wyniku.
Wzorzec (domyślnie `ceny-dom`; `ceny-dom-pietrowy` z E18-04 — cennik z kosztorys-dom-pietrowy, dzień 2027-09-15).
"""
import datetime, json, os, sys
K = os.path.dirname(os.path.abspath(__file__))
L = lambda *s: json.load(open(os.path.join(K, *s), encoding='utf8'))
NAZWA = sys.argv[1] if len(sys.argv) > 1 else 'ceny-dom'
CENNIK, DZIEN = {'ceny-dom': ('kosztorys-dom.ceny-fikcyjne.json', '2026-06-01'),
                 'ceny-dom-pietrowy': ('kosztorys-dom-pietrowy.ceny-fikcyjne.json', '2027-09-15')}[NAZWA]
costs = L(NAZWA + '.planer.json')['costs']
cennik = {x['id']: x for x in L(CENNIK)['pozycje']}
mater = {x['id']: x for x in L('..', '..', 'dane', 'ceny', 'materialy.json')['materialy']}
PROG = L('..', '..', 'dane', 'ceny', 'baza-cen.json')['dniAktualnosci']
quotes, shops = costs['quotes'], [s['id'] for s in costs['shops']]
dni = lambda a: datetime.date.fromisoformat(a).toordinal()


def cel(t):
    if t['kind'] == 'price-item' and t['id'] in cennik:
        c = cennik[t['id']]
        return c['jednostka'], c['stawkaVat']
    if t['kind'] == 'material' and t['id'] in mater:
        m = mater[t['id']]
        return m['jednostkaZakupu'], m['stawkaVat']
    return None


def hist(k, sklep=None):
    h = [n for n in quotes if (n['target']['kind'] + ':' + n['target']['id']) == k and (sklep is None or n['shopId'] == sklep)]
    return sorted(h, key=lambda n: (-dni(n['date']), n['id']))


klucze = sorted({n['target']['kind'] + ':' + n['target']['id'] for n in quotes})
historia = {k: [n['id'] for n in hist(k)] for k in klucze}
aktualne = {}
for k in klucze:
    naj = {}
    for n in hist(k):
        if n['date'] > DZIEN or n['shopId'] in naj:
            continue
        naj[n['shopId']] = n
    aktualne[k] = [
        dict(sklepId=s, notowanieId=naj[s]['id'], wiekDni=dni(DZIEN) - dni(naj[s]['date']),
             nieaktualne=dni(DZIEN) - dni(naj[s]['date']) > PROG)
        for s in shops if s in naj
    ]
brutto = {}
for n in quotes:
    c = cel(n['target'])
    st = costs['vatRates'].get(c[1]) if c else None
    if n['includesVat']:
        brutto[n['id']] = n['amount']
    elif st is None:
        brutto[n['id']] = None
    else:
        brutto[n['id']] = n['amount'] + (2 * n['amount'] * st + 10000) // 20000
zmiany = {}
for k in klucze:
    for s in shops:
        h = hist(k, s)
        if len(h) < 2:
            continue
        a, b = h[0], h[1]
        if a['unit'] != b['unit'] or a['includesVat'] != b['includesVat']:
            zmiany[k + ':' + s] = None
            continue
        d = a['amount'] - b['amount']
        bp = (2 * abs(d) * 10000 + b['amount']) // (2 * b['amount'])
        zmiany[k + ':' + s] = dict(roznicaGr=d, roznicaBp=-bp if d < 0 else bp)
ost = []
for n in quotes:
    c = cel(n['target'])
    if c is None:
        ost.append(('nieznany-cel', n['id']))
    elif c[0] != n['unit']:
        ost.append(('inna-jednostka', n['id']))
    if n['date'] > DZIEN:
        ost.append(('data-z-przyszlosci', n['id']))
ids = {n['id'] for n in quotes}
for k, v in costs['prices'].items():
    if 'quoteId' in v and v['quoteId'] not in ids:
        ost.append(('usuniete-notowanie', k))
ost = [dict(rodzaj=r, id=i) for r, i in sorted(ost)]
wynik = dict(opis=f'Oczekiwania bazy cen wzorca {NAZWA} (ceny-licz.py, dzień {DZIEN}, próg z dane/ceny/baza-cen.json).',
             dzien=DZIEN, dniAktualnosci=PROG, historia=historia, aktualne=aktualne, brutto=brutto,
             zmiany=zmiany, ostrzezenia=ost)
json.dump(wynik, open(os.path.join(K, NAZWA + '.ceny-oczekiwane.json'), 'w', encoding='utf8'), ensure_ascii=False, indent=2)
print(len(klucze), 'celów,', len(quotes), 'notowań,', len(ost), 'ostrzeżeń')
