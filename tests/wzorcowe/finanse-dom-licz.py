#!/usr/bin/env python3
"""Niezależny rachunek wzorca `finanse-dom` (E22-03a) — NIE używa kodu aplikacji.

Wejście: listy-dom-pietrowy.planer.json. Dokłada do `costs` 4 transze z dowodami (w tym 1 usunięty
wydatek i 1 punkt własny), kredyt z ratą, 6 zmian zakresu, kilka wydatków, ręczne budżety etapów
transz i jeden wpis notatnika. Zapisuje:
  finanse-dom.projekt.json       — cały projekt (celowo bez końcówki .planer.json),
  finanse-dom.oczekiwane.json    — HRF, kompletność, rata na 3 dni, wpływ zmian, propozycja transz,
  finanse-dom.oczekiwane.csv     — CSV finansów (BOM, ';', CRLF).
Kwoty brutto w groszach. Uruchomienie: python3 -I tests/wzorcowe/finanse-dom-licz.py
"""
import json, os, copy, calendar
K = os.path.dirname(os.path.abspath(__file__))
D = os.path.join(K, '..', '..', 'dane')
L = lambda p: json.load(open(p, encoding='utf8'))
p = copy.deepcopy(L(os.path.join(K, 'listy-dom-pietrowy.planer.json')))
c = p['costs']
DZIEN = '2028-09-15'
RATY_DNI = ['2028-08-30', '2028-12-30', '2029-02-28']

def wyd(id, dz, etap, rodzaj, kwota, dok=None):
    w = {'id': id, 'date': dz, 'stageId': etap, 'kind': rodzaj, 'amount': kwota,
         'includesVat': True, 'description': 'Wydatek finansowy ' + id, 'photos': []}
    if dok: w['document'] = {'kind': 'invoice', 'number': dok}
    return w
nowe = [
    wyd('e-f01', '2028-08-10', 'stan-zero', 'expense', 1850000, 'FV 1/2028'),
    wyd('e-f02', '2028-11-20', 'stan-surowy-otwarty', 'expense', 3200000, 'FV 2/2028'),
    wyd('e-f03', '2028-09-20', 'stan-zero', 'refund', 50000),
    wyd('e-f04', '2028-08-20', 'stan-zero', 'refund', 30000),
    wyd('e-f05', '2028-09-01', 'stan-surowy-otwarty', 'expense', 700000),
    wyd('e-f06', '2028-09-15', 'dach', 'expense', 100000),
]
c['expenses'] += nowe
c['budget'].update({'stan-surowy-otwarty': 5000000, 'dach': 2000000,
                    'stan-surowy-zamkniety': 1500000, 'instalacje': 4000000,
                    'tynki-wylewki': 2500000, 'wykonczenie': 2200000})
p['construction']['journal'].append({'id': 'wpis-7', 'date': '2028-08-05', 'stageId': 'stan-zero',
    'kind': 'acceptance', 'text': 'Odbiór stanu zero.', 'photos': []})
c['tranches'] = [
    {'id': 'tr-1', 'name': 'Transza 1 — stan zero', 'stages': ['stan-zero'], 'amount': 4500000,
     'planOn': '2028-08-29', 'paidOn': '2028-08-31',
     'required': {'invoices': 2, 'photos': 1, 'journal': 1, 'checks': ['moj-stanzero1', 'in-kanalizacja-odbior']},
     'evidence': {'expenses': ['w-13', 'e-f01', 'e-skasowany'], 'photos': ['zdj-e21000000005'],
                  'checks': ['moj-stanzero1'], 'journal': ['wpis-7']}},
    {'id': 'tr-2', 'name': 'Transza 2 — stan surowy', 'stages': ['stan-surowy-otwarty', 'dach', 'stan-surowy-zamkniety'],
     'amount': 8000000, 'planOn': '2029-03-30',
     'required': {'invoices': 1, 'photos': 2, 'checks': ['moj-finanse01', 'moj-stanzero1']},
     'evidence': {'expenses': ['e-f02'], 'photos': ['zdj-e21000000008']}},
    {'id': 'tr-3', 'name': 'Transza 3 — instalacje i tynki', 'stages': ['instalacje', 'tynki-wylewki'], 'amount': 3500000},
    {'id': 'tr-4', 'name': 'Transza 4 — wykończenie', 'stages': ['wykonczenie', 'zagospodarowanie'],
     'amount': 2000000, 'planOn': '2029-11-15', 'required': {'invoices': 1}},
]
c['loan'] = {'installment': 650000}
c['changes'] = [
    {'id': 'z-01', 'date': '2028-02-10', 'kind': 'annex', 'title': 'Aneks: fundamenty na słabszym gruncie', 'stageId': 'stan-zero', 'delta': 1250000, 'status': 'accepted'},
    {'id': 'z-02', 'date': '2028-05-05', 'kind': 'scope', 'title': 'Rezygnacja z lukarny', 'stageId': 'dach', 'delta': -300000, 'status': 'accepted'},
    {'id': 'z-03', 'date': '2028-06-01', 'kind': 'scope', 'title': '=Dodatkowe gniazda', 'delta': 450000, 'status': 'accepted', 'notes': 'Bez etapu; średnik; "cudzysłów"'},
    {'id': 'z-04', 'date': '2028-07-01', 'kind': 'annex', 'title': 'Aneks: zmiana stropu', 'stageId': 'stan-surowy-otwarty', 'contractorId': 'w-projektant', 'delta': 900000, 'status': 'proposed'},
    {'id': 'z-05', 'date': '2028-07-15', 'kind': 'scope', 'title': 'Rekuperacja', 'stageId': 'instalacje', 'delta': 123457, 'status': 'proposed'},
    {'id': 'z-06', 'date': '2028-08-01', 'kind': 'annex', 'title': 'Aneks: taras', 'stageId': 'dach', 'delta': 2000000, 'status': 'rejected'},
]
json.dump(p, open(os.path.join(K, 'finanse-dom.projekt.json'), 'w', encoding='utf8'), ensure_ascii=False, indent=2)

# --- oczekiwane ---
steps = p['construction']['steps']
proces = L(os.path.join(D, 'budowa', 'proces.json'))
etap_koniec = {}
for e in proces['etapy']:
    ends = [steps[k['id']]['planEnd'] for k in e['kroki'] if k['id'] in steps and 'planEnd' in steps[k['id']]]
    etap_koniec[e['id']] = max(ends) if ends else None
exp = c['expenses']
def brutto(w):
    a = w['amount']
    if w['includesVat']: return a
    return a + (2 * a * c['vatRates'][w['vatKey']] + 10000) // 20000
hrf = []
for t in c['tranches']:
    plany = [c['budget'][e] for e in t['stages'] if e in c['budget']]
    bez = [e for e in t['stages'] if e not in c['budget']]
    wyd_do = sum((-1 if w['kind'] == 'refund' else 1) * brutto(w) for w in exp
                 if w['stageId'] in t['stages'] and w['date'] <= DZIEN)
    konce = [etap_koniec[e] for e in t['stages'] if etap_koniec.get(e)]
    dp = max(konce) if konce else t.get('planOn')
    hrf.append({'id': t['id'], 'nazwa': t['name'], 'etapy': t['stages'],
                'planKosztuGr': sum(plany) if plany else None, 'etapyBezPlanu': bez,
                'kwotaGr': t['amount'], 'dataPlanu': dp,
                'zrodloDaty': 'harmonogram' if konce else ('plan-transzy' if dp else None),
                'wydatkiDoDniaGr': wyd_do, 'roznicaGr': wyd_do - t['amount'], 'niepelny': False})

ids_wyd = {w['id']: w for w in exp}
fot = set()
for w in exp: fot |= set(w['photos'])
for w in p['construction']['journal']: fot |= set(w['photos'])
for s in p['checks']['state'].values(): fot |= set(s.get('photos', [])) | set(s.get('coveredPhotos', []))
wpisy = {w['id'] for w in p['construction']['journal']}
wlasne = {x['id'] for x in p['checks']['custom']}
kompl = {}
for t in c['tranches']:
    ev, rq = t.get('evidence', {}), t.get('required', {})
    usun, fa, zd, wp = [], 0, 0, 0
    for i in ev.get('expenses', []):
        if i not in ids_wyd: usun.append(i)
        elif ids_wyd[i].get('document', {}).get('kind') == 'invoice': fa += 1
    for i in ev.get('photos', []):
        if i in fot: zd += 1
        else: usun.append(i)
    for i in ev.get('journal', []):
        if i in wpisy: wp += 1
        else: usun.append(i)
    for i in ev.get('checks', []) + rq.get('checks', []):
        if i.startswith('moj-') and i not in wlasne and i not in usun: usun.append(i)
    punkty = [i for i in rq.get('checks', []) if p['checks']['state'].get(i, {}).get('status') != 'done']
    b = {'faktury': max(0, rq.get('invoices', 0) - fa), 'zdjecia': max(0, rq.get('photos', 0) - zd),
         'wpisy': max(0, rq.get('journal', 0) - wp), 'punkty': punkty}
    kompl[t['id']] = {'brakuje': b, 'usuniete': usun,
                      'komplet': not (b['faktury'] or b['zdjecia'] or b['wpisy'] or punkty or usun)}

def pelne_miesiace(od, dz):
    y, m, d = map(int, od.split('-')); Y, M, D_ = map(int, dz.split('-'))
    if dz < od: return 0
    n = 0
    while True:
        k = m - 1 + n + 1
        yy, mm = y + k // 12, k % 12 + 1
        dni = calendar.monthrange(yy, mm)[1]
        if f'{yy:04d}-{mm:02d}-{min(d, dni):02d}' > dz: return n
        n += 1
od = min(t['paidOn'] for t in c['tranches'] if 'paidOn' in t)
rata = [{'dzien': dz, 'odDnia': od, 'liczbaRat': pelne_miesiace(od, dz),
         'sumaGr': pelne_miesiace(od, dz) * c['loan']['installment'], 'ograniczona': False} for dz in RATY_DNI]
sumy = {s: sum(z['delta'] for z in c['changes'] if z['status'] == s) for s in ('accepted', 'proposed', 'rejected')}
wg = {}
for z in c['changes']:
    if z['status'] == 'accepted': wg[z.get('stageId')] = wg.get(z.get('stageId'), 0) + z['delta']
wg_lista = [{'etap': k, 'przyjeteGr': wg[k]} for k in sorted(k for k in wg if k)] + \
           ([{'etap': None, 'przyjeteGr': wg[None]}] if None in wg else [])
wplyw = {'przyjeteGr': sumy['accepted'], 'proponowaneGr': sumy['proposed'], 'odrzuconeGr': sumy['rejected'],
         'wgEtapu': wg_lista, 'ograniczona': False}
stany = L(os.path.join(D, 'ceny', 'stany-budowy.json'))['stany']
kol = [e['id'] for e in proces['etapy']]
propozycja = [{'id': s['id'], 'nazwa': s['nazwa'], 'etapy': [e for e in kol if e in s['etapy']]} for s in stany]
json.dump({'opis': 'finanse-dom: dzień HRF 2028-09-15, rata na 3 dni (finanse-dom-licz.py)', 'dzien': DZIEN,
           'hrf': hrf, 'kompletnosc': kompl, 'rata': rata, 'wplyw': wplyw, 'propozycja': propozycja},
          open(os.path.join(K, 'finanse-dom.oczekiwane.json'), 'w', encoding='utf8'), ensure_ascii=False, indent=2)

# --- CSV (dla ostatniego dnia raty) ---
class N(str): pass
def kw(gr):
    if gr is None: return ''
    return N(('-' if gr < 0 else '') + f'{abs(gr)//100},{abs(gr)%100:02d}')
def kom(s):
    if isinstance(s, N): return s
    if s and s[0] in '=+-@\t\r＝＋－＠': s = "'" + s
    return '"' + s.replace('"', '""') + '"' if any(ch in s for ch in ';"\r\n') else s
nazwy_etapow = {e['id']: e['nazwa'] for e in proces['etapy']}
def opis(k):
    b = k['brakuje']; cz = []
    if b['faktury']: cz.append(f"faktury: {b['faktury']}")
    if b['zdjecia']: cz.append(f"zdjęcia: {b['zdjecia']}")
    if b['wpisy']: cz.append(f"wpisy: {b['wpisy']}")
    if b['punkty']: cz.append('punkty: ' + ', '.join(b['punkty']))
    if k['usuniete']: cz.append('dowód usunięty: ' + ', '.join(k['usuniete']))
    return '; '.join(cz)
W = [['Transza', 'Etapy', 'Plan kosztu etapów (zł)', 'Kwota transzy (zł)', 'Data planu', 'Wydatki do dnia (zł)', 'Różnica (zł)', 'Braki w dowodach']]
for h in hrf:
    W.append([h['nazwa'], ', '.join(nazwy_etapow[e] for e in h['etapy']), kw(h['planKosztuGr']), kw(h['kwotaGr']),
              h['dataPlanu'] or '', kw(h['wydatkiDoDniaGr']), kw(h['roznicaGr']), opis(kompl[h['id']])])
W.append([])
r = rata[2]
W.append(['Rata informacyjna (bez oprocentowania)', 'Od dnia', 'Liczba rat', 'Suma rat (zł)'])
W.append(['', r['odDnia'], N(r['liczbaRat']), kw(r['sumaGr'])])
W.append([])
W.append(['Data', 'Rodzaj', 'Zmiana zakresu', 'Etap', 'Wykonawca', 'Różnica brutto (zł)', 'Status', 'Uwagi'])
RODZ = {'annex': 'aneks', 'scope': 'zmiana zakresu'}
ST = {'proposed': 'proponowana', 'accepted': 'przyjęta', 'rejected': 'odrzucona'}
wyk = {w['id']: w['name'] for w in p['construction']['contractors']}
for z in c['changes']:
    W.append([z['date'], RODZ[z['kind']], z['title'], nazwy_etapow.get(z.get('stageId'), z.get('stageId') or ''),
              wyk.get(z.get('contractorId'), z.get('contractorId') or ''), kw(z['delta']), ST[z['status']], z.get('notes', '')])
W.append([])
W.append(['Wpływ zmian (zł)', 'Przyjęte', 'Proponowane', 'Odrzucone'])
W.append(['', kw(sumy['accepted']), kw(sumy['proposed']), kw(sumy['rejected'])])
with open(os.path.join(K, 'finanse-dom.oczekiwane.csv'), 'w', encoding='utf8', newline='') as f:
    f.write('﻿' + ''.join(';'.join(kom(x) for x in w) + '\r\n' for w in W))
