#!/usr/bin/env python3
"""Niezależny rachunek wzorca `przerwy-plan` (E22-01, E22-14a) — NIE używa kodu aplikacji.

Wejście: dane/budowa/proces.json (graf kroków i czasy `max`), budowa-plan.planer.json (procedura domu),
przerwy-fikcyjne.json (3 przerwy fikcyjne + rezerwa 14 dni; liczby zmyślone, tylko do testu).
Reguły (datetime): krok zaczyna w dniu końca ostatniej zależności (kroki spoza procedury pomijamy),
trwa `max` dni; krok `przed` przerwy zaczyna najwcześniej w dniu końca `po` + dni; rezerwa wydłuża
koniec ostatniego kroku (największy koniec; remis — ten, od którego nie zależy żaden inny z remisu).
Zapisuje przerwy-plan.oczekiwane.json obok. Uruchomienie: python3 -I tests/wzorcowe/przerwy-plan-licz.py
(potem prettier na wyniku).
"""
import datetime
import json
import os

K = os.path.dirname(os.path.abspath(__file__))
L = lambda p: json.load(open(p, encoding='utf8'))
proces = L(os.path.join(K, '..', '..', 'dane', 'budowa', 'proces.json'))
baza = L(os.path.join(K, 'budowa-plan.planer.json'))
fik = L(os.path.join(K, 'przerwy-fikcyjne.json'))
procedura = list(baza['procedures'].values())[0]
start = datetime.date.fromisoformat(fik['start'])

kroki = [k for e in proces['etapy'] for k in e['kroki']
         if not k.get('wycofany') and ('procedura' not in k or procedura in k['procedura'])]
id_kroku = {k['id']: k for k in kroki}


def licz(przerwy, rezerwa):
    przed = {}
    for p in przerwy:
        przed.setdefault(p['przed'], []).append(p)
    plan = {}
    for k in kroki:  # zależności zawsze wcześniej w pliku (bez zależności w przód)
        s = start
        for d in k['zaleznosci']:
            if d in plan:
                s = max(s, plan[d][1])
        for p in przed.get(k['id'], []):
            if p['po'] in plan:
                s = max(s, plan[p['po']][1] + datetime.timedelta(days=p['dni']))
        plan[k['id']] = (s, s + datetime.timedelta(days=k['czasTypowyDni']['max']))
    najw = max(v[1] for v in plan.values())
    remis = [i for i, v in plan.items() if v[1] == najw]
    ostatni = [i for i in remis if not any(i in id_kroku[j]['zaleznosci'] for j in remis)]
    assert len(ostatni) == 1, ostatni
    return plan, ostatni[0], najw + datetime.timedelta(days=rezerwa)


iso = lambda pl: {i: [a.isoformat(), b.isoformat()] for i, (a, b) in pl.items()}
plan, ost, koniec_rez = licz(fik['przerwy'], fik['rezerwaDni'])
bez, _, _ = licz([], 0)
wyn = {
    'opis': 'Plan od %s, procedura %s, czas max, 3 przerwy fikcyjne (10, 14, 7 dni) — niezależny skrypt datetime '
            '(przerwy-plan-licz.py); rezerwa 14 dni dodana do końca ostatniego kroku.' % (fik['start'], procedura),
    'przerwy': {'%s>%s' % (p['po'], p['przed']): p['dni'] for p in fik['przerwy']},
    'rezerwa': fik['rezerwaDni'],
    'ostatni': [ost],
    'plan': iso(plan),
    'bezPrzerw': iso(bez),
    'koniecOstatniegoZRezerwa': koniec_rez.isoformat(),
    'plan_ostatni': [plan[ost][0].isoformat(), plan[ost][1].isoformat()],
}
open(os.path.join(K, 'przerwy-plan.oczekiwane.json'), 'w', encoding='utf8').write(
    json.dumps(wyn, ensure_ascii=False, indent=2) + '\n')
