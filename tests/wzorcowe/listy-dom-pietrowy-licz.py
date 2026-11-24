#!/usr/bin/env python3
"""Wzorzec akceptacyjny etapu 21 (E21-07): `listy-dom-pietrowy` — NIE używa kodu aplikacji.

Wejście: `ceny-dom-pietrowy.planer.json` (E18-04) i jego `.oczekiwane.json` (kosztorys liczony
niezależnie), `dane/budowa/listy/*.json` (17 etapów, treść), `dane/budowa/proces.json` (kroki).
Wyjście:
  listy-dom-pietrowy.planer.json      — projekt wejściowy + `checks` + `checkItemId` (schemat 18),
  listy-dom-pietrowy.oczekiwane.json  — ręcznie (algorytmem z ADR-049 p. 11–12) policzone: postęp etapów
                                        i całości, filtry, „co teraz”, terminy, ceny punktów, budżet.

Zawartość `checks` (wszystko wybierane regułą, więc powtarzalne):
  - dokładnie 6 punktów „nie dotyczy”, w 6 różnych etapach,
  - punkty odhaczone (`done`) w KAŻDYM z 17 etapów (pierwsze 2–4 punkty „zwykłe” etapu),
  - 8 własnych (`custom`), w tym 3 usterki (`defect`),
  - 10 zdjęć: 3 „przed zakryciem” (`coveredPhotos`) + 7 zwykłych (`photos`), wszystkie id różne,
  - 3 odbiory przed zakryciem (`przedZakryciem`) odhaczone ze zdjęciem i wpisem w dzienniku (`logbook`),
  - 2 decyzje „najpóźniej do” (`najpozniejPrzed`) z własnym terminem `due` wcześniejszym niż start kroku,
  - 5 terminów `due` (2 zaległe, 1 dziś, 2 przyszłe względem 2027-09-15),
  - 8 wydatków z `checkItemId` (7 istniejących + nowy `w-16` w etapie list `finanse`),
  - 3 ceny planowane własne: pozycje własne `wlasna-1..3` z `checkItemId`.
Liczenie: postęp = ⌊100·zrobione/obowiązujące⌋ (nie dotyczy poza mianownikiem; procedura „permit”);
„co teraz”: zaległe → pilne decyzje (≤ 14 dni, tylko z terminu kroku) → krytyczne → kolejność w etapie bieżącym
(etap kroku „w toku”, inaczej pierwszy procesowy < 100 %), najwyżej 3; ceny: brutto, wydatek netto →
brutto = netto + (2·netto·st + 10⁴) // 2·10⁴, zwrot odejmuje; budżet etapu: plan ręczny albo brutto kosztorysu.
Uruchomienie: python3 -I tests/wzorcowe/listy-dom-pietrowy-licz.py   (potem prettier na wyniku)
"""
import copy
import datetime
import json
import os

K = os.path.dirname(os.path.abspath(__file__))
D = os.path.join(K, '..', '..', 'dane', 'budowa')


def L(p):
    return json.load(open(p, encoding='utf8'))


baza = L(os.path.join(K, 'ceny-dom-pietrowy.planer.json'))
koszt = L(os.path.join(K, 'ceny-dom-pietrowy.oczekiwane.json'))
indeks = L(os.path.join(D, 'listy', 'indeks.json'))['etapy']
proces = L(os.path.join(D, 'proces.json'))
PROC = baza['procedures']['dom-1']
assert PROC == 'permit'
DZIS = koszt['dzis']  # 2027-09-15


def dzien(s):
    return datetime.date.fromisoformat(s)


def plus(s, n):
    return (dzien(s) + datetime.timedelta(days=n)).isoformat()


# ---------------------------------------------------------------- dane list
ETAPY = [e['id'] for e in indeks]
assert len(ETAPY) == 17
LISTY = {e: L(os.path.join(D, 'listy', e + '.json')) for e in ETAPY}
PROCESOWE = [e['id'] for e in proces['etapy']]
KROKI_OBOW = {}
for e in proces['etapy']:
    for k in e['kroki']:
        if k.get('wycofany'):
            continue
        if 'procedura' in k and PROC not in k['procedura']:
            continue
        KROKI_OBOW[k['id']] = (e['id'], k)


def obowiazuje_proc(p):
    return not p.get('wycofany') and ('procedura' not in p or PROC in p['procedura'])


def zwykly(p):
    """Kandydat na „zrobiony” według reguły: obowiązujący, bez listy kontrolnej E4-09, bez roli specjalnej."""
    return (obowiazuje_proc(p) and 'listaKontrolna' not in p and not p.get('przedZakryciem')
            and p.get('rodzaj') != 'decyzja' and not p.get('krytyczny'))


# ---------------------------------------------------------------- wybór punktów
stan = {}
uzyte = set()


def daj(pid, **pola):
    assert pid not in uzyte, pid
    uzyte.add(pid)
    stan[pid] = pola


def data_etapu(i):
    return plus('2027-03-01', 9 * i)


# 1. Odhaczone: pierwsze 2–4 „zwykłe” punkty każdego etapu (2 + i % 3), nie dotyczy zostawiamy na później.
zrobione_wg_etapu = {}
for i, e in enumerate(ETAPY):
    kandydaci = [p['id'] for p in LISTY[e]['punkty'] if zwykly(p)]
    n = 2 + (i % 3)
    zrobione_wg_etapu[e] = kandydaci[:n]
    assert len(zrobione_wg_etapu[e]) == n, e
    for pid in kandydaci[:n]:
        daj(pid, status='done', on=data_etapu(i))

# 2. Nie dotyczy: ostatni „zwykły” podstawowy punkt w 6 etapach.
for e in ['finanse', 'projekt', 'dach', 'instalacje', 'elewacja', 'zagospodarowanie']:
    p = [x['id'] for x in LISTY[e]['punkty'] if zwykly(x) and x['id'] not in uzyte and x['poziom'] == 'podstawowy'][-1]
    daj(p, status='na')

# 3. Trzy odbiory przed zakryciem: dwa w stan-zero, jeden w instalacjach.
ODBIORY = []
for e, n in [('stan-zero', 2), ('instalacje', 1)]:
    ODBIORY += [p['id'] for p in LISTY[e]['punkty'] if p.get('przedZakryciem') and obowiazuje_proc(p)][:n]
assert len(ODBIORY) == 3

# 4. Zdjęcia: 10 różnych id.
FOTO = ['zdj-' + 'e21' + format(i, '09x') for i in range(1, 11)]  # 12 znaków po „zdj-”
assert all(len(f) == 16 for f in FOTO)
pokryte = FOTO[:3]
zwykle = FOTO[3:]
for pid, f in zip(ODBIORY, pokryte):
    d_ = data_etapu(5 if pid.startswith('sz-') else 9)
    daj(pid, status='done', on=d_, logbook=True, coveredPhotos=[f], notes='Odbiór przed zakryciem, wpis w dzienniku.')

# 5. Własne punkty (8, w tym 3 usterki).
WLASNE = [
    dict(id='moj-finanse01', stageId='finanse', title='Umówić spotkanie z doradcą finansowym', kind='decision'),
    dict(id='moj-dzialka01', stageId='dzialka-formalnosci', stepId='ocena-dzialki', title='Zrobić zdjęcia granic działki', kind='task'),
    dict(id='moj-projekt01', stageId='projekt', title='Zapytać sąsiada o zgodę na okno od strony budowy',
         why='Sąsiad ma okno od strony budowy.', kind='task'),
    dict(id='moj-przylacza1', stageId='przylacza', title='Ustalić trasę przyłącza wody z sąsiadem', kind='task'),
    dict(id='moj-stanzero1', stageId='stan-zero', stepId='wykopy', title='Zrobić zdjęcia dna wykopu', kind='task'),
    dict(id='moj-usterka01', stageId='przeprowadzka-meble', title='Rysa na świeżo malowanej ścianie w salonie', kind='defect'),
    dict(id='moj-usterka02', stageId='po-budowie', title='Okno w sypialni nie domyka się do końca', kind='defect'),
    dict(id='moj-usterka03', stageId='po-budowie', title='Plama na suficie po deszczu', why='Sprawdzić dach i obróbki.', kind='defect'),
]
assert len(WLASNE) == 8 and sum(w['kind'] == 'defect' for w in WLASNE) == 3
daj('moj-dzialka01', status='done', on='2027-03-05', photos=[zwykle[0]], who='Ja')
daj('moj-stanzero1', status='done', on='2027-07-30', photos=[zwykle[1]])
daj('moj-usterka01', status='done', on='2027-09-10', photos=[zwykle[2]], who='Ekipa malarska', notes='Poprawione, do sprawdzenia po wyschnięciu.')
daj('moj-usterka02', due='2027-10-20', who='Producent okien', photos=[zwykle[3]], mine=True)
daj('moj-usterka03', photos=[zwykle[4]])
daj('moj-finanse01', due='2027-09-15', mine=True)
daj('moj-projekt01', mine=False)

# 6. Zdjęcia na zwykłych punktach danych (razem 7 zwykłych: 5 wyżej + 2 tutaj).
zd = [x for e in ETAPY for x in zrobione_wg_etapu[e]]
daj_foto = [zd[5], zd[11]]
for pid, f in zip(daj_foto, zwykle[5:7]):
    stan[pid]['photos'] = [f]
assert len(zwykle) == 7

# 7. „Kto” i notatki na punktach danych.
stan[zd[0]]['who'] = 'Jan (geodeta)'
stan[zd[0]]['notes'] = 'Opinia geotechniczna dostarczona.'
stan[zd[3]]['who'] = 'Ja'

# 8. Dwie decyzje „najpóźniej do” z własnym terminem wcześniejszym niż start kroku.
daj('in-decyzja-gniazda-laczniki', due='2027-09-30', notes='Zebrać potrzeby rodziny.')
daj('sz-decyzja-przepusty', due='2027-09-10')
# 9. Pozostałe terminy `due` (razem 5 z moj-usterka02, moj-finanse01): jeden zaległy w bieżącym etapie.
DZ = [p['id'] for p in LISTY['dzialka-formalnosci']['punkty'] if obowiazuje_proc(p) and 'listaKontrolna' not in p
      and p['id'] not in uzyte and p.get('rodzaj') != 'decyzja']
daj(DZ[0], due='2027-09-01')

# ---------------------------------------------------------------- projekt wzorca
d = copy.deepcopy(baza)
d['checks'] = {
    'state': dict(sorted(stan.items(), key=lambda kv: kv[0])),
    'custom': WLASNE,
}
# Wydatki z checkItemId: 7 istniejących (etap wydatku = etap punktu) + nowy w etapie list `finanse`.
PUNKT_WYDATKU = {
    'w-01': 'dz-ocena-dzialki', 'w-02': 'moj-dzialka01', 'w-03': 'dz-ocena-dzialki',
    'w-05': 'moj-projekt01', 'w-08': 'pz-oplata', 'w-13': 'moj-stanzero1', 'w-14': 'za-ogrodzenie-brama',
}
# Punkty danych użyte w mapie muszą istnieć i leżeć w etapie wydatku — wybieramy je z danych.
def pierwszy(e, warunek=lambda p: True):
    return [p['id'] for p in LISTY[e]['punkty'] if obowiazuje_proc(p) and warunek(p)][0]


PUNKT_WYDATKU['w-01'] = pierwszy('dzialka-formalnosci', lambda p: 'listaKontrolna' not in p)
PUNKT_WYDATKU['w-03'] = PUNKT_WYDATKU['w-01']  # zwrot do tego samego punktu
PUNKT_WYDATKU['w-08'] = pierwszy('pozwolenie-zgloszenie', lambda p: 'listaKontrolna' not in p)
PUNKT_WYDATKU['w-14'] = pierwszy('zagospodarowanie', lambda p: 'pozycjeCennika' in p)
PUNKT_WYDATKU['w-13'] = 'moj-stanzero1'
n_wyd = 0
for w in d['costs']['expenses']:
    if w['id'] in PUNKT_WYDATKU:
        w['checkItemId'] = PUNKT_WYDATKU[w['id']]
        n_wyd += 1
d['costs']['expenses'].append({
    'id': 'w-16', 'date': '2027-03-02', 'stageId': 'finanse', 'kind': 'expense', 'amount': 250000,
    'includesVat': True, 'description': 'Opłata przygotowawcza za kosztorys bankowy', 'photos': [],
    'checkItemId': 'moj-finanse01',
})
n_wyd += 1
assert n_wyd == 8
# Trzy ceny planowane własne.
PUNKT_CENY = {'wlasna-1': pierwszy('przylacza', lambda p: 'listaKontrolna' not in p),
              'wlasna-2': 'moj-stanzero1',
              'wlasna-3': [p['id'] for p in LISTY['przylacza']['punkty'] if obowiazuje_proc(p) and 'listaKontrolna' not in p][1]}
for it in d['costs']['items']:
    it['checkItemId'] = PUNKT_CENY[it['id']]
assert len(d['costs']['items']) == 3

json.dump(d, open(os.path.join(K, 'listy-dom-pietrowy.planer.json'), 'w', encoding='utf8'), ensure_ascii=False, indent=2)

# ---------------------------------------------------------------- liczenie: widok punktów
checklist = set(d['checklist'])
state = d['checks']['state']
custom = d['checks']['custom']
widok = []  # kolejność: etap po etapie, najpierw dane, potem własne etapu
ostrz = []
for e in ETAPY:
    for p in LISTY[e]['punkty']:
        s = state.get(p['id'], {})
        st = s.get('status', 'todo')
        if 'listaKontrolna' in p and st != 'na':
            zrob = p['listaKontrolna'] in checklist
            if zrob != (st == 'done') and s.get('status') in ('done', 'na'):
                ostrz.append(('rozbieznosc-listy-kontrolnej', p['id']))
            st = 'done' if zrob else 'todo'
        widok.append(dict(id=p['id'], etap=e, tytul=p['tytul'], poziom=p['poziom'], krytyczny=bool(p.get('krytyczny')),
                          odpowiada=p['odpowiada'], rodzaj=p.get('rodzaj', 'zadanie'), pz=bool(p.get('przedZakryciem')),
                          nast=p.get('najpozniejPrzed'), status=st, due=s.get('due'),
                          mine=s.get('mine', p['odpowiada'] == 'inwestor'), wlasny=False,
                          obow=obowiazuje_proc(p) and st != 'na', wyc=bool(p.get('wycofany')), poz_cen=p.get('pozycjeCennika', [])))
    for c in custom:
        if c['stageId'] != e:
            continue
        s = state.get(c['id'], {})
        st = s.get('status', 'todo')
        widok.append(dict(id=c['id'], etap=e, tytul=c['title'], poziom='podstawowy', krytyczny=False, odpowiada='inwestor',
                          rodzaj={'task': 'zadanie', 'defect': 'usterka', 'decision': 'decyzja'}[c.get('kind', 'task')],
                          pz=False, nast=None, status=st, due=s.get('due'), mine=s.get('mine', True), wlasny=True,
                          obow=st != 'na', wyc=False, poz_cen=[]))
znane = {w['id'] for w in widok}
for k in state:
    if k not in znane:
        ostrz.append(('nieznany-punkt', k))
assert ostrz == [], ostrz


def postep(punkty):
    zr = ob = pom = 0
    for p in punkty:
        if p['wyc']:
            continue
        if p['status'] == 'na':
            pom += 1
        elif p['obow']:
            ob += 1
            zr += p['status'] == 'done'
    return dict(zrobione=zr, obowiazujace=ob, pominiete=pom, procent=None if ob == 0 else (100 * zr) // ob)


postep_etapow = {e: postep([p for p in widok if p['etap'] == e]) for e in ETAPY}
postep_calosci = postep(widok)
assert all(postep_etapow[e]['zrobione'] >= 2 for e in ETAPY)
assert sum(1 for p in widok if p['status'] == 'na') == 6
assert postep_calosci['zrobione'] == sum(v['zrobione'] for v in postep_etapow.values())

# ---------------------------------------------------------------- harmonogram (terminy kroków)
steps = d['construction']['steps']


def termin_kroku(kid):
    if kid is None or kid not in KROKI_OBOW:
        return None
    z = steps.get(kid, {})
    return z.get('start') or z.get('planStart')


def terminy(dz):
    wynik = []
    for p in widok:
        if not p['obow'] or p['status'] != 'todo':
            continue
        kand = []
        if p['due']:
            kand.append((p['due'], 'wlasny'))
        t = termin_kroku(p['nast'])
        if t:
            kand.append((t, 'najpozniej-przed'))
        if not kand:
            continue
        najb = kand[0]
        for c in kand[1:]:
            if c[0] < najb[0]:
                najb = c
        dni = (dzien(najb[0]) - dzien(dz)).days
        wynik.append(dict(id=p['id'], termin=najb[0], zrodlo=najb[1], dni=dni,
                          kat='zalegly' if dni < 0 else 'dzis' if dni == 0 else 'nadchodzacy'))
    return sorted(wynik, key=lambda x: (x['termin'], x['id']))


def widoczne(poziom):
    return [p for p in widok if p['wlasny'] or poziom != 'prosty' or p['poziom'] == 'podstawowy']


def do_zrobienia(p):
    return p['obow'] and p['status'] == 'todo'


def co_teraz(dz, poziom, limit=3):
    kand = [p for p in widoczne(poziom) if do_zrobienia(p)]
    if not kand:
        return []
    ter = {t['id']: t for t in terminy(dz)}
    kolejnosc = {p['id']: i for i, p in enumerate(widok)}
    etapy_k = {p['etap'] for p in kand}
    w_toku = None
    for kid, (eid, k) in KROKI_OBOW.items():  # kolejność procesu
        st = steps.get(kid, {}).get('status', 'todo')
        if 'listaKontrolna' in k:
            zrob = k['listaKontrolna'] in checklist
            if zrob != (st == 'done'):
                st = 'done' if zrob else ('doing' if (st == 'done' and steps.get(kid, {}).get('start')) else 'todo' if st == 'done' else st)
        if st == 'doing' and eid in etapy_k:
            w_toku = eid
            break
    if w_toku:
        biezacy = w_toku
    else:
        kol = [e for e in ETAPY if e in PROCESOWE] + [e for e in ETAPY if e not in PROCESOWE]
        biezacy = next((e for e in kol if postep_etapow[e]['procent'] is not None and postep_etapow[e]['procent'] < 100
                        and e in etapy_k), None)
    wynik, u = [], set()

    def dodaj(lista, powod):
        for p in lista:
            if len(wynik) >= limit:
                return
            if p['id'] in u:
                continue
            u.add(p['id'])
            wynik.append([p['id'], powod, ter[p['id']]['termin'] if p['id'] in ter else None])

    def po_terminie(p):
        return (ter[p['id']]['termin'] if p['id'] in ter else '', kolejnosc[p['id']])
    dodaj(sorted([p for p in kand if p['id'] in ter and ter[p['id']]['kat'] == 'zalegly'], key=po_terminie), 'zalegly')
    dodaj(sorted([p for p in kand if p['rodzaj'] == 'decyzja' and p['id'] in ter and ter[p['id']]['zrodlo'] == 'najpozniej-przed'
                  and 0 <= ter[p['id']]['dni'] <= 14], key=po_terminie), 'pilna-decyzja')
    w_etapie = [p for p in kand if p['etap'] == biezacy]
    dodaj([p for p in w_etapie if p['krytyczny']], 'krytyczny')
    dodaj(w_etapie, 'kolejny')
    # E21-08b: ostatnie miejsce = pierwszy krytyczny, niezrobiony punkt etapu przygotowania (etap `lista` przed
    # pierwszym etapem procesu w indeksie, dziś `finanse`), o ile limit >= 2 i nie ma go jeszcze w wyniku.
    poczatek = next(i for i, e in enumerate(ETAPY) if e in PROCESOWE)
    przyg = set(ETAPY[:poczatek])
    cand = sorted([p for p in kand if p['etap'] in przyg and p['krytyczny']], key=lambda p: kolejnosc[p['id']])
    if cand and limit >= 2 and cand[0]['id'] not in u:
        p0 = cand[0]
        del wynik[limit - 1:]
        wynik.append([p0['id'], 'zalegly' if p0['id'] in ter and ter[p0['id']]['kat'] == 'zalegly' else 'krytyczny',
                      ter[p0['id']]['termin'] if p0['id'] in ter else None])
    return wynik


# Daty: dziś wzorca; 2027-09-05 (1 zaległy, 2 decyzje pilne z terminu kroku); 2027-08-20 (brak zaległych i pilnych);
# po wszystkich terminach.
DATA_PILNA = '2027-09-05'
DATA_SPOKOJNA = '2027-08-20'
DATY = [DZIS, DATA_PILNA, DATA_SPOKOJNA, '2027-12-05', '2028-12-31']
co = {dz: {**{poz: co_teraz(dz, poz) for poz in ('pelny', 'prosty')}, 'pelny-limit-10': co_teraz(dz, 'pelny', 10)} for dz in DATY}
ter_out = {dz: [[t['id'], t['termin'], t['zrodlo'], t['dni'], t['kat']] for t in terminy(dz)] for dz in DATY}

filtry = {
    'do-zrobienia': len([p for p in widok if do_zrobienia(p)]),
    'doZrobieniaPoziomProsty': len([p for p in widoczne('prosty') if do_zrobienia(p)]),
    'krytyczne': [p['id'] for p in widok if do_zrobienia(p) and p['krytyczny']],
    'przed-zakryciem': [p['id'] for p in widok if do_zrobienia(p) and p['pz']],
    'moje': [p['id'] for p in widok if do_zrobienia(p) and p['mine']],
    'usterkiOtwarte': [p['id'] for p in widok if do_zrobienia(p) and p['rodzaj'] == 'usterka'],
}
# Ile punktów danych ma „zaawansowany” i jest ukrytych w poziomie prostym (własne zawsze widoczne).
ukryte_prosty = len([p for p in widok if not p['wlasny'] and p['poziom'] == 'zaawansowany'])

# ---------------------------------------------------------------- ceny punktów
costs = d['costs']
poz = koszt['kosztorys']['pozycje']
brutto_poz = {}
n_poz = {}
for r in poz:
    if '|' in r['klucz']:
        i = r['klucz'].split('|')[1]
        brutto_poz[i] = brutto_poz.get(i, 0) + r['bruttoGr']
        n_poz[i] = n_poz.get(i, 0) + 1
brutto_wl = {r['klucz'].split('/')[1]: r['bruttoGr'] for r in poz if r['klucz'].startswith('wlasna/')}


def brutto_wydatku(w):
    if w['includesVat']:
        return w['amount']
    st = costs['vatRates'].get(w.get('vatKey'))
    return w['amount'] if st is None else w['amount'] + (2 * w['amount'] * st + 10000) // 20000


ceny = {}


def wpis(i):
    return ceny.setdefault(i, dict(model=0, wierszy=0, wlasne=0, wlasnych=0, wydatki=0))


for p in widok:
    for i in p['poz_cen']:
        if n_poz.get(i):
            w = wpis(p['id'])
            w['model'] += brutto_poz[i]
            w['wierszy'] += n_poz[i]
for it in costs['items']:
    w = wpis(it['checkItemId'])
    w['wlasne'] += brutto_wl[it['id']]
    w['wlasnych'] += 1
for w in costs['expenses']:
    if 'checkItemId' in w:
        b = brutto_wydatku(w)
        wpis(w['checkItemId'])['wydatki'] += -b if w['kind'] == 'refund' else b
ceny_out = {}
for i, w in sorted(ceny.items()):
    ceny_out[i] = dict(planGr=None if w['wierszy'] + w['wlasnych'] == 0 else w['model'] + w['wlasne'],
                       zModeluGr=w['model'], wlasneGr=w['wlasne'], wydatkiGr=w['wydatki'],
                       podwojne=w['wierszy'] > 0 and w['wlasnych'] > 0)

# ---------------------------------------------------------------- budżet (z etapami list)
wyd = {}
for w in costs['expenses']:
    x = wyd.setdefault(w['stageId'], dict(wydatki=0, n=0, zwrotow=0))
    b = brutto_wydatku(w)
    x['wydatki'] += -b if w['kind'] == 'refund' else b
    x['n'] += 1
    x['zwrotow'] += w['kind'] == 'refund'
bud = []
kolejnosc_b = ['finanse'] + [e for e in PROCESOWE] + [s for s in wyd if s not in ETAPY]  # po-budowie tylko przy wydatkach
for s in kolejnosc_b:
    if s in ('finanse', 'po-budowie'):
        plan = None  # etap listy: plan nie dotyczy
    elif s in costs['budget']:
        plan = costs['budget'][s]
    elif koszt['kosztorys']['etapy'].get(s, {}).get('bruttoGr', 0) > 0:
        plan = koszt['kosztorys']['etapy'][s]['bruttoGr']
    else:
        plan = None
    if plan is None and s not in wyd:
        continue
    w = wyd.get(s, dict(wydatki=0, n=0, zwrotow=0))
    bud.append(dict(etap=s, planGr=plan, wydatkiGr=w['wydatki'], wydatkow=w['n'], zwrotow=w['zwrotow'],
                    odchylenieGr=None if plan is None else w['wydatki'] - plan))
razem_plan = sum(e['planGr'] or 0 for e in bud)
razem_wyd = sum(e['wydatkiGr'] for e in bud)
# Kontrola krzyżowa z budżetem E18-04 (bez `finanse`): te same etapy mają te same liczby.
for e in koszt['budzet']['etapy']:
    mam = next(x for x in bud if x['etap'] == e['etap'])
    assert mam['planGr'] == e['planGr'] and mam['wydatkiGr'] == e['wydatkiGr'], e['etap']
assert razem_wyd == koszt['budzet']['razem']['wydatkiGr'] + 250000

# ---------------------------------------------------------------- liczności wzorca (opis „Gotowe, gdy”)
wszystkie_zdjecia = [f for s in state.values() for f in s.get('photos', []) + s.get('coveredPhotos', [])]
licznosci = dict(
    etapow=len(ETAPY),
    etapowZeZrobionymi=sum(1 for e in ETAPY if postep_etapow[e]['zrobione'] > 0),
    nieDotyczy=sum(1 for s in state.values() if s.get('status') == 'na'),
    wlasnych=len(custom), usterek=sum(1 for c in custom if c['kind'] == 'defect'),
    zdjec=len(wszystkie_zdjecia), zdjecRozne=len(set(wszystkie_zdjecia)),
    zdjecPrzedZakryciem=sum(len(s.get('coveredPhotos', [])) for s in state.values()),
    odbioryZeZdjeciemIWpisem=sum(1 for s in state.values() if s.get('coveredPhotos') and s.get('logbook') and s.get('status') == 'done'),
    decyzjeNajpozniejDo=sum(1 for k, s in state.items() if 'due' in s and next((p for p in widok if p['id'] == k), {}).get('nast')),
    terminowDue=sum(1 for s in state.values() if 'due' in s),
    wydatkowZPunktem=sum(1 for w in costs['expenses'] if 'checkItemId' in w),
    cenPlanowanychWlasnych=sum(1 for i in costs['items'] if 'checkItemId' in i),
)
assert licznosci['etapowZeZrobionymi'] == 17 and licznosci['nieDotyczy'] == 6 and licznosci['wlasnych'] == 8
assert licznosci['usterek'] == 3 and licznosci['zdjec'] == 10 == licznosci['zdjecRozne']
assert licznosci['zdjecPrzedZakryciem'] == 3 and licznosci['odbioryZeZdjeciemIWpisem'] == 3
assert licznosci['decyzjeNajpozniejDo'] == 2 and licznosci['terminowDue'] == 5
assert licznosci['wydatkowZPunktem'] == 8 and licznosci['cenPlanowanychWlasnych'] == 3

wyjscie = dict(
    opis=('Ręcznie (skrypt listy-dom-pietrowy-licz.py, bez kodu aplikacji) policzone wyniki wzorca akceptacyjnego etapu 21: '
          'ceny-dom-pietrowy + `checks` (17 etapów z treści dane/budowa/listy, procedura permit), dziś 2027-09-15. '
          'Karta „Co teraz” w poziomie „prosty” = pole `coTeraz[dzień].prosty`.'),
    dzis=DZIS, procedura=PROC, etapy=ETAPY, licznosci=licznosci,
    postepEtapow=postep_etapow, postepCalosci=postep_calosci, ostrzezenia=[],
    ukryteWPoziomieProstym=ukryte_prosty, filtry=filtry,
    daty=dict(dzis=DZIS, jedenZalegly=DATA_PILNA, spokojna=DATA_SPOKOJNA, pilnaDecyzja='2027-12-05', poWszystkim='2028-12-31'),
    coTeraz=co, terminy=ter_out, ceny=ceny_out,
    budzet=dict(etapy=bud, razem=dict(planGr=razem_plan, wydatkiGr=razem_wyd, odchylenieGr=razem_wyd - razem_plan)),
)
json.dump(wyjscie, open(os.path.join(K, 'listy-dom-pietrowy.oczekiwane.json'), 'w', encoding='utf8'), ensure_ascii=False, indent=2)
print('OK', licznosci)
