#!/usr/bin/env python3
"""Wzorzec E22-08a: model 3D „wg list” i galeria „przed/po” — NIE używa kodu aplikacji.

Wejście: listy-dom-pietrowy.planer.json (checks, construction), dane/budowa/{proces,model-3d}.json,
dane/budowa/listy/*.json. Wyjście: model-wg-list.oczekiwane.json.
Reguły (ADR-051 p. 9): krok „zbudowany” = status kroku `done` (po uwzględnieniu listy kontrolnej)
ALBO >= 1 obowiązujących punktów kroku i wszystkie `done`; bez planu budowy status kroku = todo.
"""
import json, os, copy
AQ = os.path.dirname(os.path.abspath(__file__))
D = os.path.join(AQ, '..', '..', 'dane', 'budowa')
J = lambda p: json.load(open(p, encoding='utf8'))
projekt = J(os.path.join(AQ, 'listy-dom-pietrowy.planer.json'))
proces = J(os.path.join(D, 'proces.json'))
model = J(os.path.join(D, 'model-3d.json'))
indeks = J(os.path.join(D, 'listy', 'indeks.json'))
listy = [J(os.path.join(D, 'listy', e['id'] + '.json')) for e in indeks['etapy']]
KOLEJNOSC = ['fundamenty','sciany','stropy','schody','dach','okna-dachowe','szyby','skrzydla',
             'posadzki','sufity','okladziny','szczegoly','meble']
ELEW = ['surowa', 'gotowa']; WNETRZA = ['surowe', 'tynk', 'gotowe']

dom = next(o for o in projekt['objects'] if o['type'] == 'house')
procedura = projekt.get('procedures', {}).get(dom['id'])
pietra = max(1, len(dom.get('floors', [])))
checklist = set(projekt.get('checklist', []))
stan = projekt['checks']['state']

def punkty():
    wyn = []
    for l in listy:
        for p in l['punkty']:
            if p.get('wycofany'): continue
            if procedura is not None and 'procedura' in p and procedura not in p['procedura']: continue
            st = stan.get(p['id'], {}).get('status')
            st = st if st in ('done', 'na') else 'todo'
            lk = p.get('listaKontrolna')
            if lk is not None and st != 'na':
                st = 'done' if lk in checklist else 'todo'
            if st == 'na': continue
            wyn.append((p['id'], p.get('krok'), st == 'done'))
        for c in projekt['checks']['custom']:
            if c['stageId'] != l['etap']: continue
            st = stan.get(c['id'], {}).get('status')
            if st == 'na': continue
            wyn.append((c['id'], c.get('stepId'), st == 'done'))
    return wyn

def kroki_punktami():
    per = {}
    for _, k, ok in punkty():
        if k is None: continue
        per[k] = per.get(k, True) and ok
    return {k for k, ok in per.items() if ok}

def widok(z_planem):
    zapisy = projekt['construction']['steps'] if z_planem else {}
    wszystkie = [(e['id'], k) for e in proces['etapy'] for k in e['kroki']]
    obow = [(e, k) for e, k in wszystkie if not k.get('wycofany')
            and (procedura is None or 'procedura' not in k or procedura in k['procedura'])]
    status = {}
    for e, k in obow:
        s = zapisy.get(k['id'], {}).get('status', 'todo')
        if 'listaKontrolna' in k:
            zr = k['listaKontrolna'] in checklist
            if zr != (s == 'done'):
                s = 'done' if zr else ('doing' if zapisy.get(k['id'], {}).get('start') else 'todo')
        status[k['id']] = s
    punktowe = kroki_punktami()
    gotowy = lambda kid: status.get(kid) == 'done' or kid in punktowe
    czesci, mury, stropy, elew, wnetrze = set(), 0, 0, 'surowa', 'surowe'
    for m in model['kroki']:
        if not gotowy(m['krok']): continue
        zakres = {'parter': min(1, pietra), 'wyzsze': max(0, pietra - 1)}.get(m.get('kondygnacje'), pietra)
        if 'sciany' in m['czesci']: mury += zakres
        if 'stropy' in m['czesci']: stropy += zakres
        czesci.update(m['czesci'])
        w = m.get('wyglad', {})
        if 'elewacja' in w and ELEW.index(w['elewacja']) > ELEW.index(elew): elew = w['elewacja']
        if 'wnetrze' in w and WNETRZA.index(w['wnetrze']) > WNETRZA.index(wnetrze): wnetrze = w['wnetrze']
    typy = {t for t, k in model['obiekty'].items() if gotowy(k)}
    etap = next((e['id'] for e in proces['etapy'] if any(
        ee == e['id'] and status[k['id']] != 'skipped' and not gotowy(k['id']) for ee, k in obow)),
        proces['etapy'][-1]['id'])
    return {
        'etapId': etap,
        'czesci': sorted(czesci, key=lambda c: KOLEJNOSC.index(c)),
        'kondygnacjeMurow': min(mury, pietra), 'kondygnacjeStropow': min(stropy, pietra),
        'wyglad': {'elewacja': elew, 'wnetrze': wnetrze},
        'obiekty': [o['id'] for o in projekt['objects'] if o['type'] in typy],
    }

def galeria(etap, z_dziennikiem):
    przed, po = [], []
    poz = 0
    ids_etapu = []
    for l in listy:
        if l['etap'] == etap: ids_etapu += [p['id'] for p in l['punkty']]
    ids_etapu += [c['id'] for c in projekt['checks']['custom'] if c['stageId'] == etap]
    for pid in ids_etapu:
        s = stan.get(pid, {})
        for cel, pole in ((przed, 'coveredPhotos'), (po, 'photos')):
            for f in s.get(pole, []):
                cel.append((s.get('on') is None, s.get('on') or '', 0, poz, f, 'punkt', pid)); poz += 1
    if z_dziennikiem:
        for w in projekt['construction']['journal']:
            if w['stageId'] != etap: continue
            cel = przed if w['kind'] == 'acceptance' else po
            for f in w['photos']:
                cel.append((False, w['date'], 1, poz, f, 'wpis', w['id'])); poz += 1
    def wyj(l):
        widz, o = set(), []
        for brak, data, _, _, f, zr, zid in sorted(l, key=lambda t: t[:4]):
            if f in widz: continue
            widz.add(f); o.append({'id': f, 'data': None if brak else data, 'zrodlo': zr, 'zrodloId': zid})
        return o
    return {'przed': wyj(przed), 'po': wyj(po)}

etapy_gal = sorted({e for e in (
    [l['etap'] for l in listy if any(stan.get(p['id'], {}).get(k) for p in l['punkty'] for k in ('photos', 'coveredPhotos'))]
    + [c['stageId'] for c in projekt['checks']['custom'] if stan.get(c['id'], {}).get('photos')]
    + [w['stageId'] for w in projekt['construction']['journal'] if w['photos']])})
def scenariusz(nazwa, kroki, pomin=()):
    """Fixture bez planu budowy + dodatkowo odhaczone punkty podanych kroków (poza `pomin`)."""
    global stan
    baza = stan
    ids = [i for i, k, _ in punkty() if k in kroki and i not in pomin]
    stan = {**baza, **{i: {'status': 'done', 'on': '2027-09-15'} for i in ids}}
    w = widok(False)
    stan = baza
    return {'nazwa': nazwa, 'odhaczone': ids, 'widok': w}

scenariusze = [
    scenariusz('fundament', {'lawy-fundamentowe'}),
    scenariusz('mury-parteru-i-strop', {'lawy-fundamentowe', 'mury-parteru', 'strop-nad-parterem'}),
    scenariusz('pietro-bez-jednego-punktu', {'lawy-fundamentowe', 'mury-parteru', 'mury-pietra'}, {'sso-mury-pietra-wiazanie'}),
    scenariusz('pietro', {'lawy-fundamentowe', 'mury-parteru', 'mury-pietra'}),
    scenariusz('wykonczenie', {'lawy-fundamentowe', 'mury-parteru', 'strop-nad-parterem', 'mury-pietra',
        'strop-nad-pietrem', 'schody-konstrukcyjne', 'pokrycie-dachu', 'okna-dachowe', 'montaz-okien',
        'tynki-wewnetrzne', 'wylewki', 'tynk-elewacyjny', 'parapety-i-cokol', 'gladzie-i-malowanie',
        'montaz-kuchni-i-mebli', 'sciany-dzialowe', 'taras', 'podjazd-i-dojscia', 'ogrodzenie-i-brama',
        'zielen', 'przylacze-wody-i-kanalizacji'}),
]
wyj = {
    'scenariusze': scenariusze,
    'dzien': '2027-09-15',
    'bezPlanu': widok(False),
    'zPlanem': widok(True),
    'etapyGalerii': etapy_gal,
    'galeriaBezPlanu': {e: galeria(e, False) for e in etapy_gal},
    'galeriaZPlanem': {e: galeria(e, True) for e in etapy_gal},
}
with open(os.path.join(AQ, 'model-wg-list.oczekiwane.json'), 'w', encoding='utf8') as f:
    json.dump(wyj, f, ensure_ascii=False, indent=2); f.write('\n')
