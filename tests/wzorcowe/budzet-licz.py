#!/usr/bin/env python3
"""Niezależny rachunek budżetu wzorca `kosztorys-dom` (E17-03a) — NIE używa kodu aplikacji.

Wejście: kosztorys-dom.planer.json (`costs.budget`, `costs.expenses`, `construction`),
kosztorys-dom.kosztorys.json (brutto etapów z kosztorysu), dane/budowa/proces.json.
Zasady: plan = budget[etap] albo brutto etapu z kosztorysu (> 0); wydatek netto → brutto
= netto + (2·netto·st + 10⁴)//(2·10⁴) (st z costs.vatRates; brak → bez zmiany); zwrot odejmuje;
odchylenie = wydatki − plan, w pb: znak·((2·|dev|·10⁴ + plan)//(2·plan)); etap zakończony =
wszystkie obowiązujące (procedura „permit”, bez pominiętych) kroki ze statusem done.
Uruchomienie: python3 -I tests/wzorcowe/budzet-licz.py
"""
import json, os
K = os.path.dirname(os.path.abspath(__file__))
L = lambda p: json.load(open(p, encoding='utf8'))
d = L(os.path.join(K, 'kosztorys-dom.planer.json'))
kosz = L(os.path.join(K, 'kosztorys-dom.kosztorys.json'))
proces = L(os.path.join(K, '..', '..', 'dane', 'budowa', 'proces.json'))
costs, steps = d['costs'], d['construction']['steps']
PROC = 'permit'


def brutto(w):
    if w['includesVat']:
        return w['amount']
    st = costs['vatRates'].get(w.get('vatKey', ''))
    return w['amount'] if st is None else w['amount'] + (2 * w['amount'] * st + 10000) // 20000


wyd = {}
for w in costs['expenses']:
    x = wyd.setdefault(w['stageId'], dict(wydatki=0, n=0, zwrotow=0, niepelny=False))
    b = brutto(w)
    x['niepelny'] |= (not w['includesVat']) and costs['vatRates'].get(w.get('vatKey', '')) is None
    x['wydatki'] += -b if w['kind'] == 'refund' else b
    x['n'] += 1
    x['zwrotow'] += w['kind'] == 'refund'


def zakonczony(e):
    ob = [k for k in e['kroki'] if not k.get('wycofany') and (k.get('procedura') is None or PROC in k['procedura'])]
    st = [steps.get(k['id'], {}).get('status', 'todo') for k in ob]
    pomin = st.count('skipped')
    ob_n = len(st) - pomin
    if ob_n == 0 and pomin == 0:
        return None
    return st.count('done') == ob_n


def bp(dev, plan):
    s = -1 if dev < 0 else 1
    return s * ((2 * abs(dev) * 10000 + plan) // (2 * plan))


znane = [e['id'] for e in proces['etapy']]
kolejnosc = znane + [s for s in wyd if s not in znane]
etapy = []
for s in kolejnosc:
    if s in costs['budget']:
        plan, zr = costs['budget'][s], 'reczny'
    elif kosz['etapy'].get(s, {}).get('bruttoGr', 0) > 0:
        plan, zr = kosz['etapy'][s]['bruttoGr'], 'kosztorys'
    else:
        plan = zr = None
    if plan is None and s not in wyd:
        continue
    w = wyd.get(s, dict(wydatki=0, n=0, zwrotow=0, niepelny=False))
    ep = next((e for e in proces['etapy'] if e['id'] == s), None)
    dev = None if plan is None else w['wydatki'] - plan
    etapy.append(dict(etap=s, planGr=plan, planZrodlo=zr, wydatkiGr=w['wydatki'], wydatkow=w['n'], zwrotow=w['zwrotow'],
                      odchylenieGr=dev, odchylenieBp=None if plan is None else bp(dev, plan),
                      zakonczony=zakonczony(ep) if ep else None, niepelny=w['niepelny']))
plan_r = sum(e['planGr'] or 0 for e in etapy)
wyd_r = sum(e['wydatkiGr'] for e in etapy)
osz = sorted([dict(etap=e['etap'], planGr=e['planGr'], wydatkiGr=e['wydatkiGr'], oszczednoscGr=e['planGr'] - e['wydatkiGr'])
              for e in etapy if e['zakonczony'] is True and e['planGr'] is not None and e['wydatkow'] > 0 and e['wydatkiGr'] < e['planGr']],
             key=lambda x: -x['oszczednoscGr'])
# ostrzeżenia ustalone ręcznie z danych (patrz opis)
ostrz = {'netto-bez-stawki': ['e-06'], 'nieznany-etap': ['e-10'], 'nieznany-krok': ['e-12'],
         'krok-z-innego-etapu': ['e-11'], 'nieznana-pozycja': ['e-07'], 'przed-planem': ['e-04'], 'bez-pozycji': 'zbiorcze: 6 wydatków'}
res = dict(opis='Budżet wzorca kosztorys-dom: 12 wydatków (zwroty e-03, e-09; netto bez stawki e-06; nieznany etap e-10; '
           'nieznany krok e-12; krok z innego etapu e-11; nieznana pozycja e-07; wydatek przed planem e-04). '
           'Plan ręczny: dzialka-formalnosci i stan-zero; pozostałe z kosztorysu. Etap dzialka-formalnosci zakończony '
           '(krok warunki-przylaczenia: done w construction i na checklist w tym wzorcu). Liczone skryptem budzet-licz.py.',
           etapy=etapy, razem=dict(planGr=plan_r, wydatkiGr=wyd_r, odchylenieGr=wyd_r - plan_r, odchylenieBp=bp(wyd_r - plan_r, plan_r),
                                   niepelny=any(e['niepelny'] for e in etapy)),
           oszczednosci=osz, ostrzezenia=ostrz)
with open(os.path.join(K, 'kosztorys-dom.budzet.json'), 'w', encoding='utf8') as f:
    json.dump(res, f, ensure_ascii=False, indent=2); f.write('\n')
print(json.dumps(res['razem']), [ (e['etap'],e['zakonczony']) for e in etapy])
