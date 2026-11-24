#!/usr/bin/env python3
"""Niezależny rachunek porównania ze wskaźnikami (E22-07a) na wzorcu `kosztorys-dom-pietrowy`.

NIE używa kodu aplikacji. Wejście:
  kosztorys-dom-pietrowy.oczekiwane.json — ręczny budżet (plan etapów) i przedmiar (posadzki domu),
  wskazniki-fikcyjne.json                — wskaźniki FIKCYJNE (nigdy w dane/),
  dane/ceny/stany-budowy.json            — podział stanów na etapy procesu.
Zasady: koszt stanu = suma planów etapów stanu (etap bez planu pomijany; brak planów → brak kosztu);
  powierzchnia podstawy = suma pól posadzek `dom-1/…` z przedmiaru (mm²);
  oczekiwany = (2·gr/m²·mm² + 10⁶) // (2·10⁶) (połowa w górę);
  odchylenie w pb = znak·((2·|koszt−oczekiwany|·10⁴ + oczekiwany) // (2·oczekiwany));
  porównania brak, gdy: brak wskaźnika, powierzchnia ≤ 0, albo data wskaźnika < dzień − 24 miesiące
  (porównanie napisów RRRR-MM-DD z rokiem dnia − 2).
Uruchomienie: python3 -I tests/wzorcowe/wskazniki-licz.py
  a potem: npx prettier --write tests/wzorcowe/wskazniki.oczekiwane.json
"""
import json, os

K = os.path.dirname(os.path.abspath(__file__))
L = lambda *s: json.load(open(os.path.join(K, *s), encoding='utf8'))
kd = L('kosztorys-dom-pietrowy.oczekiwane.json')
wsk = L('wskazniki-fikcyjne.json')['wskazniki']
stany = L('..', '..', 'dane', 'ceny', 'stany-budowy.json')['stany']
DZIEN = kd['dzis']
plan = {e['etap']: e['planGr'] for e in kd['budzet']['etapy'] if e['planGr'] is not None}
powierzchnia = sum(p['miary']['poleMm2'] for p in kd['przedmiar']['pozycje']
                   if p['element'] == 'posadzka' and p['klucz'].startswith('dom-1/'))
granica = str(int(DZIEN[:4]) - 2) + DZIEN[4:]

wynik = []
for s in stany:
    plany = [plan[e] for e in s['etapy'] if e in plan]
    koszt = sum(plany) if plany else None
    w = next((x for x in wsk if x['stan'] == s['id']), None)
    rek = {'stan': s['id'], 'kosztGr': koszt, 'oczekiwanyGr': None, 'odchylenieBp': None, 'przyczyna': None}
    if w is None:
        rek['przyczyna'] = 'brak-wskaznika'
    elif powierzchnia <= 0:
        rek['przyczyna'] = 'brak-powierzchni'
    elif w['data'] < granica:
        rek['przyczyna'] = 'wskaznik-stary'
    elif koszt is None:
        rek['przyczyna'] = 'brak-kosztu'
    else:
        ocz = (2 * w['grNaM2'] * powierzchnia + 10**6) // (2 * 10**6)
        odch = koszt - ocz
        bp = (2 * abs(odch) * 10**4 + ocz) // (2 * ocz)
        rek['oczekiwanyGr'] = ocz
        rek['odchylenieBp'] = -bp if odch < 0 else bp
    wynik.append(rek)

out = {
    'opis': 'Porównanie kosztów stanów (suma planów etapów) wzorca kosztorys-dom-pietrowy z wskaźnikami FIKCYJNYMI. Liczone skryptem wskazniki-licz.py — bez kodu aplikacji.',
    'dzien': DZIEN,
    'powierzchniaMm2': powierzchnia,
    'stany': wynik,
}
with open(os.path.join(K, 'wskazniki.oczekiwane.json'), 'w', encoding='utf8') as f:
    json.dump(out, f, ensure_ascii=False, indent=2)
    f.write('\n')
