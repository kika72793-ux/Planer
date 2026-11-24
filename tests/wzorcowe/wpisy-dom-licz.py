#!/usr/bin/env python3
"""Niezależny rachunek zestawienia wpisów dla kierownika budowy (E22-05a) — NIE używa kodu aplikacji.

Wejście: protokoly-dom.planer.json (notatnik 6 wpisów, odbiory z logbook, 4 protokoły),
dane/budowa/proces.json, dane/budowa/listy/*.json, dane/budowa/protokoly.json.
Zapisuje: wpisy-dom.oczekiwane.json (zestawienie pełne i trzy filtrowane) oraz wpisy-dom.oczekiwane.csv.
Reguły: wpis notatnika = każdy wpis `construction.journal`; odbiór = punkt `checks.state` ze statusem
done i datą on, który jest rodzaju „odbior” w danych list albo ma logbook=true (punkt własny —
tylko logbook); protokół = każdy element `protocols`. Sortowanie: data, rodzaj (notatnik, odbiór,
protokół), id. Etap punktu z pliku listy (albo stageId punktu własnego), nieznany → ''.
CSV: BOM, średnik, CRLF po każdym wierszu, cudzysłowy RFC 4180, prefiks ' przed =,+,-,@.
Uruchomienie: python3 -I tests/wzorcowe/wpisy-dom-licz.py   (potem prettier na JSON)
"""
import json
import os

K = os.path.dirname(os.path.abspath(__file__))
D = os.path.join(K, '..', '..', 'dane', 'budowa')
L = lambda p: json.load(open(p, encoding='utf8'))

proj = L(os.path.join(K, 'protokoly-dom.planer.json'))
proces = L(os.path.join(D, 'proces.json'))
indeks = L(os.path.join(D, 'listy', 'indeks.json'))
rodzaje = {r['id']: r for r in L(os.path.join(D, 'protokoly.json'))['rodzaje']}

etapy = {e['id']: e['nazwa'] for e in proces['etapy']}
kroki = {k['id']: k['nazwa'] for e in proces['etapy'] for k in e['kroki']}
punkty = {}
for e in indeks['etapy']:
    for p in L(os.path.join(D, 'listy', e['id'] + '.json'))['punkty']:
        punkty[p['id']] = (e['id'], p)
wlasne = {p['id']: p for p in proj['checks']['custom']}

TYPY = {'note': 'Notatka', 'decision': 'Decyzja', 'problem': 'Problem', 'acceptance': 'Odbiór'}
RANGA = {'notatnik': 0, 'odbior': 1, 'protokol': 2}


def wpis(id_, data, rodzaj, etap, krok, tytul, tresc, wynik, podpisal, zdjec):
    return {'id': id_, 'data': data, 'rodzaj': rodzaj, 'etap': etap, 'etapNazwa': etapy.get(etap, etap),
            'krok': krok, 'krokNazwa': None if krok is None else kroki.get(krok, krok),
            'tytul': tytul, 'tresc': tresc, 'wynik': wynik, 'podpisal': podpisal, 'zdjec': zdjec}


def tresc_protokolu(values, rodzaj):
    czesci, uzyte = [], set()
    for p in (rodzaj['pola'] if rodzaj else []):
        if p['id'] in values:
            uzyte.add(p['id'])
            w = values[p['id']]
            czesci.append('%s: %s' % (p['nazwa'], ('tak' if w == 1 else 'nie') if p['rodzaj'] == 'tak-nie' else '%d %s' % (w, p['jednostka'])))
    for k in sorted(values):
        if k not in uzyte:
            czesci.append('%s: %d' % (k, values[k]))
    return '; '.join(czesci)


wszystkie = []
for w in proj['construction']['journal']:
    wszystkie.append(wpis('notatnik:' + w['id'], w['date'], 'notatnik', w['stageId'], w.get('stepId'),
                          TYPY[w['kind']], w['text'], None, None, len(w['photos'])))
for pid, s in proj['checks']['state'].items():
    etap, pkt = punkty.get(pid, (None, None))
    wl = wlasne.get(pid)
    if etap is None:
        etap = wl['stageId'] if wl else ''
    krok = (pkt or {}).get('krok') or (wl or {}).get('stepId')
    if s.get('status') == 'done' and 'on' in s and (s.get('logbook') is True or (pkt and pkt.get('rodzaj') == 'odbior')):
        wszystkie.append(wpis('odbior:' + pid, s['on'], 'odbior', etap, krok,
                              pkt['tytul'] if pkt else (wl['title'] if wl else pid),
                              s.get('notes', ''), None, s.get('who'), len(s.get('coveredPhotos', []))))
    for p in s.get('protocols', []):
        r = rodzaje.get(p['kind'])
        wszystkie.append(wpis('protokol:' + p['id'], p['on'], 'protokol', etap, krok,
                              r['nazwa'] if r else p['kind'], tresc_protokolu(p['values'], r),
                              p['result'], p.get('signedBy'), 0))
wszystkie.sort(key=lambda w: (w['data'], RANGA[w['rodzaj']], w['id']))

ETAPY_F = ['dzialka-formalnosci', 'projekt']
OD, DO = '2027-04-15', '2027-06-21'
filtry = {
    'etapy': {'filtr': {'etapy': ETAPY_F}, 'wpisy': [w for w in wszystkie if w['etap'] in ETAPY_F]},
    'daty': {'filtr': {'od': OD, 'do': DO}, 'wpisy': [w for w in wszystkie if OD <= w['data'] <= DO]},
    'etapyIDaty': {'filtr': {'od': OD, 'do': DO, 'etapy': ETAPY_F},
                   'wpisy': [w for w in wszystkie if OD <= w['data'] <= DO and w['etap'] in ETAPY_F]},
}

with open(os.path.join(K, 'wpisy-dom.oczekiwane.json'), 'w', encoding='utf8') as f:
    json.dump({'opis': 'Zestawienie wpisów dla kierownika budowy policzone niezależnie (wpisy-dom-licz.py).',
               'pelne': wszystkie, 'filtrowane': filtry}, f, ensure_ascii=False, indent=2)
    f.write('\n')

RODZAJ_CSV = {'notatnik': 'notatnik', 'odbior': 'odbiór', 'protokol': 'protokół'}
WYNIK_CSV = {'pass': 'pozytywny (wpisał podpisujący)', 'fail': 'negatywny (wpisał podpisujący)'}


def kom(t):
    if t and t[0] in '=+-@\t\r＝＋－＠':
        t = "'" + t
    if any(c in t for c in ';"\r\n'):
        t = '"' + t.replace('"', '""') + '"'
    return t


wiersze = [['Data', 'Rodzaj', 'Etap', 'Krok', 'Tytuł', 'Treść', 'Wynik', 'Podpisał', 'Liczba zdjęć']]
for w in wszystkie:
    wiersze.append([w['data'], RODZAJ_CSV[w['rodzaj']], w['etapNazwa'], w['krokNazwa'] or '', w['tytul'], w['tresc'],
                    WYNIK_CSV[w['wynik']] if w['wynik'] else '', w['podpisal'] or '', str(w['zdjec'])])
with open(os.path.join(K, 'wpisy-dom.oczekiwane.csv'), 'w', encoding='utf8', newline='') as f:
    f.write('﻿' + ''.join(';'.join(kom(c) for c in r) + '\r\n' for r in wiersze))
