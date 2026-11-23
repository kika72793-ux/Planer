#!/usr/bin/env python3
"""Niezależny rachunek wzorca `protokoly-dom` (E22-04a) — NIE używa kodu aplikacji.

Wejście: listy-dom-pietrowy.planer.json (+ jego .reguly-fikcyjne.json), dane/budowa/protokoly.json.
Dokłada do `checks.state`: 4 protokoły (woda, co, gaz, elektryczny), 3 `repeat`, 2 `period`
(jeden z `months`, jeden bez — z odwołania `okres` punktu do reguły). Zapisuje:
  protokoly-dom.planer.json            — projekt (schemat 19),
  protokoly-dom.reguly-fikcyjne.json   — `regulyFikcyjne` (jak listy-dom-pietrowy: geometria ta sama)
                                         + `zestawOkresow` FIKCYJNY (akt TEST; okres NIE jest prawem),
  protokoly-dom.oczekiwane.json        — przypomnienia na 3 dni: z regułami fikcyjnymi i z produkcyjnymi
                                         (puste progi), oraz wyniki walidacji wpisów protokołów.
Reguły: repeat — najbliższy termin from + k·everyMonths ≥ dzień (k od 0, miesiące liczone od `from`,
dzień przycięty do końca miesiąca), pokazany, gdy ≤ 7 dni; period — koniec = from + miesiące; pokazany
jako „minął” (dni od końca, najwyżej 90) albo „kończy się” (≤ 30 dni); okres punktu typu `cykl` (dane list)
liczy kolejne terminy co tyle miesięcy jak repeat (≤ 7 dni, z `zrodlo`); okres bez wartości → „bez daty”.
Uruchomienie: python3 -I tests/wzorcowe/protokoly-dom-licz.py   (potem prettier na wynikach)
"""
import calendar
import copy
import datetime
import json
import os

K = os.path.dirname(os.path.abspath(__file__))
L = lambda p: json.load(open(p, encoding='utf8'))
S = lambda p, o: open(p, 'w', encoding='utf8').write(json.dumps(o, ensure_ascii=False, indent=2) + '\n')

proj = copy.deepcopy(L(os.path.join(K, 'listy-dom-pietrowy.planer.json')))
reg_listy = L(os.path.join(K, 'listy-dom-pietrowy.reguly-fikcyjne.json'))
rodzaje = {r['id']: r for r in L(os.path.join(K, '..', '..', 'dane', 'budowa', 'protokoly.json'))['rodzaje']}
DNI = ['2027-09-15', '2028-01-30', '2028-02-28', '2028-04-01']
HORYZONT_PO_OKRESIE = 90  # dni „okres minął” po końcu (wygoda interfejsu, nie przepis)
# typ okresu punktu ('koniec' domyślnie albo 'cykl') z danych list
TYP_OKRESU = {p['id']: p['okres'].get('typ', 'koniec')
              for f in os.listdir(os.path.join(K, '..', '..', 'dane', 'budowa', 'listy'))
              for p in L(os.path.join(K, '..', '..', 'dane', 'budowa', 'listy', f)).get('punkty', [])
              if 'okres' in p}

OKRES_FIKCYJNY_MIESIACE = 18  # wartość zmyślona, tylko do testu


def dodaj_miesiace(s, n):
    d = datetime.date.fromisoformat(s)
    idx = d.month - 1 + n
    r, m = d.year + idx // 12, idx % 12 + 1
    return datetime.date(r, m, min(d.day, calendar.monthrange(r, m)[1]))


# ------------------------------------------------------------------ projekt
st = proj['checks']['state']


def proto(i, rodzaj, on, values, wynik, kto):
    return {'id': i, 'kind': rodzaj, 'on': on, 'values': values, 'result': wynik, 'signedBy': kto}


st['in-woda-proba'] = {'protocols': [proto('pr-woda-1', 'woda', '2027-06-10',
    {'cisnienie-proby': 900, 'czas-proby': 30, 'spadek-cisnienia': 0, 'brak-przeciekow': 1}, 'pass', 'Jan Testowy')]}
st['in-co-proba'] = {'protocols': [proto('pr-co-1', 'co', '2027-06-12',
    {'cisnienie-proby': 600, 'czas-proby': 60, 'brak-przeciekow': 1}, 'pass', 'Jan Testowy')],
    'repeat': {'from': '2027-01-31', 'everyMonths': 3}}
st['in-gaz-proba'] = {'protocols': [proto('pr-gaz-1', 'gaz', '2027-06-15',
    {'cisnienie-proby': 100, 'czas-proby': 15, 'spadek-cisnienia': 0, 'brak-nieszczelnosci': 1}, 'pass', 'Ewa Testowa')]}
st['in-elektryka-pomiary'] = {'protocols': [proto('pr-el-1', 'elektryczny', '2027-06-20',
    {'rezystancja-izolacji': 500000, 'impedancja-petli': 450, 'ciaglosc-polaczen-wyrownawczych': 80,
     'rcd-prad-zadzialania': 30, 'rcd-czas-zadzialania': 25, 'napiecie-probiercze': 500}, 'fail', 'Ewa Testowa')]}
st['pb-przeglad-kominy'] = {'repeat': {'from': '2026-11-30', 'everyMonths': 12}}
st['pb-przeglad-gaz-elektryka'] = {'repeat': {'from': '2026-08-31', 'everyMonths': 6}}
st['pb-kalendarz-rekojmi'] = {**st['pb-kalendarz-rekojmi'], 'period': {'from': '2026-12-20', 'months': 12}}
st['pb-przeglad-roczny-budynku'] = {'period': {'from': '2026-03-15'}}
S(os.path.join(K, 'protokoly-dom.planer.json'), proj)

# ------------------------------------------------------- reguły fikcyjne
zestaw = {
    'id': 'PB-PROCEDURY', 'nazwa': 'Zestaw FIKCYJNY okresów (test)', 'wersja': '1.0.0', 'stanPrawnyNa': None,
    'tekstyJednolite': [], 'doUzupelnienia': [],
    'reguly': [{
        'id': 'okres-roczny-v1', 'klucz': 'pb-przeglad-roczny-budynku', 'nazwa': 'Okres fikcyjny',
        'rodzaj': 'okres-prawny',
        'akt': {'publikator': 'Dz.U.', 'rok': 2000, 'pozycja': 9999, 'tytul': 'Akt TEST (fikcyjny)'},
        'jednostka': {'artykul': '1', 'ustep': '2'},
        'cytat': 'Przykładowy tekst testowy, który nie jest przepisem prawa.',
        'progi': [{'nazwa': 'okres-miesiace', 'wartosc': OKRES_FIKCYJNY_MIESIACE, 'jednostka': 'miesiace'}],
        'obowiazujeOd': '2001-01-01', 'obowiazujeDo': None,
        'weryfikacja': {'status': 'niezweryfikowana'},
    }],
}
S(os.path.join(K, 'protokoly-dom.reguly-fikcyjne.json'), {
    'opis': 'Wyniki reguł (zestaw FIKCYJNY) — geometria jak listy-dom-pietrowy; zestawOkresow to zmyślony okres do testu przypomnień, nie prawo.',
    'regulyFikcyjne': reg_listy['regulyFikcyjne'],
    'zestawOkresow': zestaw,
})

# ------------------------------------------------------------ oczekiwane
ROD = {'okres-minal': 0, 'okres-bez-daty': 1, 'koniec-okresu': 2, 'powtorzenie': 3}


def przypomnienia(dzien, z_regulami):
    dz = datetime.date.fromisoformat(dzien)
    wyn = []
    for pid, s in st.items():
        if s.get('status') == 'na':
            continue
        if 'repeat' in s:
            od, n = datetime.date.fromisoformat(s['repeat']['from']), s['repeat']['everyMonths']
            k = 0
            while dodaj_miesiace(s['repeat']['from'], k * n) < dz:
                k += 1
            t = dodaj_miesiace(s['repeat']['from'], k * n)
            if (t - dz).days <= 7:
                wyn.append({'rodzaj': 'powtorzenie', 'punktId': pid, 'termin': t.isoformat(), 'dni': (t - dz).days})
        if 'period' in s:
            p = s['period']
            if 'months' in p:
                mies, zr = p['months'], 'projekt'
            elif z_regulami and pid == 'pb-przeglad-roczny-budynku':
                # reguła fikcyjna obowiązuje od 2001-01-01, więc dla `from` (2026) i dziś jest ta sama
                mies, zr = OKRES_FIKCYJNY_MIESIACE, 'reguly'
            else:
                wyn.append({'rodzaj': 'okres-bez-daty', 'punktId': pid, 'termin': None, 'dni': None})
                continue
            if TYP_OKRESU.get(pid) == 'cykl':
                k = 0
                while dodaj_miesiace(p['from'], k * mies) < dz:
                    k += 1
                t = dodaj_miesiace(p['from'], k * mies)
                if (t - dz).days <= 7:
                    wyn.append({'rodzaj': 'powtorzenie', 'punktId': pid, 'termin': t.isoformat(), 'dni': (t - dz).days, 'zrodlo': zr})
                continue
            koniec = dodaj_miesiace(p['from'], mies)
            r = (koniec - dz).days
            if r < 0:
                if -r > HORYZONT_PO_OKRESIE:
                    continue
                wyn.append({'rodzaj': 'okres-minal', 'punktId': pid, 'termin': koniec.isoformat(), 'dni': -r, 'zrodlo': zr})
            elif r <= 30:
                wyn.append({'rodzaj': 'koniec-okresu', 'punktId': pid, 'termin': koniec.isoformat(), 'dni': r, 'zrodlo': zr})
    wyn.sort(key=lambda x: (ROD[x['rodzaj']], x['dni'] or 0, x['punktId']))
    return wyn


def waliduj(rodzaj, values, kind=None):
    r = rodzaje[rodzaj]
    pola = {p['id']: p for p in r['pola']}
    bl = 0
    if (kind or rodzaj) != rodzaj:
        bl += 1
    if not values:
        bl += 1
    for k, v in values.items():
        p = pola.get(k)
        if p is None or isinstance(v, float) and v != int(v):
            bl += 1
        elif p['rodzaj'] == 'tak-nie':
            bl += v not in (0, 1)
        else:
            bl += ('min' in p and v < p['min']) or ('max' in p and v > p['max'])
    return {'ok': bl == 0, 'bledow': bl}


wpisy = [(s['protocols'][0]['kind'], s['protocols'][0]['values']) for s in st.values() if 'protocols' in s]
nieprawidlowe = [
    {'rodzaj': 'woda', 'values': {'czas-proby': 1.5}},
    {'rodzaj': 'woda', 'values': {'brak-przeciekow': 2, 'nieznane': 1}},
    {'rodzaj': 'co', 'values': {'temperatura-proby-na-goraco': 151}},
    {'rodzaj': 'kominiarski', 'values': {}},
    {'rodzaj': 'gaz', 'values': {'czas-proby': -1}, 'kind': 'woda'},
]
S(os.path.join(K, 'protokoly-dom.oczekiwane.json'), {
    'opis': 'Przypomnienia okresowe i walidacja protokołów policzone niezależnie (protokoly-dom-licz.py).',
    'dni': DNI,
    'zRegulami': {d: przypomnienia(d, True) for d in DNI},
    'bezRegul': {d: przypomnienia(d, False) for d in DNI},
    'walidacjaPoprawnych': [{'rodzaj': k, **waliduj(k, v)} for k, v in wpisy],
    'walidacjaBledow': [{**w, **waliduj(w['rodzaj'], w['values'], w.get('kind'))} for w in nieprawidlowe],
})
