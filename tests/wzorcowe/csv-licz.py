#!/usr/bin/env python3
"""Niezależny rachunek plików CSV wzorca `kosztorys-dom` (E17-05a) — NIE używa kodu aplikacji.

Wejście: pliki ręczne i dane wzorca (przedmiar, cennik fikcyjny, costs, kosztorys.json, budzet.json)
oraz katalog mebli `dane/meble/katalog.json`, z którym liczy aplikacja (E17-06, W3): mebel z katalogu
nie ma uwagi, mebel spoza katalogu ma uwagę „Mebel „…” spoza katalogu — bez kategorii”. Cennik
fikcyjny ma jedną pozycję mebli bez dopasowania po kategorii, więc kwoty od katalogu nie zależą.
Wyjście (UTF-8 z BOM, `;`, CRLF, przecinek dziesiętny, moduł `csv` Pythona): kosztorys-dom.kosztorys.csv,
kosztorys-dom.wydatki.csv, kosztorys-dom.budzet.csv.
Uruchomienie: python3 -I tests/wzorcowe/csv-licz.py
"""
import csv, io, json, os
K = os.path.dirname(os.path.abspath(__file__))
L = lambda n: json.load(open(os.path.join(K, n), encoding='utf8'))
prz = L('budowa-dom-pietrowy.przedmiar.json')['pozycje']
# Kolejność wierszy = kolejność generowania przedmiaru w aplikacji (opisana w przedmiar.ts): obiekt;
# fundament, ściany zewnętrzne, szczytowe, otwory (kondygnacja, drzwi przed oknami), strop, schody,
# wykończenia (kondygnacja, posadzka/sufit/ściany), meble (po catalogId), dach, okna dachowe;
# na końcu ściany działowe i drzwi wewnętrzne (kondygnacja, ściany przed drzwiami).
PODSTAWA = {'fundament': 0, 'sciany-zewnetrzne': 1, 'sciany-szczytowe': 2, 'drzwi-zewnetrzne': 3, 'okna': 3, 'strop': 4,
            'schody': 5, 'posadzka': 6, 'sufit': 6, 'sciany-wewnetrzne': 6, 'mebel': 7, 'dach': 8, 'okna-dachowe': 9,
            'sciany-dzialowe': 10, 'drzwi-wewnetrzne': 10}
PW = {'posadzka': 0, 'sufit': 1, 'sciany-wewnetrzne': 2}
KOND = {'dom-1-parter': 0, 'dom-1-pietro': 1}
# Pomieszczenia od największego pola (kolejność grup wykończeń w aplikacji): (posadzka, sufit, ściany).
POKOJE = {
    'dom-1-parter': [('deska-ciemna', 'plyta-gk-malowana', 'farba-ciepla-beige'),  # salon 17 972 500
                     ('plytki-gres-grafit', 'plyta-gk-malowana', 'farba-jasnoszara'),  # kuchnia 17 858 750
                     ('plytki-gres-jasne', 'plyta-gk-malowana', 'farba-biala'),  # hol 14 332 500
                     ('panele-laminowane', 'plyta-gk-malowana', 'farba-biala')],  # pokój 14 218 750
    'dom-1-pietro': [('plytki-gres-jasne', 'plyta-gk-malowana', 'farba-biala'),  # hol 25 560 000
                     ('panele-laminowane', 'plyta-gk-malowana', 'farba-ciepla-beige'),  # sypialnia 13 042 500
                     ('plytki-gres-grafit', 'plyta-gk-malowana', 'plytki-scienne-biale'),  # łazienka 12 765 000
                     ('panele-laminowane', 'plyta-gk-malowana', 'farba-biala')],  # pokój 12 487 500
}


def kolejnosc(p):
    e = p['element']
    czesci = p['klucz'].split('/')
    kond = KOND.get(czesci[2], 0) if len(czesci) > 2 else 0
    if e in ('drzwi-zewnetrzne', 'okna'):
        return (PODSTAWA[e], kond, 0 if e == 'drzwi-zewnetrzne' else 1, p['klucz'])
    if e in PW:
        mat = p['klucz'].split('/')[3].split('|')[0]
        pierwszy = next(i for i, r in enumerate(POKOJE[czesci[2]]) if r[PW[e]] == mat)
        return (PODSTAWA[e], kond, PW[e], pierwszy)
    if e in ('sciany-dzialowe', 'drzwi-wewnetrzne'):
        return (PODSTAWA[e], kond, 0 if e == 'sciany-dzialowe' else 1, p['klucz'])
    return (PODSTAWA[e], kond, 0, p['klucz'])


prz = sorted(prz, key=kolejnosc)
cen = L('kosztorys-dom.ceny-fikcyjne.json')['pozycje']
wk = L('kosztorys-dom.warianty-fikcyjne.json')['grupy']
costs = L('kosztorys-dom.planer.json')['costs']
kosz = L('kosztorys-dom.kosztorys.json')
budzet = L('kosztorys-dom.budzet.json')
KATALOG_MEBLI = {m['id'] for m in json.load(open(os.path.join(K, '..', '..', 'dane', 'meble', 'katalog.json'), encoding='utf8'))['pozycje']}
DZ = {'m': 1000, 'm2': 10**6, 'm3': 10**9, 'szt': 1, 'kpl': 1}
JEDN = {'m': 'm', 'm2': 'm²', 'm3': 'm³', 'szt': 'szt.', 'kpl': 'kpl.'}
MIARA = {'m': 'dlugoscMm', 'm2': 'poleMm2', 'm3': 'objetoscMm3', 'szt': 'sztuki'}
RODZAJ = {'material': 'materiał', 'robocizna': 'robocizna', 'komplet': 'komplet', 'wlasna': 'własna'}
BOM = '﻿'


def zl(gr):
    return ('-' if gr < 0 else '') + '%d,%02d' % (abs(gr) // 100, abs(gr) % 100)


def proc(bp):
    return '%d,%02d' % (bp // 100, bp % 100)


def ilosc(q, j):
    if DZ[j] == 1:
        return str(q)
    return '%d,%02d' % (q // DZ[j], (q % DZ[j]) * 100 // DZ[j])


def guard(t):
    return "'" + t if t[:1] in ('=', '+', '-', '@', '\t', '\r') else t


def zapisz(nazwa, wiersze):
    """wiersze: listy komórek; komórka to str (tekst, z ochroną formuł) albo ('n', str) (liczba)."""
    out = io.StringIO()
    w = csv.writer(out, delimiter=';', lineterminator='\r\n', quoting=csv.QUOTE_MINIMAL)
    for r in wiersze:
        w.writerow([c[1] if isinstance(c, tuple) else guard(c) for c in r])
    with open(os.path.join(K, nazwa), 'w', encoding='utf8', newline='') as f:
        f.write(BOM + out.getvalue())


N = lambda s: ('n', s)
dozw = {}
for g in wk:
    dozw[g['element']] = set(next(x for x in g['warianty'] if x['id'] == costs['variants'][g['id']])['pozycje'])

wiersze = [['Etap', 'Element', 'Pozycja', 'Rodzaj', 'Jednostka', 'Ilość', 'Ilość (mm/mm²/mm³/szt.)', 'Cena jednostkowa (zł)',
            'Cena zawiera VAT', 'Źródło ceny', 'Data ceny', 'Stawka VAT (%)', 'Netto (zł)', 'VAT (zł)', 'Brutto (zł)', 'Uwagi']]
wyniki = {x['klucz']: x for x in kosz['pozycje']}
for p in prz:
    for c in cen:
        if c['element'] != p['element'] or (p['element'] in dozw and c['id'] not in dozw[p['element']]):
            continue
        j = c['jednostka']
        q = p['miary'].get('sztuki', 1) if j == 'kpl' else p['miary'][MIARA[j]]
        if c['id'] in costs['prices']:
            u = costs['prices'][c['id']]
            cena, zv, data = u['amount'], u['includesVat'], u['date']
            zr = 'Twoja' + (': ' + u['source'] if u.get('source') else '')
        else:
            reg = [x for x in c['ceny'] if x['region'] == costs['region']]
            x = max(reg, key=lambda x: x['data']) if reg else max(c['ceny'], key=lambda x: x['data'])
            cena, zv, data = x['kwotaGr'], x['zawieraVat'], x['data']
            zr = ('cennik (region)' if reg else 'cennik (cała Polska)') + ', przykładowa — sprawdź: ' + x['zrodlo']['opis']
        r = wyniki[p['klucz'] + '|' + c['id']]
        mebel = p['klucz'].split('/')[-1] if p['element'] == 'mebel' else None
        uw = ['Mebel „%s” spoza katalogu — bez kategorii' % mebel] if mebel is not None and mebel not in KATALOG_MEBLI else []
        wiersze.append([r['etap'], c['element'], c['nazwa'], RODZAJ[c['rodzaj']], JEDN[j], N(ilosc(q, j)), N(str(q)), N(zl(cena)),
                        'tak' if zv else 'nie', zr, data, N(proc(costs['vatRates'][c['stawkaVat']])),
                        N(zl(r['nettoGr'])), N(zl(r['vatGr'])), N(zl(r['bruttoGr'])), ' | '.join(uw)])
for it in costs['items']:
    r = wyniki['wlasna/' + it['id']]
    st = costs['vatRates'].get(it.get('vatKey', ''))
    uw = [] if st is not None else ['Cena z VAT bez znanej stawki — pozycja w netto' if it['includesVat'] else 'Brak stawki VAT — pozycja w netto']
    wiersze.append([it['stageId'], 'pozycja własna', it['name'], RODZAJ['wlasna'], JEDN[it['unit']],
                    N(ilosc(it['quantity'], it['unit'])), N(str(it['quantity'])), N(zl(it['unitPrice'])),
                    'tak' if it['includesVat'] else 'nie', 'Twoja', '', 'brak' if st is None else N(proc(st)),
                    N(zl(r['nettoGr'])), N(zl(r['vatGr'])), N(zl(r['bruttoGr'])), ' | '.join(uw)])
zapisz('kosztorys-dom.kosztorys.csv', wiersze)

DOK = {'invoice': 'faktura', 'receipt': 'paragon', 'other': 'inny'}
w2 = [['Data', 'Etap', 'Krok', 'Rodzaj', 'Opis', 'Płatnik', 'Dokument', 'Numer dokumentu', 'Kwota (zł)', 'Kwota zawiera VAT',
       'Klucz stawki VAT', 'Pozycja', 'Liczba skanów']]
for e in costs['expenses']:
    d = e.get('document')
    w2.append([e['date'], e['stageId'], e.get('stepId', ''), 'zwrot' if e['kind'] == 'refund' else 'wydatek', e['description'],
               e.get('payee', ''), DOK[d['kind']] if d else '', (d or {}).get('number', ''), N(zl(e['amount'])),
               'tak' if e['includesVat'] else 'nie', e.get('vatKey', ''), e.get('itemId', ''), N(str(len(e['photos'])))])
zapisz('kosztorys-dom.wydatki.csv', w2)

w3 = [['Etap', 'Plan (zł)', 'Źródło planu', 'Wydatki (zł)', 'Odchylenie (zł)', 'Odchylenie (%)', 'Etap zakończony']]
for e in budzet['etapy']:
    pl = e['planGr']
    bp = e['odchylenieBp']
    w3.append([e['etap'], '' if pl is None else N(zl(pl)), '' if pl is None else ('ręczny' if e['planZrodlo'] == 'reczny' else 'kosztorys'),
               N(zl(e['wydatkiGr'])), '' if pl is None else N(zl(e['odchylenieGr'])),
               '' if bp is None else N(('-' if bp < 0 else '') + proc(abs(bp))),
               'nie wiadomo' if e['zakonczony'] is None else ('tak' if e['zakonczony'] else 'nie')])
zapisz('kosztorys-dom.budzet.csv', w3)
