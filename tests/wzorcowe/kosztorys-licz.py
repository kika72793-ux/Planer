#!/usr/bin/env python3
"""Niezależny rachunek kosztorysu wzorca `kosztorys-dom` (E17-02b) — NIE używa kodu aplikacji.

Wejście: budowa-dom-pietrowy.przedmiar.json (ręczny przedmiar), kosztorys-dom.ceny-fikcyjne.json,
kosztorys-dom.warianty-fikcyjne.json i `costs` z kosztorys-dom.planer.json. Arytmetyka całkowita
Pythona (dowolna precyzja), zaokrąglenie połowy w górę raz na pozycję:
  wartość = (2·q·(10⁴+zapas)·cena + D) // (2D), D = 10⁴·dzielnik;
  z VAT:  netto = (2·10⁴·brutto + (10⁴+st)) // (2(10⁴+st)); bez VAT: VAT = (2·netto·st + 10⁴) // 2·10⁴.
Uruchomienie: python3 -I tests/wzorcowe/kosztorys-licz.py
"""
import json, os
K = os.path.dirname(os.path.abspath(__file__))
L = lambda n: json.load(open(os.path.join(K, n), encoding='utf8'))
prz = L('budowa-dom-pietrowy.przedmiar.json')['pozycje']
cen = L('kosztorys-dom.ceny-fikcyjne.json')['pozycje']
wk = L('kosztorys-dom.warianty-fikcyjne.json')['grupy']
costs = L('kosztorys-dom.planer.json')['costs']
DZ = {'m': 1000, 'm2': 10**6, 'm3': 10**9, 'szt': 1, 'kpl': 1}
MIARA = {'m': 'dlugoscMm', 'm2': 'poleMm2', 'm3': 'objetoscMm3', 'szt': 'sztuki'}
dozwolone = {}
for g in wk:
    w = next(x for x in g['warianty'] if x['id'] == costs['variants'][g['id']])
    dozwolone[g['element']] = set(w['pozycje'])
out, niepelny = [], False


def wartosc(q, j, zapas, cena):
    D = 10000 * DZ[j]
    return (2 * q * (10000 + zapas) * cena + D) // (2 * D)


def rozlicz(w, z_vat, st):
    if st is None:
        return w, 0, w
    if z_vat:
        n = (2 * 10000 * w + (10000 + st)) // (2 * (10000 + st))
        return n, w - n, w
    v = (2 * w * st + 10000) // 20000
    return w, v, w + v


for p in prz:
    for c in cen:
        if c['element'] != p['element']:
            continue
        if p['element'] in dozwolone and c['id'] not in dozwolone[p['element']]:
            continue
        j = c['jednostka']
        q = p['miary'].get('sztuki', 1) if j == 'kpl' else p['miary'][MIARA[j]]
        if c['id'] in costs['prices']:
            u = costs['prices'][c['id']]
            cena, zv = u['amount'], u['includesVat']
        else:
            reg = [x for x in c['ceny'] if x['region'] == costs['region']]
            x = max(reg, key=lambda x: x['data']) if reg else max(c['ceny'], key=lambda x: x['data'])
            cena, zv = x['kwotaGr'], x['zawieraVat']
        n, v, b = rozlicz(wartosc(q, j, c.get('zapasBp', 0), cena), zv, costs['vatRates'][c['stawkaVat']])
        out.append(dict(klucz=p['klucz'] + '|' + c['id'], etap=c['etap'], ilosc=q, cenaGr=cena, nettoGr=n, vatGr=v, bruttoGr=b))
for it in costs['items']:
    st = costs['vatRates'].get(it.get('vatKey', ''))
    n, v, b = rozlicz(wartosc(it['quantity'], it['unit'], 0, it['unitPrice']), it['includesVat'], st)
    niepelny |= st is None
    out.append(dict(klucz='wlasna/' + it['id'], etap=it['stageId'], ilosc=it['quantity'], cenaGr=it['unitPrice'], nettoGr=n, vatGr=v, bruttoGr=b))
etapy = {}
for o in out:
    e = etapy.setdefault(o['etap'], dict(nettoGr=0, vatGr=0, bruttoGr=0, pozycji=0))
    for k in ('nettoGr', 'vatGr', 'bruttoGr'):
        e[k] += o[k]
    e['pozycji'] += 1
razem = {k: sum(o[k] for o in out) for k in ('nettoGr', 'vatGr', 'bruttoGr')}
res = dict(opis='Kosztorys wzorca kosztorys-dom: przedmiar ręczny × cennik fikcyjny (region 14, 3 nadpisania cen, '
          '2 pozycje własne, wariant „tylko robocizna” ścian zewnętrznych, stawki wpisane przez użytkownika: '
          'vat-podstawowa 1000 pb, vat-obnizona-budownictwo 500 pb; pozycja własna 2 bez klucza stawki → netto, kosztorys niepełny). '
          'Liczone skryptem kosztorys-licz.py.', niepelny=niepelny, pozycje=out, etapy=etapy, razem=razem)
with open(os.path.join(K, 'kosztorys-dom.kosztorys.json'), 'w', encoding='utf8') as f:
    json.dump(res, f, ensure_ascii=False, indent=2); f.write('\n')
print(razem, len(out))
