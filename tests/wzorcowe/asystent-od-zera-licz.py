"""Niezależne liczenie (bez kodu aplikacji) wzorca E12-04 „asystent od zera”. Czyta tylko pliki danych:
dane/scenariusze (asystent, kreator-domu, co-dalej), dane/gotowce (katalog i układy), fikstura ULDK,
przykład i odpowiedzi z tests/wzorcowe/asystent-od-zera.*.
Uruchom z katalogu głównego: python3 tests/wzorcowe/asystent-od-zera-licz.py > tests/wzorcowe/asystent-od-zera.oczekiwane.json
Liczy: listę ekranów i ich liczbę, operacje (rodzaj, kolejność), granicę (mm), bok drogi, rodzaj planu,
układy spełniające kryteria z odpowiedzi i mieszczące się w działce, wskazówki „co dalej?” po zakończeniu."""
import json
import math
from decimal import Decimal

W = 'tests/wzorcowe/'


def wczytaj(sciezka):
    return json.load(open(sciezka, encoding='utf8'))


wejscie = wczytaj(W + 'asystent-od-zera.wejscie.json')
przyklad = wczytaj(wejscie['przyklad'])
scenariusz = wczytaj('dane/scenariusze/asystent.json')
kreator = wczytaj('dane/scenariusze/kreator-domu.json')
wskazowki = wczytaj('dane/scenariusze/co-dalej.json')['wskazowki']
katalog = wczytaj('dane/gotowce/katalog.json')['uklady']
KROKI = {k['id']: k for k in scenariusz['kroki']}
ID_PRZYKLADU = {o['id'] for o in przyklad['objects']}
GRANICA_DEMO = przyklad['site']['boundary']

# --- działka z fikstury: WKT (E, N w metrach) → mm względem pierwszego narożnika ---------------------
fikstura = next(f for f in wczytaj(wejscie['fikstura']['plik']) if f['nazwa'] == wejscie['fikstura']['nazwa'])
punkty = [tuple(Decimal(c) for c in p.split()) for p in fikstura['wkt'][len('POLYGON(('):-2].split(',')]
if punkty[0] == punkty[-1]:
    punkty = punkty[:-1]
x0, y0 = punkty[0]
granica = [[int((x - x0) * 1000), int((y - y0) * 1000)] for x, y in punkty]
pole2 = sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(granica, granica[1:] + granica[:1]))
assert pole2 > 0, 'oczekiwany obieg przeciwny do ruchu wskazówek'
origin2180 = [int(x0 * 1000), int(y0 * 1000)]
boki = [math.hypot(b[0] - a[0], b[1] - a[1]) for a, b in zip(granica, granica[1:] + granica[:1])]
prostokat = len(granica) == 4 and abs(boki[0] - boki[2]) < 1 and abs(boki[1] - boki[3]) < 1
assert prostokat, 'rachunek „mieści się” zakłada działkę prostokątną'
A, B = round(boki[0]), round(boki[1])


def miesci_sie(obw):
    w, d = obw
    return (w <= A and d <= B) or (w <= B and d <= A)


# --- predykaty warunków na projekcie (jak w co-dalej-licz.py) ---------------------------------------
def predykaty(p, ostrzezenia):
    s = p['site']
    domy = [o for o in p['objects'] if o['type'] == 'house']
    jest_przykladem = s['source'] == 'demo' and len(p['objects']) > 0 and all(o['id'] in ID_PRZYKLADU for o in p['objects'])
    return {
        'jest-przykladem': jest_przykladem,
        'ma-dzialke-z-ewidencji': s['source'] == 'uldk',
        'ma-wlasna-granice': s['source'] in ('manual', 'uldk') or s['boundary'] != GRANICA_DEMO,
        'ma-droge': not jest_przykladem and 'road' in s,
        'ma-plan-miejscowy': not jest_przykladem and 'local' in s['rules'],
        'ma-dom': not jest_przykladem and len(domy) > 0,
        'ma-pokoje': not jest_przykladem and (any(o['type'] == 'partition' for o in p['objects']) or any(len(f['rooms']) > 0 for d in domy for f in d['floors'])),
        'ma-plan-budowy': 'construction' in p,
        'ma-kosztorys': 'costs' in p,
        'ma-ostrzezenia-regul': ostrzezenia > 0,
    }


def pominiety(k, p):
    if k['rodzaj'] == 'koniec' or not k.get('pomin'):
        return False
    pr = predykaty(p, 0)
    return all(pr[w] for w in k['pomin'])


def najdluzsza(id_):
    k = KROKI[id_]
    if k['rodzaj'] == 'koniec':
        return 0
    if k['rodzaj'] == 'kreator-domu':
        wlasne = len(kreator['pytania'])
    else:
        wlasne = 1
    if 'opcje' in k:
        nast = [o.get('nastepny', k.get('nastepny')) for o in k['opcje']]
    else:
        nast = [k.get('nastepny')]
    return wlasne + max([najdluzsza(n) for n in nast if n] or [0])


# --- układy spełniające kryteria z odpowiedzi kreatora -----------------------------------------------
kryteria = []
for pyt in kreator['pytania']:
    wybrana = wejscie['odpowiedzi']['kreator'].get(pyt['id'])
    if wybrana is None:
        continue  # pytanie pominięte (budżet)
    opcja = next(o for o in pyt['opcje'] if o['id'] == wybrana)
    kryteria.append(opcja['kryteria'])


def spelnia(u, k):
    return (
        ('sypialnieMin' not in k or u['sypialnie'] >= k['sypialnieMin'])
        and ('rodzaje' not in k or u['rodzaj'] in k['rodzaje'])
        and ('garaz' not in k or (u['garaz'] != 'brak' if k['garaz'] == 'jest' else u['garaz'] == k['garaz']))
        and ('gabinet' not in k or u['gabinet'] == k['gabinet'])
    )


spelniajace = [u for u in katalog if all(spelnia(u, k) for k in kryteria)]

# --- przebieg scenariusza ---------------------------------------------------------------------------
stan = json.loads(json.dumps(przyklad))
ekrany, operacje = [], []
numer = 0
krok = scenariusz['start']
koniec_ekranow = 0
while True:
    k = KROKI[krok]
    if pominiety(k, stan):
        krok = k.get('nastepny') or k['opcje'][0]['nastepny']
        continue
    if k['rodzaj'] == 'koniec':
        ekrany.append({'krok': krok, 'ekran': krok, 'numer': None})
        break
    if k['rodzaj'] == 'kreator-domu':
        for pyt in kreator['pytania']:
            numer += 1
            ekrany.append({'krok': krok, 'ekran': krok + ':' + pyt['id'], 'numer': numer})
        krok = k['nastepny']
        continue
    numer += 1
    ekrany.append({'krok': krok, 'ekran': krok, 'numer': numer})
    if k['rodzaj'] == 'dzialka':
        ops = []
        if predykaty(stan, 0)['jest-przykladem']:
            ops += ['removeObject:' + o['id'] for o in stan['objects']]
            if 'local' in stan['site']['rules']:
                ops.append('setLocalPlan:null')
        ops.append('setParcel')
        operacje.append({'rodzaj': 'batch' if len(ops) > 1 else 'setParcel', 'ops': ops})
        rules = {kk: v for kk, v in stan['site']['rules'].items() if kk != 'local'}
        stan['site'] = {'source': 'uldk', 'boundary': granica, 'north': stan['site'].get('north', 0), 'rules': rules}
        stan['objects'] = []
        krok = k['nastepny']
    elif k['rodzaj'] == 'droga':
        operacje.append({'rodzaj': 'setRoad', 'edge': wejscie['odpowiedzi']['droga']})
        stan['site']['road'] = {'edge': wejscie['odpowiedzi']['droga']}
        krok = k['nastepny']
    elif k['rodzaj'] == 'wybor':
        o = next(x for x in k['opcje'] if x['id'] == wejscie['odpowiedzi']['plan'])
        if o['akcja'] in ('plan-mpzp', 'plan-wz') and 'local' not in stan['site']['rules']:
            rodzaj = 'MPZP' if o['akcja'] == 'plan-mpzp' else 'WZ'
            operacje.append({'rodzaj': 'setLocalPlan', 'kind': rodzaj})
            stan['site']['rules']['local'] = {'kind': rodzaj}
        krok = o['nastepny']
    elif k['rodzaj'] == 'uklad':
        krok = k['nastepny']
    elif k['rodzaj'] == 'ustawienie':
        operacje.append({'rodzaj': 'batch', 'ops': ['addObject']})  # liczba i rodzaje — per układ niżej
        krok = k['nastepny']
    else:
        raise SystemExit('nieobsłużony rodzaj ' + k['rodzaj'])

liczba_pytan = sum(1 for e in ekrany if e['numer'] is not None)
for e in ekrany:
    e['pozostalo'] = 0 if e['numer'] is None else liczba_pytan - e['numer']
    e['zostaloNajwyzej'] = 0 if e['numer'] is None else najdluzsza(e['krok']) - 1

# --- per układ: dodawane obiekty, „mieści się”, „co dalej?” po zakończeniu ---------------------------
def co_dalej(p, ostrzezenia):
    pr = predykaty(p, ostrzezenia)
    pasuje = [w for w in wskazowki if all(pr[x] for x in w['gdy']) and not any(pr[x] for x in w.get('niegdy', []))]
    pasuje.sort(key=lambda w: (w['priorytet'], w['id']))
    return [w['id'] for w in pasuje]


uklady = {}
for u in katalog:
    plik = wczytaj('dane/gotowce/uklady/' + u['id'] + '.planer.json')
    koncowy = json.loads(json.dumps(stan))
    koncowy['objects'] = plik['objects']
    uklady[u['id']] = {
        'spelniaKryteria': u in spelniajace,
        'miesciSieWDzialce': miesci_sie(u['obwiedniaMm']),
        'dodawaneObiekty': [o['type'] for o in plik['objects']],
        'coDalej': {'ostrzezenia-0': co_dalej(koncowy, 0)[:3], 'ostrzezenia-3': co_dalej(koncowy, 3)[:3]},
    }

wynik = {
    'liczbaEkranowZPytaniem': liczba_pytan,
    'ekrany': ekrany,
    'operacje': operacje,
    'granica': granica,
    'origin2180': origin2180,
    'bokDrogi': wejscie['odpowiedzi']['droga'],
    'rodzajPlanu': stan['site']['rules']['local']['kind'],
    'usuwaneObiektyPrzykladu': sorted(ID_PRZYKLADU),
    'wymiaryDzialkiMm': sorted([A, B]),
    'ukladySpelniajaceKryteria': [u['id'] for u in spelniajace if uklady[u['id']]['miesciSieWDzialce']],
    'uklady': uklady,
}
print(json.dumps(wynik, ensure_ascii=False, indent=1, sort_keys=True))
