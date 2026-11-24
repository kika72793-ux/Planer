"""Niezależne liczenie (bez kodu aplikacji) dla scenariuszy asystenta: najdłuższa ścieżka w pytaniach,
predykaty warunków na 8 projektach oraz przejścia z pominięciami.
Uruchom z katalogu głównego: python3 tests/wzorcowe/asystent-licz.py > tests/wzorcowe/asystent.sciezki.json
Pytanie = krok inny niż `koniec`; `kreator-domu` = 6 pytań. Długość null: cykl albo odwołanie do nieistniejącego kroku.
Krok jest pominięty, gdy ma niepuste `pomin` i wszystkie warunki spełnione (koniec nigdy). Ścieżka domyślna:
`nastepny` kroku, a dla wyboru bez niego następny pierwszej opcji."""
import glob, json, os

KREATOR = 6
W = 'tests/wzorcowe/'
KAT = W + 'scenariusze-fikcyjne/'

def wczytaj(sciezka):
    return json.load(open(sciezka))

# --- predykaty na projektach -------------------------------------------------
PROJEKTY = {
    'demo': KAT + 'projekt-demo.planer.json',
    'pusty': KAT + 'projekt-pusty.planer.json',
    'uldk-bez-domu': KAT + 'projekt-uldk-bez-domu.planer.json',
    'dom-bez-planu': KAT + 'projekt-dom-bez-planu.planer.json',
    'kosztorys-dom': W + 'kosztorys-dom.planer.json',
    'budowa-dom-pietrowy': W + 'budowa-dom-pietrowy.planer.json',
    'geoportal-dzialka': W + 'geoportal-dzialka.planer.json',
    'constructor': KAT + 'projekt-constructor.planer.json',
}
ID_PRZYKLADU = {o['id'] for o in wczytaj(PROJEKTY['demo'])['objects']}

GRANICA_DEMO = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'scenariusze-fikcyjne', 'projekt-demo.planer.json')))['site']['boundary']


def predykaty(p, ostrzezenia):
    s = p['site']
    domy = [o for o in p['objects'] if o['type'] == 'house']
    przyklad = s['source'] == 'demo' and len(p['objects']) > 0 and all(o['id'] in ID_PRZYKLADU for o in p['objects'])
    # W przykładzie droga, plan, dom i pokoje nie są pracą użytkownika, więc te warunki są fałszywe.
    return {
        'jest-przykladem': przyklad,
        'ma-dzialke-z-ewidencji': s['source'] == 'uldk',
        'ma-wlasna-granice': s['source'] in ('manual', 'uldk') or s['boundary'] != GRANICA_DEMO,
        'ma-droge': not przyklad and 'road' in s,
        'ma-plan-miejscowy': not przyklad and 'local' in s['rules'],
        'ma-dom': not przyklad and len(domy) > 0,
        'ma-pokoje': not przyklad and (any(o['type'] == 'partition' for o in p['objects']) or any(len(f['rooms']) > 0 for d in domy for f in d['floors'])),
        'ma-plan-budowy': 'construction' in p,
        'ma-kosztorys': 'costs' in p,
        'ma-ostrzezenia-regul': ostrzezenia > 0,
    }

projekty = {n: wczytaj(f) for n, f in PROJEKTY.items()}
warunki = {n: {'ostrzezenia-0': predykaty(p, 0), 'ostrzezenia-3': predykaty(p, 3)} for n, p in projekty.items()}

# --- scenariusze -------------------------------------------------------------
def nast(k):
    if k['rodzaj'] == 'koniec':
        return []
    if 'opcje' in k:
        return [o.get('nastepny', k.get('nastepny')) for o in k['opcje'] if o.get('nastepny', k.get('nastepny'))]
    return [k['nastepny']] if k.get('nastepny') else []

def pyt(k):
    return 0 if k['rodzaj'] == 'koniec' else KREATOR if k['rodzaj'] == 'kreator-domu' else 1

def indeks(s):
    kroki = {}
    for k in s['kroki']:
        kroki.setdefault(k['id'], k)
    return kroki

def najdluzsza(kroki, start):
    pamiec, wtoku, zly = {}, set(), [False]
    def dl(i):
        if i not in kroki or i in wtoku:
            zly[0] = True
            return 0
        if i in pamiec:
            return pamiec[i]
        wtoku.add(i)
        k = kroki[i]
        w = pyt(k) + max([dl(n) for n in nast(k)] or [0])
        wtoku.discard(i)
        pamiec[i] = w
        return w
    d = dl(start)
    return None if zly[0] else d

dlugosci = {}
for sciezka in sorted(glob.glob(KAT + '*.json')):
    if sciezka.endswith('.planer.json'):
        continue
    s = wczytaj(sciezka)
    dlugosci[os.path.basename(sciezka)[:-5]] = najdluzsza(indeks(s), s['start'])

def pominiety(k, p):
    if k['rodzaj'] == 'koniec' or not k.get('pomin'):
        return False
    pred = predykaty(p, 0)
    return all(pred[w] for w in k['pomin'])

def domyslny(k):
    if k.get('nastepny'):
        return k['nastepny']
    return k['opcje'][0].get('nastepny') if k.get('opcje') else None

def pierwszy(kroki, i, p):
    byly = set()
    while i is not None:
        if i not in kroki or i in byly:
            return None
        if not pominiety(kroki[i], p):
            return i
        byly.add(i)
        i = domyslny(kroki[i])
    return None

SCENARIUSZE = ['poprawny', 'pomijanie', 'lancuch-10', 'kreator-4-plus-6', 'kreator-5-plus-6', 'lancuch-11-za-dlugi']

def licz_przejscia(s, nazwa):
    wynik = {}
    kroki = indeks(s)
    for pn, p in projekty.items():
        for odp in ('pierwsza', 'ostatnia'):
            sciezka = []
            i = pierwszy(kroki, s['start'], p)
            while i is not None:
                sciezka.append(i)
                k = kroki[i]
                if k['rodzaj'] == 'koniec':
                    break
                cel = k.get('nastepny')
                if k.get('opcje'):
                    o = k['opcje'][0 if odp == 'pierwsza' else -1]
                    cel = o.get('nastepny', cel)
                i = pierwszy(kroki, cel, p)
            numery, zostalo, suma = [], [], 0
            for id_ in sciezka:
                k = kroki[id_]
                numery.append(None if k['rodzaj'] == 'koniec' else suma + 1)
                zostalo.append(0 if k['rodzaj'] == 'koniec' else (najdluzsza(kroki, id_) or 0) - 1)
                suma += pyt(k)
            wynik[nazwa + '|' + pn + '|' + odp] = {'sciezka': sciezka, 'numery': numery, 'zostalo': zostalo}
    return wynik

przejscia = {}
for sn in SCENARIUSZE:
    przejscia.update(licz_przejscia(wczytaj(KAT + sn + '.json'), sn))

# Prawdziwy scenariusz: kreator ma tyle pytań, ile `pytania` w kreator-domu.json.
KREATOR = len(wczytaj('dane/scenariusze/kreator-domu.json')['pytania'])
prawdziwy_s = wczytaj('dane/scenariusze/asystent.json')
prawdziwy = {
    'pytaniaKreatora': KREATOR,
    'dlugosc': najdluzsza(indeks(prawdziwy_s), prawdziwy_s['start']),
    'przejscia': licz_przejscia(prawdziwy_s, 'asystent'),
}

print(json.dumps({'dlugosci': dlugosci, 'warunki': warunki, 'przejscia': przejscia, 'prawdziwy': prawdziwy}, ensure_ascii=False, indent=1, sort_keys=True))
