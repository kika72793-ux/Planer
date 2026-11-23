#!/usr/bin/env python3
"""Niezależny rachunek wzorca `profesjonalista-dom` (E22-13) — NIE używa kodu aplikacji.

Wzorzec = `listy-dom-pietrowy` + schemat 19 (składany z gotowych wzorców etapu 22, same dane):
  - koszty: 4 transze z dowodami, kredyt, 6 zmian zakresu, wydatki i budżety (z `finanse-dom.projekt.json`),
  - 3 przerwy z karty (`construction.gaps`) i rezerwa pogodowa 14 dni,
  - `checks.state` z `protokoly-dom.planer.json` (4 protokoły, 3 `repeat`, 2 `period`) + 2 nowe protokoły
    (kanalizacja, kominiarski) = 6 protokołów,
  - `energy.partitions`: 5 przegród z `energia-dom.planer.json` (strop dostaje `rs`, żeby miał U).
Zapisuje (w katalogu wzorców):
  profesjonalista-dom.planer.json           — projekt (schemat 19),
  profesjonalista-dom.reguly-fikcyjne.json  — zestaw FIKCYJNY `TEST-U` (granice U) i `zestawOkresow` (okres 18 mies.;
                                              akt TEST — to NIE jest prawo),
  profesjonalista-dom.oczekiwane.json       — plan „Zaplanuj od daty” bez przerw / z 3 / z 4 przerwami, HRF, braki,
                                              rata, wpływ zmian, propozycja transz, przypomnienia, U i ocena, protokoły,
                                              punkty DXF, zestawienie wpisów, rezerwa,
  profesjonalista-dom.wpisy.oczekiwane.csv  — CSV wpisów dla kierownika budowy.
Daty: kwoty w groszach, U w mW/(m²·K). Dzień oceny 2028-09-15.
Uruchomienie: python3 -I tests/wzorcowe/profesjonalista-dom-licz.py   (potem prettier na wynikach JSON)
"""
import calendar
import copy
import datetime
import json
import math
import os
from fractions import Fraction

K = os.path.dirname(os.path.abspath(__file__))
D = os.path.join(K, '..', '..', 'dane')
L = lambda p: json.load(open(p, encoding='utf8'))
DZIEN = '2028-09-15'
NAZWA = 'profesjonalista-dom'
AKT = {'publikator': 'Dz.U.', 'rok': 2000, 'pozycja': 9999, 'tytul': 'Akt TEST (fikcyjny)'}

fin = L(os.path.join(K, 'finanse-dom.projekt.json'))
prot = L(os.path.join(K, 'protokoly-dom.planer.json'))
en = L(os.path.join(K, 'energia-dom.planer.json'))
proces = L(os.path.join(D, 'budowa', 'proces.json'))
rodzaje = {r['id']: r for r in L(os.path.join(D, 'budowa', 'protokoly.json'))['rodzaje']}
indeks = L(os.path.join(D, 'budowa', 'listy', 'indeks.json'))

# ------------------------------------------------------------------ projekt
p = copy.deepcopy(fin)
assert p['schemaVersion'] == 19
# checks: stan z protokoly-dom (protokoły, repeat, period) — reszta stanu ta sama co w listy-dom-pietrowy
for k, v in fin['checks']['state'].items():
    for pole, w in v.items():
        assert prot['checks']['state'][k].get(pole) == w, (k, pole)
p['checks'] = copy.deepcopy(prot['checks'])
st = p['checks']['state']
# E22-14a: przegląd roczny jest cykliczny (typ `cykl`), więc okres zaczynamy tak, by termin przypadł na DZIEN
st['pb-przeglad-roczny-budynku']['period']['from'] = '2027-03-15'


def proto(i, rodzaj, on, values, wynik, kto):
    return {'id': i, 'kind': rodzaj, 'on': on, 'values': values, 'result': wynik, 'signedBy': kto}


st['in-kanalizacja-odbior']['protocols'] = [proto('pr-kan-1', 'kanalizacja', '2027-05-21',
    {'cisnienie-proby': 50, 'czas-proby': 30, 'brak-przeciekow': 1}, 'pass', 'Jan Testowy')]
st['in-przewody-spalinowe-odbior'] = {'protocols': [proto('pr-kom-1', 'kominiarski', '2027-07-02',
    {'przewody-drozne': 1, 'przewody-szczelne': 1, 'liczba-przewodow': 2}, 'pass', 'Ewa Testowa')]}
protokoly = [(q['kind'], q['values'], q['on'], pid) for pid, s in st.items() for q in s.get('protocols', [])]
assert len(protokoly) == 6
assert sum(1 for s in st.values() if 'repeat' in s) == 3 and sum(1 for s in st.values() if 'period' in s) == 2

# przerwy z karty (id z dane/budowa/przerwy.json) i rezerwa
KARTA = {'url': 'https://example.com/karta.pdf'}
BRAMY = {'lawy-przed-scianami-fundamentowymi': 10, 'plyta-przed-murami': 14, 'strop-przed-murami-pietra': 7}
p['construction']['gaps'] = {i: {'days': d, 'sheet': KARTA} for i, d in BRAMY.items()}
p['construction']['weatherReserve'] = 14
CZWARTA = ('zasypka-przed-plyta', 20)  # wpisywana w e2e przez interfejs

# przegrody
partitions = copy.deepcopy(en['energy']['partitions'])
for q in partitions:
    if q['id'] == 'strop-nieogrzewany':
        q['rs'] = 1000
p['energy'] = {'partitions': partitions}

# ------------------------------------------------------------------ pomocnicze
data = datetime.date.fromisoformat


def dodaj_miesiace(s, n):
    d = data(s)
    idx = d.month - 1 + n
    r, m = d.year + idx // 12, idx % 12 + 1
    return datetime.date(r, m, min(d.day, calendar.monthrange(r, m)[1]))


# ------------------------------------------------------------------ przerwy i plan „Zaplanuj od daty”
przerwy_dane = {r['id']: r for r in L(os.path.join(D, 'budowa', 'przerwy.json'))['przerwy']}
kroki_wszystkie = [k for e in proces['etapy'] for k in e['kroki']]
etap_kroku = {k['id']: e['id'] for e in proces['etapy'] for k in e['kroki']}
PROC = list(p['procedures'].values())[0]  # 'permit'
kroki = [k for k in kroki_wszystkie if not k.get('wycofany') and ('procedura' not in k or PROC in k['procedura'])]
poid = {k['id']: k for k in kroki}
steps = p['construction']['steps']
zrobione_listy = set(p.get('checklist', []))


def status(k):
    z = steps.get(k['id'])
    s = z['status'] if z and 'status' in z else 'todo'
    if k.get('listaKontrolna') is not None:
        zr = k['listaKontrolna'] in zrobione_listy
        if zr != (s == 'done'):
            s = 'done' if zr else (('doing' if z and z.get('start') else 'todo') if s == 'done' else s)
    return s


stat = {k['id']: status(k) for k in kroki}
pominiete = {i for i, s in stat.items() if s == 'skipped'}


def kolejnosc():
    wej = {k['id']: [d for d in k['zaleznosci'] if d in poid] for k in kroki}
    gotowe, wyn = set(), []
    while len(wyn) < len(kroki):
        nowe = [k['id'] for k in kroki if k['id'] not in gotowe and all(d in gotowe for d in wej[k['id']])]
        assert nowe, 'cykl'
        for i in nowe:
            gotowe.add(i)
            wyn.append(i)
    return wyn


KOL = kolejnosc()


def zaplanuj(start, przerwy):
    """przerwy: {przed: [(po, dni)]}; zapisane tylko z kroków `done` — jak „Zaplanuj od daty”."""
    d0 = data(start).toordinal()
    zapisane = {}
    for i, s in stat.items():
        if s != 'done':
            continue
        z = steps.get(i, {})
        zs = z.get('start', z.get('planStart'))
        ze = z.get('end', z.get('planEnd'))
        if zs is not None or ze is not None:
            zapisane[i] = (None if zs is None else data(zs).toordinal(), None if ze is None else data(ze).toordinal())
    num = {}
    for i in KOL:
        k = poid[i]
        zs, ze = zapisane.get(i, (None, None))
        wczesniej = [num[d][1] for d in k['zaleznosci'] if d in num]
        po_przerwach = [] if i in pominiete else [
            num[po][1] + dni for po, dni in przerwy.get(i, []) if po not in pominiete and po in num]
        baza = max([d0] + wczesniej + po_przerwach)
        poczatek = zs if zs is not None else baza
        czas = 0 if i in pominiete else k['czasTypowyDni']['max']
        koniec = max(poczatek, ze if ze is not None else poczatek + czas)
        num[i] = (poczatek, koniec)
    return {i: [datetime.date.fromordinal(a).isoformat(), datetime.date.fromordinal(b).isoformat()]
            for i, (a, b) in num.items() if stat[i] not in ('done', 'skipped')}


def mapa_przerw(gaps):
    m = {}
    for gid, dni in gaps.items():
        r = przerwy_dane[gid]
        if dni > 0:
            m.setdefault(r['przed'], []).append((r['po'], dni))
    return m


START = p['construction']['start']
plan_bez = zaplanuj(START, {})
plan_3 = zaplanuj(START, mapa_przerw(BRAMY))
plan_4 = zaplanuj(START, mapa_przerw({**BRAMY, CZWARTA[0]: CZWARTA[1]}))
assert plan_3 != plan_bez and plan_4 != plan_3
zmienione_3 = sorted(i for i in plan_3 if plan_3[i] != plan_bez[i])
zmienione_4 = sorted(i for i in plan_4 if plan_4[i] != plan_3[i])
assert 'sciany-fundamentowe' in zmienione_3 and 'plyta-posadzkowa' in zmienione_4
# kroki z nieprzesuniętym planem (nie dotyka ich żadna przerwa) — kontrola, że przerwy nie rozlewają się na wszystko
niezmienione_3 = sorted(i for i in plan_3 if plan_3[i] == plan_bez[i])
assert niezmienione_3

# rezerwa: dodana do końca ostatniego (największy koniec) niepominiętego kroku — koniec z plików (bez Zaplanuj)
konce = {}
for i in KOL:
    if i in pominiete:
        continue
    z = steps.get(i, {})
    if 'planEnd' in z:
        konce[i] = data(z['planEnd'])
maks = max(konce.values())
ostatni = [i for i, d in konce.items() if d == maks]
assert len(ostatni) == 1, ostatni
OSTATNI = ostatni[0]
KONIEC_Z_REZERWA = (maks + datetime.timedelta(days=14)).isoformat()

# ------------------------------------------------------------------ HRF, braki, rata, wpływ zmian
c = p['costs']
etap_koniec = {}
for e in proces['etapy']:
    ends = []
    for k in e['kroki']:
        z = steps.get(k['id'])
        if k['id'] in poid and z and 'planEnd' in z and k['id'] not in pominiete:
            ends.append(data(z['planEnd']) + datetime.timedelta(days=14 if k['id'] == OSTATNI else 0))
    etap_koniec[e['id']] = max(ends).isoformat() if ends else None


def brutto(w):
    a = w['amount']
    if w['includesVat']:
        return a
    return a + (2 * a * c['vatRates'][w['vatKey']] + 10000) // 20000


def hrf_wiersz(t):
    plany = [c['budget'][e] for e in t['stages'] if e in c['budget']]
    bez = [e for e in t['stages'] if e not in c['budget']]
    wyd_do = sum((-1 if w['kind'] == 'refund' else 1) * brutto(w) for w in c['expenses']
                 if w['stageId'] in t['stages'] and w['date'] <= DZIEN)
    konce_t = [etap_koniec[e] for e in t['stages'] if etap_koniec.get(e)]
    dp = max(konce_t) if konce_t else t.get('planOn')
    return {'id': t['id'], 'nazwa': t['name'], 'etapy': t['stages'], 'planKosztuGr': sum(plany) if plany else None,
            'etapyBezPlanu': bez, 'kwotaGr': t['amount'], 'dataPlanu': dp,
            'zrodloDaty': 'harmonogram' if konce_t else ('plan-transzy' if dp else None),
            'wydatkiDoDniaGr': wyd_do, 'roznicaGr': wyd_do - t['amount'], 'niepelny': False}


ids_wyd = {w['id']: w for w in c['expenses']}
fot = set()
for w in c['expenses']:
    fot |= set(w['photos'])
for w in p['construction']['journal']:
    fot |= set(w['photos'])
for s in st.values():
    fot |= set(s.get('photos', [])) | set(s.get('coveredPhotos', []))
wpisy_id = {w['id'] for w in p['construction']['journal']}
wlasne = {x['id'] for x in p['checks']['custom']}


def kompletnosc(t):
    ev, rq = t.get('evidence', {}), t.get('required', {})
    usun, fa, zd, wp = [], 0, 0, 0
    for i in ev.get('expenses', []):
        if i not in ids_wyd:
            usun.append(i)
        elif ids_wyd[i].get('document', {}).get('kind') == 'invoice':
            fa += 1
    for i in ev.get('photos', []):
        if i in fot:
            zd += 1
        else:
            usun.append(i)
    for i in ev.get('journal', []):
        if i in wpisy_id:
            wp += 1
        else:
            usun.append(i)
    for i in ev.get('checks', []) + rq.get('checks', []):
        if i.startswith('moj-') and i not in wlasne and i not in usun:
            usun.append(i)
    punkty = [i for i in rq.get('checks', []) if st.get(i, {}).get('status') != 'done']
    b = {'faktury': max(0, rq.get('invoices', 0) - fa), 'zdjecia': max(0, rq.get('photos', 0) - zd),
         'wpisy': max(0, rq.get('journal', 0) - wp), 'punkty': punkty}
    return {'brakuje': b, 'usuniete': usun,
            'komplet': not (b['faktury'] or b['zdjecia'] or b['wpisy'] or punkty or usun)}


hrf = [hrf_wiersz(t) for t in c['tranches']]
kompl = {t['id']: kompletnosc(t) for t in c['tranches']}

# faktura jako dowód transzy 4: pierwsza faktura (wydatek z dokumentem `invoice`) spoza dowodów tej transzy,
# o numerze 7/2027 (tak ją nazywa interfejs — „Faktura 7/2027”)
t4 = next(t for t in c['tranches'] if t['id'] == 'tr-4')
faktury = [w for w in c['expenses'] if w.get('document', {}).get('kind') == 'invoice'
           and w['document'].get('number') == '7/2027']
assert len(faktury) == 1 and faktury[0]['id'] not in t4.get('evidence', {}).get('expenses', [])
t4_po = copy.deepcopy(t4)
t4_po.setdefault('evidence', {}).setdefault('expenses', []).append(faktury[0]['id'])
kompl_t4_po = kompletnosc(t4_po)
assert kompl['tr-4']['brakuje']['faktury'] == 1 and kompl_t4_po['brakuje']['faktury'] == 0

# transza z propozycji (ssz) — kwota wpisana w teście: 12 345,67 zł
stany = L(os.path.join(D, 'ceny', 'stany-budowy.json'))['stany']
kol_etapow = [e['id'] for e in proces['etapy']]
propozycja = [{'id': s['id'], 'nazwa': s['nazwa'], 'etapy': [e for e in kol_etapow if e in s['etapy']]} for s in stany]
ssz = next(x for x in propozycja if x['id'] == 'ssz')
KWOTA_NOWEJ = 1234567
nowa = {'id': 'tr-nowa', 'name': ssz['nazwa'], 'stages': ssz['etapy'], 'amount': KWOTA_NOWEJ}
hrf_nowa = hrf_wiersz(nowa)


def pelne_miesiace(od, dz):
    y, m, d = map(int, od.split('-'))
    if dz < od:
        return 0
    n = 0
    while True:
        k = m - 1 + n + 1
        yy, mm = y + k // 12, k % 12 + 1
        dni = calendar.monthrange(yy, mm)[1]
        if f'{yy:04d}-{mm:02d}-{min(d, dni):02d}' > dz:
            return n
        n += 1


od_raty = min(t['paidOn'] for t in c['tranches'] if 'paidOn' in t)
rata = {'dzien': DZIEN, 'odDnia': od_raty, 'liczbaRat': pelne_miesiace(od_raty, DZIEN),
        'sumaGr': pelne_miesiace(od_raty, DZIEN) * c['loan']['installment']}
sumy = {s: sum(z['delta'] for z in c['changes'] if z['status'] == s) for s in ('accepted', 'proposed', 'rejected')}
wplyw = {'przyjeteGr': sumy['accepted'], 'proponowaneGr': sumy['proposed'], 'odrzuconeGr': sumy['rejected']}
# zmiana z-04 (proponowana +900000) przyjęta w teście
wplyw_po_z04 = sumy['accepted'] + next(z['delta'] for z in c['changes'] if z['id'] == 'z-04')

# ------------------------------------------------------------------ przypomnienia okresowe
OKRES_FIKCYJNY = 18
HORYZONT_PO_OKRESIE = 90  # dni „okres minął” po końcu (wygoda interfejsu, nie przepis)
TYP_OKRESU = {q['id']: q['okres'].get('typ', 'koniec')
              for f in os.listdir(os.path.join(K, '..', '..', 'dane', 'budowa', 'listy'))
              for q in L(os.path.join(K, '..', '..', 'dane', 'budowa', 'listy', f)).get('punkty', [])
              if 'okres' in q}
ROD = {'okres-minal': 0, 'okres-bez-daty': 1, 'koniec-okresu': 2, 'powtorzenie': 3}


def przypomnienia(dzien, z_regulami):
    dz = data(dzien)
    wyn = []
    for pid, s in st.items():
        if s.get('status') == 'na':
            continue
        if 'repeat' in s:
            n = s['repeat']['everyMonths']
            k = 0
            while dodaj_miesiace(s['repeat']['from'], k * n) < dz:
                k += 1
            t = dodaj_miesiace(s['repeat']['from'], k * n)
            if (t - dz).days <= 7:
                wyn.append({'rodzaj': 'powtorzenie', 'punktId': pid, 'termin': t.isoformat(), 'dni': (t - dz).days})
        if 'period' in s:
            q = s['period']
            if 'months' in q:
                mies, zr = q['months'], 'projekt'
            elif z_regulami and pid == 'pb-przeglad-roczny-budynku':
                mies, zr = OKRES_FIKCYJNY, 'reguly'
            else:
                wyn.append({'rodzaj': 'okres-bez-daty', 'punktId': pid, 'termin': None, 'dni': None})
                continue
            if TYP_OKRESU.get(pid) == 'cykl':
                k = 0
                while dodaj_miesiace(q['from'], k * mies) < dz:
                    k += 1
                t = dodaj_miesiace(q['from'], k * mies)
                if (t - dz).days <= 7:
                    wyn.append({'rodzaj': 'powtorzenie', 'punktId': pid, 'termin': t.isoformat(), 'dni': (t - dz).days, 'zrodlo': zr})
                continue
            koniec = dodaj_miesiace(q['from'], mies)
            r = (koniec - dz).days
            if r < 0:
                if -r > HORYZONT_PO_OKRESIE:
                    continue
                wyn.append({'rodzaj': 'okres-minal', 'punktId': pid, 'termin': koniec.isoformat(), 'dni': -r, 'zrodlo': zr})
            elif r <= 30:
                wyn.append({'rodzaj': 'koniec-okresu', 'punktId': pid, 'termin': koniec.isoformat(), 'dni': r, 'zrodlo': zr})
    wyn.sort(key=lambda x: (ROD[x['rodzaj']], x['dni'] or 0, x['punktId']))
    return wyn


# ------------------------------------------------------------------ protokoły: walidacja
def waliduj(rodzaj, values):
    pola = {x['id']: x for x in rodzaje[rodzaj]['pola']}
    bl = 0
    for k, v in values.items():
        x = pola.get(k)
        if x is None or v != int(v):
            bl += 1
        elif x['rodzaj'] == 'tak-nie':
            bl += v not in (0, 1)
        else:
            bl += ('min' in x and v < x['min']) or ('max' in x and v > x['max'])
    return bl == 0


assert all(waliduj(k, v) for k, v, _, _ in protokoly)

# ------------------------------------------------------------------ U przegród (ułamki), zestaw fikcyjny TEST-U
UMAX = {r['warunki']['przegrody'][0]: r['progi'][0]['wartosc']
        for r in L(os.path.join(K, 'energia-dom.reguly-fikcyjne.json'))['zestaw']['reguly']}


def polowkowo(x):
    return math.floor(x + Fraction(1, 2))


def u_warstw(warstwy, rs):
    r = sum((Fraction(w['thickness'], w['lambda']) for w in warstwy), Fraction(0)) + Fraction(rs, 10000)
    return polowkowo(Fraction(1000) / r)


przegrody = []
for q in partitions:
    uu = q['uValue'] if 'uValue' in q else u_warstw(q['layers'], q['rs'])
    umax = UMAX.get(q['kind'])
    o = {'przegrodaId': q['id'], 'uMW': uu, 'uMaxMW': umax}
    if umax is None:
        czeka = f"wt-u-{q['kind']}" in {d['klucz'] for d in L(os.path.join(K, 'energia-dom.reguly-fikcyjne.json'))['zestaw']['doUzupelnienia']}
        o.update(status='brak-danych', powod='czeka-na-tekst' if czeka else 'brak-reguly', odlegloscMW=None)
    else:
        o.update(status='spelnia' if uu <= umax else 'nie-spelnia', odlegloscMW=umax - uu)
    przegrody.append(o)
# dodanie warstwy „Płyta” 13 mm, λ 230 mW/(m·K) do ściany zewnętrznej
sciana = next(q for q in partitions if q['id'] == 'sciana-zew')
u_sciana_z_plyta = u_warstw(sciana['layers'] + [{'thickness': 13, 'lambda': 230}], sciana['rs'])

# ------------------------------------------------------------------ punkty DXF (jak dxf-wzorce-licz.py)
BOK = {0: 0, 1: 1, 2: 2, 3: 3, 'S': 0, 'E': 1, 'N': 2, 'W': 3}


def na_lamanej(pts, t):
    for a, b in zip(pts, pts[1:]):
        d = abs(b[0] - a[0]) + abs(b[1] - a[1])
        if t <= d:
            u = ((b[0] - a[0]) // d, (b[1] - a[1]) // d)
            return [a[0] + u[0] * t, a[1] + u[1] * t]
        t -= d
    raise ValueError


def dxf_punkty():
    war = {}

    def dodaj(w, pts):
        war.setdefault(w, [])
        for q in pts:
            q = [int(q[0]), int(q[1])]
            if q not in war[w]:
                war[w].append(q)
    numer = {f['id']: i for o in p['objects'] if o['type'] == 'house' for i, f in enumerate(o.get('floors', []))}
    dodaj('DZIALKA', p['site']['boundary'])
    for o in p['objects']:
        t = o['type']
        if t == 'fence':
            dodaj('DZIALKA', o['points'])
            for g in o['gates']:
                dodaj('DZIALKA', [na_lamanej(o['points'], g['at']), na_lamanej(o['points'], g['at'] + g['width'])])
        elif t in ('house', 'garage'):
            assert o['rot'] == 0
            x, y = o['pos']
            w, d = o['size']
            rog = [(x, y), (x + w, y), (x + w, y + d), (x, y + d)]
            dodaj('BUDYNKI', rog)
            pietra = [f['id'] for f in o.get('floors', [])] or [None]
            for n in range(len(pietra) if t == 'house' else 1):
                dodaj('SCIANY_K%d' % n, rog)
            start = {0: ((x, y), (1, 0)), 1: ((x + w, y), (0, 1)), 2: ((x + w, y + d), (-1, 0)), 3: ((x, y + d), (0, -1))}
            for sc in o['walls']:
                (sx, sy), (ux, uy) = start[BOK[sc['side']]]
                for op in sc['openings']:
                    n = pietra.index(op.get('floor')) if op.get('floor') in pietra else 0
                    dodaj('OTWORY_K%d' % n, [(sx + ux * op['at'], sy + uy * op['at']),
                                              (sx + ux * (op['at'] + op['width']), sy + uy * (op['at'] + op['width']))])
        elif t == 'partition':
            a, b = o['points'][0], o['points'][-1]
            assert len(o['points']) == 2 and (a[0] == b[0] or a[1] == b[1])
            h = o['thickness'] // 2
            n = numer.get(o.get('floor'), 0)
            ox, oy = (h, 0) if a[0] == b[0] else (0, h)
            dodaj('SCIANY_K%d' % n, [(a[0] + ox, a[1] + oy), (a[0] - ox, a[1] - oy), (b[0] + ox, b[1] + oy), (b[0] - ox, b[1] - oy)])
    return war


# ------------------------------------------------------------------ zestawienie wpisów (jak wpisy-dom-licz.py)
etapy_nazwy = {e['id']: e['nazwa'] for e in proces['etapy']}
kroki_nazwy = {k['id']: k['nazwa'] for e in proces['etapy'] for k in e['kroki']}
punkty_listy = {}
for e in indeks['etapy']:
    for q in L(os.path.join(D, 'budowa', 'listy', e['id'] + '.json'))['punkty']:
        punkty_listy[q['id']] = (e['id'], q)
wlasne_p = {q['id']: q for q in p['checks']['custom']}
TYPY = {'note': 'Notatka', 'decision': 'Decyzja', 'problem': 'Problem', 'acceptance': 'Odbiór'}
RANGA = {'notatnik': 0, 'odbior': 1, 'protokol': 2}


def wpis(id_, dz, rodzaj, etap, krok, tytul, tresc, wynik, podpisal, zdjec):
    return {'id': id_, 'data': dz, 'rodzaj': rodzaj, 'etap': etap, 'etapNazwa': etapy_nazwy.get(etap, etap),
            'krok': krok, 'krokNazwa': None if krok is None else kroki_nazwy.get(krok, krok),
            'tytul': tytul, 'tresc': tresc, 'wynik': wynik, 'podpisal': podpisal, 'zdjec': zdjec}


def tresc_protokolu(values, rodzaj):
    czesci, uzyte = [], set()
    for x in (rodzaj['pola'] if rodzaj else []):
        if x['id'] in values:
            uzyte.add(x['id'])
            w = values[x['id']]
            czesci.append('%s: %s' % (x['nazwa'], ('tak' if w == 1 else 'nie') if x['rodzaj'] == 'tak-nie' else '%d %s' % (w, x['jednostka'])))
    for k in sorted(values):
        if k not in uzyte:
            czesci.append('%s: %d' % (k, values[k]))
    return '; '.join(czesci)


wszystkie = []
for w in p['construction']['journal']:
    wszystkie.append(wpis('notatnik:' + w['id'], w['date'], 'notatnik', w['stageId'], w.get('stepId'),
                          TYPY[w['kind']], w['text'], None, None, len(w['photos'])))
for pid, s in st.items():
    etap, pkt = punkty_listy.get(pid, (None, None))
    wl = wlasne_p.get(pid)
    if etap is None:
        etap = wl['stageId'] if wl else ''
    krok = (pkt or {}).get('krok') or (wl or {}).get('stepId')
    if s.get('status') == 'done' and 'on' in s and (s.get('logbook') is True or (pkt and pkt.get('rodzaj') == 'odbior')):
        wszystkie.append(wpis('odbior:' + pid, s['on'], 'odbior', etap, krok,
                              pkt['tytul'] if pkt else (wl['title'] if wl else pid),
                              s.get('notes', ''), None, s.get('who'), len(s.get('coveredPhotos', []))))
    for q in s.get('protocols', []):
        r = rodzaje.get(q['kind'])
        wszystkie.append(wpis('protokol:' + q['id'], q['on'], 'protokol', etap, krok,
                              r['nazwa'] if r else q['kind'], tresc_protokolu(q['values'], r),
                              q['result'], q.get('signedBy'), 0))
wszystkie.sort(key=lambda w: (w['data'], RANGA[w['rodzaj']], w['id']))
assert sum(1 for w in wszystkie if w['rodzaj'] == 'protokol') == 6

RODZAJ_CSV = {'notatnik': 'notatnik', 'odbior': 'odbiór', 'protokol': 'protokół'}
WYNIK_CSV = {'pass': 'pozytywny (wpisał podpisujący)', 'fail': 'negatywny (wpisał podpisujący)'}


def kom(t):
    if t and t[0] in '=+-@\t\r＝＋－＠':
        t = "'" + t
    if any(ch in t for ch in ';"\r\n'):
        t = '"' + t.replace('"', '""') + '"'
    return t


wiersze = [['Data', 'Rodzaj', 'Etap', 'Krok', 'Tytuł', 'Treść', 'Wynik', 'Podpisał', 'Liczba zdjęć']]
for w in wszystkie:
    wiersze.append([w['data'], RODZAJ_CSV[w['rodzaj']], w['etapNazwa'], w['krokNazwa'] or '', w['tytul'], w['tresc'],
                    WYNIK_CSV[w['wynik']] if w['wynik'] else '', w['podpisal'] or '', str(w['zdjec'])])

# ------------------------------------------------------------------ zestawy fikcyjne
def regula(kind, umax):
    return {
        'id': f'u-{kind}-v1', 'klucz': f'u-{kind}', 'nazwa': f'U {kind} (fikcyjne)',
        'rodzaj': 'przenikanie-przegrody', 'akt': AKT, 'jednostka': {'paragraf': '2', 'ustep': '1'},
        'cytat': 'Przykładowy tekst testowy, który nie jest przepisem prawa.',
        'progi': [{'nazwa': 'u-max', 'wartosc': umax, 'jednostka': 'mW-m2K'}],
        'warunki': {'przegrody': [kind]}, 'obowiazujeOd': '2001-01-01', 'obowiazujeDo': None,
        'weryfikacja': {'status': 'zweryfikowana', 'data': '2026-01-01', 'kto': 'test', 'tekstJednolity': AKT},
    }


energia_reg = L(os.path.join(K, 'energia-dom.reguly-fikcyjne.json'))
prot_reg = L(os.path.join(K, 'protokoly-dom.reguly-fikcyjne.json'))
reguly = {
    'opis': 'Zestawy FIKCYJNE (akt TEST, granice U i okres 18 miesięcy zmyślone — nie są prawem) dla profesjonalista-dom.',
    'regulyFikcyjne': L(os.path.join(K, 'listy-dom-pietrowy.reguly-fikcyjne.json'))['regulyFikcyjne'],
    'zestawU': energia_reg['zestaw'],
    'zestawOkresow': prot_reg['zestawOkresow'],
}
assert reguly['zestawOkresow']['reguly'][0]['progi'][0]['wartosc'] == OKRES_FIKCYJNY

# ------------------------------------------------------------------ zapis
oczekiwane = {
    'opis': 'profesjonalista-dom: wyniki policzone niezależnie od kodu aplikacji (profesjonalista-dom-licz.py).',
    'dzien': DZIEN,
    'start': START,
    'przerwy': {'zKarty': BRAMY, 'czwarta': {'id': CZWARTA[0], 'dni': CZWARTA[1]}},
    'plan': {
        'bezPrzerw': plan_bez, 'z3': plan_3, 'z4': plan_4,
        'zmienioneZ3': zmienione_3, 'zmienioneZ4': zmienione_4, 'niezmienioneZ3': niezmienione_3,
    },
    'rezerwa': {'dni': 14, 'ostatniKrok': OSTATNI, 'koniecPlanuZRezerwa': KONIEC_Z_REZERWA},
    'etapKoniec': etap_koniec,
    'hrf': hrf,
    'kompletnosc': kompl,
    'kompletnoscTr4PoFakturze': kompl_t4_po,
    'propozycja': propozycja,
    'nowaTranszaZPropozycji': {'nazwa': ssz['nazwa'], 'kwotaGr': KWOTA_NOWEJ, 'hrf': hrf_nowa},
    'rata': rata,
    'wplyw': wplyw,
    'wplywPoPrzyjeciuZ04Gr': wplyw_po_z04,
    'protokoly': [{'kind': k, 'on': on, 'punktId': pid, 'ok': waliduj(k, v)} for k, v, on, pid in protokoly],
    'przypomnienia': {'zRegulami': przypomnienia(DZIEN, True), 'bezRegul': przypomnienia(DZIEN, False)},
    'przegrody': przegrody,
    'uScianyZPlytaMW': u_sciana_z_plyta,
    'dxf': dxf_punkty(),
    'wpisy': wszystkie,
}
assert oczekiwane['przypomnienia']['zRegulami'] != [] and oczekiwane['przypomnienia']['bezRegul'] != []

S = lambda sciezka, o: open(sciezka, 'w', encoding='utf8').write(json.dumps(o, ensure_ascii=False, indent=2) + '\n')
S(os.path.join(K, NAZWA + '.planer.json'), p)
S(os.path.join(K, NAZWA + '.reguly-fikcyjne.json'), reguly)
S(os.path.join(K, NAZWA + '.oczekiwane.json'), oczekiwane)
with open(os.path.join(K, NAZWA + '.wpisy.oczekiwane.csv'), 'w', encoding='utf8', newline='') as f:
    f.write('﻿' + ''.join(';'.join(kom(x) for x in r) + '\r\n' for r in wiersze))
